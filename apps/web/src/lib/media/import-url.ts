import { randomUUID } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import type { Db } from '@programador/db'
import type { Storage, UploadedPart } from '@programador/storage'
import { PART_SIZE } from '@programador/storage/parts'
import { safeFileName, validateUploadRequest, type MediaKind } from './rules'

// Sin 'server-only' a propósito: así se prueba con vitest. Solo la importa la ruta del MCP.

/** Tope de importación por enlace: más grande se sube desde el panel (la petición de Claude no debe tardar minutos). */
export const MAX_IMPORT_BYTES = 300 * 1024 ** 2
const MAX_REDIRECTS = 5
/** Un poco menos que el maxDuration de la ruta (300 s), para alcanzar a limpiar y responder. */
const TIMEOUT_MS = 270_000

export type ImportResult =
  | { ok: true; assetId: string; name: string; kind: MediaKind; sizeBytes: number }
  | { ok: false; error: string }

type Resolve = (host: string) => Promise<{ address: string; family: number }[]>
type FetchLike = (url: string, init: RequestInit) => Promise<Response>

export interface ImportDeps {
  storage: Pick<Storage, 'startMultipart' | 'uploadPart' | 'completeMultipart' | 'abortMultipart' | 'head' | 'remove'>
  /** Cliente con service role: la marca ya se revisó con el token de la persona. */
  service: Db
  fetchImpl?: FetchLike
  resolve?: Resolve
  /** Solo para pruebas. */
  partSize?: number
  /** Solo para pruebas. */
  maxBytes?: number
}

class ImportError extends Error {}

const TOO_BIG = 'El archivo pesa más de 300 MB; súbelo desde el panel.'
const INTERNAL = 'Ese enlace apunta a una dirección interna; no se puede usar.'
const UNSUPPORTED = 'Formato no soportado. Usa JPG, PNG, MP4 o MOV.'

export function shareToDirectUrl(raw: string): string {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return raw
  }
  if (u.hostname === 'drive.google.com') {
    const id = u.pathname.match(/\/file\/d\/([^/]+)/)?.[1] ?? u.searchParams.get('id')
    if (id) return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`
  }
  if (u.hostname === 'dropbox.com' || u.hostname.endsWith('.dropbox.com')) {
    u.searchParams.set('dl', '1')
    return u.toString()
  }
  return raw
}

function isPrivateV4(ip: string): boolean {
  const [a, b, c] = ip.split('.').map(Number)
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // link-local (metadatos de la nube)
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224 // multicast y reservadas
  )
}

/** "a:b::c" (con IPv4 al final o no) → 8 grupos de 16 bits; null si no es IPv6 válida. */
function ipv6Groups(ip: string): number[] | null {
  let s = ip
  const tail: number[] = []
  const v4 = s.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/)
  if (v4) {
    if (isIP(v4[2]) !== 4) return null
    const [a, b, c, d] = v4[2].split('.').map(Number)
    tail.push((a << 8) | b, (c << 8) | d)
    s = v4[1].endsWith('::') ? v4[1] : v4[1].slice(0, -1)
  }
  const halves = s.split('::')
  if (halves.length > 2) return null
  const parse = (part: string) => (part ? part.split(':').map((h) => (/^[0-9a-f]{1,4}$/i.test(h) ? parseInt(h, 16) : NaN)) : [])
  const head = parse(halves[0])
  const rest = halves.length === 2 ? parse(halves[1]) : []
  const known = head.length + rest.length + tail.length
  if (head.some(Number.isNaN) || rest.some(Number.isNaN)) return null
  if (halves.length === 1 && known !== 8) return null
  if (halves.length === 2 && known > 7) return null
  return [...head, ...Array(8 - known).fill(0), ...rest, ...tail]
}

const v4From = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`

/** true para todo lo que no sea una dirección pública (lo que no se entiende, también). */
export function isPrivateAddress(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '').replace(/%.*$/, '')
  if (isIP(clean) === 4) return isPrivateV4(clean)
  if (isIP(clean) !== 6) return true
  const g = ipv6Groups(clean)
  if (!g) return true
  const zeros = (n: number) => g.slice(0, n).every((x) => x === 0)
  if (zeros(8)) return true // ::
  if (zeros(7) && g[7] === 1) return true // ::1
  if (zeros(5) && g[5] === 0xffff) return isPrivateV4(v4From(g[6], g[7])) // ::ffff:a.b.c.d
  if (zeros(6)) return isPrivateV4(v4From(g[6], g[7])) // ::a.b.c.d (obsoleta)
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return isPrivateV4(v4From(g[6], g[7])) // NAT64
  if (g[0] === 0x2002) return isPrivateV4(v4From(g[1], g[2])) // 6to4
  return (
    (g[0] & 0xfe00) === 0xfc00 || // fc00::/7 (ULA)
    (g[0] & 0xffc0) === 0xfe80 || // fe80::/10 link-local
    (g[0] & 0xffc0) === 0xfec0 || // fec0::/10 site-local (obsoleta)
    (g[0] & 0xff00) === 0xff00 || // multicast
    (g[0] === 0x2001 && g[1] === 0x0db8) // documentación
  )
}

