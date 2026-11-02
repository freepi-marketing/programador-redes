import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { ContentError, KIND_MISMATCH, MIME_MISMATCH, NO_VIDEO } from './errors'

const run = promisify(execFile)

// Evita que un proceso colgado (red lenta, archivo corrupto) bloquee el ciclo del worker
const EXEC_LIMITS = { timeout: 120_000, killSignal: 'SIGKILL' as const }
// Timeout de lectura/escritura de red (µs) solo para entradas http(s)
const netArgs = (input: string) => (input.startsWith('http') ? ['-rw_timeout', '30000000'] : [])

export interface MediaProbe {
  width: number
  height: number
  durationSec: number | null
  codec: string | null
}

interface FfprobeJson {
  streams?: Array<{
    codec_type?: string
    codec_name?: string
    width?: number
    height?: number
    tags?: { rotate?: string }
    side_data_list?: Array<{ rotation?: number }>
  }>
  format?: { duration?: string; format_name?: string }
}

export function parseFfprobe(json: FfprobeJson): MediaProbe {
  const stream = json.streams?.find((s) => s.codec_type === 'video' && s.width && s.height)
  if (!stream) throw new ContentError(NO_VIDEO)
  const rotation = stream.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? Number(stream.tags?.rotate ?? 0)
  const rotated = Math.abs(rotation) % 180 === 90
  const duration = json.format?.duration ? Number.parseFloat(json.format.duration) : Number.NaN
  return {
    width: rotated ? stream.height! : stream.width!,
    height: rotated ? stream.width! : stream.height!,
    durationSec: Number.isFinite(duration) ? duration : null,
    codec: stream.codec_name ?? null,
  }
}

export async function probe(url: string): Promise<MediaProbe> {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', ...netArgs(url), url], {
    maxBuffer: 10 * 1024 * 1024,
    ...EXEC_LIMITS,
  })
  return parseFfprobe(JSON.parse(stdout))
}

async function grabFrame(url: string, seekSec: number | null): Promise<Buffer> {
  const seek = seekSec === null ? [] : ['-ss', String(seekSec)]
  const { stdout } = await run(
    'ffmpeg',
    ['-v', 'error', ...seek, ...netArgs(url), '-i', url, '-frames:v', '1', '-vf', 'scale=480:-2', '-f', 'image2', '-c:v', 'mjpeg', 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 10 * 1024 * 1024, ...EXEC_LIMITS },
  )
  return stdout
}

/** JPG de 480 px de ancho. En videos toma el cuadro del segundo 1, o el primero si el video es más corto. */
export async function thumbnail(url: string, kind: 'image' | 'video'): Promise<Buffer> {
  if (kind === 'image') return grabFrame(url, null)
  const frame = await grabFrame(url, 1)
  return frame.length > 0 ? frame : grabFrame(url, null)
}

/** Una imagen no dura (o dura un cuadro); un video sí. Detecta archivos con extensión o tipo engañoso. */
export function assertKindMatches(kind: 'image' | 'video', meta: MediaProbe): void {
  const isVideo = meta.durationSec !== null && meta.durationSec > 0.1
  if ((kind === 'video') !== isVideo) throw new ContentError(KIND_MISMATCH)
}

const IMAGE_CODECS: Record<string, string> = { 'image/jpeg': 'mjpeg', 'image/png': 'png' }

/** El tipo que declaró el navegador debe ser el real (un PNG renombrado a .jpg fallaría en Instagram). */
export function assertMimeMatches(mime: string, codec: string | null): void {
  const expected = IMAGE_CODECS[mime]
  if (expected && codec !== expected) throw new ContentError(MIME_MISMATCH)
}

export const JPEG_MAX_BYTES = 8 * 1024 * 1024 // límite de Meta para imágenes
const JPEG_QUALITIES = [2, 5, 8] // -q:v de mjpeg: menor es mejor calidad
// La transparencia se aplana sobre blanco (si no, sale negra) y yuvj420p es el rango completo que esperan los visores.
// Sin drawbox: el ffmpeg 5.1 del servidor (aarch64) se cae con SIGSEGV al usarlo.
const FLATTEN_ON_WHITE =
  'color=c=white:s=2x2[bg];[bg][0:v]scale2ref[bg2][fg];[bg2][fg]overlay=format=auto:shortest=1,format=yuvj420p'

async function encodeJpeg(url: string, quality: number): Promise<Buffer> {
  const { stdout } = await run(
    'ffmpeg',
    [
      '-v', 'error', ...netArgs(url), '-i', url, '-frames:v', '1', '-filter_complex', FLATTEN_ON_WHITE,
      '-q:v', String(quality), '-f', 'image2', '-c:v', 'mjpeg', 'pipe:1',
    ],
    { encoding: 'buffer', maxBuffer: 50 * 1024 * 1024, ...EXEC_LIMITS },
  )
  return stdout
}

/** Imagen completa recodificada a JPG de alta calidad; si pasa de maxBytes, baja la calidad en dos escalones. */
export async function toJpeg(url: string, maxBytes = JPEG_MAX_BYTES): Promise<Buffer> {
  let jpeg: Buffer = Buffer.alloc(0)
  for (const quality of JPEG_QUALITIES) {
    jpeg = await encodeJpeg(url, quality)
    if (jpeg.length <= maxBytes) break
  }
  return jpeg
}