async function assertPublic(u: URL, resolve: Resolve) {
  if (u.protocol !== 'https:') throw new ImportError('El enlace debe empezar con https://.')
  if (u.username || u.password) throw new ImportError('El enlace no puede llevar usuario ni contraseña.')
  const host = u.hostname.replace(/^\[|\]$/g, '')
  const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await resolve(host).catch(() => [])
  if (!addresses.length) throw new ImportError('No se encontró el servidor de ese enlace.')
  if (addresses.some((a) => isPrivateAddress(a.address))) throw new ImportError(INTERNAL)
}

/** fetch que revisa cada salto: nada de redirecciones hacia la red interna. */
async function fetchPublic(raw: string, fetchImpl: FetchLike, resolve: Resolve, signal: AbortSignal): Promise<{ res: Response; url: URL }> {
  let current = new URL(raw)
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublic(current, resolve)
    const res = await fetchImpl(current.toString(), { redirect: 'manual', signal })
    const location = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel().catch(() => undefined)
      try {
        current = new URL(location, current)
      } catch {
        throw new ImportError('El enlace redirige a una dirección no válida.')
      }
      continue
    }
    return { res, url: current }
  }
  throw new ImportError('El enlace redirige demasiadas veces.')
}

const EXT_MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4', mov: 'video/quicktime' }
const MIME_EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'video/mp4': 'mp4', 'video/quicktime': 'mov' }
/** Tipos que no dicen nada: ahí manda la extensión del nombre. */
const GENERIC_MIME = new Set(['', 'application/octet-stream', 'binary/octet-stream', 'application/x-download', 'application/download', 'application/force-download'])

function decode(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

function rawFileName(res: Response, url: URL): string {
  const disposition = res.headers.get('content-disposition') ?? ''
  const star = disposition.match(/filename\*\s*=\s*(?:UTF-8|utf-8)?''([^;]+)/i)?.[1]
  const plain = disposition.match(/filename\s*=\s*"([^"]+)"/i)?.[1] ?? disposition.match(/filename\s*=\s*([^;"\s]+)/i)?.[1]
  return star ? decode(star.trim()) : plain ?? decode(url.pathname.split('/').pop() || 'archivo')
}

const extOf = (name: string) => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '')

/** Tipo del archivo: el del servidor si es uno de los nuestros; si el servidor no lo dice, el de la extensión. */
function pickMime(contentType: string, name: string): string | null {
  if (MIME_EXT[contentType]) return contentType
  if (GENERIC_MIME.has(contentType)) return EXT_MIME[extOf(name)] ?? null
  return null
}

/** Junta pedazos del stream y entrega partes de exactamente `size` bytes (R2 exige que todas menos la última midan igual). */
class PartBuffer {
  private chunks: Uint8Array[] = []
  private length = 0
  constructor(private readonly size: number) {}

  push(chunk: Uint8Array): Uint8Array[] {
    this.chunks.push(chunk)
    this.length += chunk.byteLength
    if (this.length < this.size) return []
    const all = this.concat()
    const out: Uint8Array[] = []
    let offset = 0
    while (all.byteLength - offset >= this.size) {
      out.push(all.subarray(offset, offset + this.size))
      offset += this.size
    }
    const rest = all.slice(offset)
    this.chunks = rest.byteLength ? [rest] : []
    this.length = rest.byteLength
    return out
  }

  /** Lo que queda (la última parte), o null. */
  drain(): Uint8Array | null {
    if (!this.length) return null
    const all = this.concat()
    this.chunks = []
    this.length = 0
    return all
  }

  private concat(): Uint8Array {
    if (this.chunks.length === 1) return this.chunks[0]
    const all = new Uint8Array(this.length)
    let offset = 0
    for (const c of this.chunks) {
      all.set(c, offset)
      offset += c.byteLength
    }
    return all
  }
}

const defaultResolve: Resolve = (host) => lookup(host, { all: true })

export async function importMediaFromUrl(deps: ImportDeps, input: { brandId: string; url: string }): Promise<ImportResult> {
  const fetchImpl: FetchLike = deps.fetchImpl ?? ((url, init) => fetch(url, init))
  const resolve = deps.resolve ?? defaultResolve
  const partSize = deps.partSize ?? PART_SIZE
  const maxBytes = deps.maxBytes ?? MAX_IMPORT_BYTES
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  let key: string | null = null
  let uploadId: string | null = null
  let body: ReadableStream<Uint8Array> | null = null
  try {
    let source: URL
    try {
      source = new URL(shareToDirectUrl(input.url.trim()))
    } catch {
      return { ok: false, error: 'Ese enlace no es válido.' }
    }
    const { res, url: finalUrl } = await fetchPublic(source.toString(), fetchImpl, resolve, signal)
    body = res.body
    if (!res.ok || !body) throw new ImportError(`El enlace respondió ${res.status}; revisa que sea público.`)

    const contentType = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (contentType === 'text/html' || contentType === 'application/xhtml+xml') {
      throw new ImportError('El enlace no lleva directo al archivo. Si es de Drive, compártelo como "Cualquier persona con el enlace".')
    }
    const raw = rawFileName(res, finalUrl)
    const mime = pickMime(contentType, raw)
    if (!mime) throw new ImportError(UNSUPPORTED)
    const declared = Number(res.headers.get('content-length') ?? '0') || 0
    if (declared > maxBytes) throw new ImportError(TOO_BIG)
    const check = validateUploadRequest(mime, declared || 1)
    if (!check.ok) throw new ImportError(check.error)

    // El nombre siempre lleva una extensión que corresponde al tipo.
    let name = safeFileName(raw)
    if (EXT_MIME[extOf(name)] !== mime) name = safeFileName(`${name.replace(/\.[a-z0-9]*$/, '')}.${MIME_EXT[mime]}`)

    const assetId = randomUUID()
    key = `${input.brandId}/${assetId}/${name}`
    uploadId = await deps.storage.startMultipart(key, mime)
    const parts: UploadedPart[] = []
    const buffer = new PartBuffer(partSize)
    const upload = async (bytes: Uint8Array) => {
      parts.push(await deps.storage.uploadPart(key!, uploadId!, parts.length + 1, bytes))
    }
    let total = 0
    const reader = body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)
        throw new ImportError(TOO_BIG)
      }
      for (const part of buffer.push(value)) await upload(part)
    }
    body = null
    const last = buffer.drain()
    if (last) await upload(last)
    if (!total) throw new ImportError('El archivo está vacío.')
    await deps.storage.completeMultipart(key, uploadId, parts)
    uploadId = null

    const head = await deps.storage.head(key)
    const size = head?.size ?? total
    const { error } = await deps.service.from('media_assets').insert({
      id: assetId,
      brand_id: input.brandId,
      storage_path: key,
      kind: check.kind,
      mime,
      size_bytes: size,
      upload_id: null,
      uploaded_at: new Date().toISOString(),
    })
    if (error) throw new ImportError('No se pudo registrar el archivo.')
    return { ok: true, assetId, name, kind: check.kind, sizeBytes: size }
  } catch (err) {
    if (body) await body.cancel().catch(() => undefined)
    if (key && uploadId) await deps.storage.abortMultipart(key, uploadId).catch(() => undefined)
    else if (key) await deps.storage.remove(key).catch(() => undefined)
    if (err instanceof ImportError) return { ok: false, error: err.message }
    if ((err as Error)?.name === 'TimeoutError') return { ok: false, error: 'La descarga tardó demasiado; súbelo desde el panel.' }
    console.error('[import-url]', err)
    return { ok: false, error: 'No se pudo traer el archivo. Intenta de nuevo o súbelo desde el panel.' }
  }
}
