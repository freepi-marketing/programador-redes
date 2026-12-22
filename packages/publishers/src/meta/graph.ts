import { createHmac } from 'node:crypto'

export const DEFAULT_GRAPH_VERSION = 'v26.0'

export class GraphError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: number,
    readonly subcode?: number,
    readonly raw?: unknown,
    readonly userMessage?: string,
  ) {
    super(message)
    this.name = 'GraphError'
  }
}

export type GraphParams = Record<string, string | number | boolean | undefined>

export interface MetaAppUsage {
  callCount: number
  totalCpuTime: number
  totalTime: number
  peakPct: number
}

const clampPct = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 0

/** Lee X-App-Usage (o X-Business-Use-Case-Usage) de una respuesta de Meta Graph API. */
export function parseMetaAppUsage(res: Response): MetaAppUsage | null {
  const raw = res.headers.get('x-app-usage')
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { call_count?: unknown; total_cputime?: unknown; total_time?: unknown }
      const callCount = clampPct(parsed.call_count)
      const totalCpuTime = clampPct(parsed.total_cputime)
      const totalTime = clampPct(parsed.total_time)
      return { callCount, totalCpuTime, totalTime, peakPct: Math.max(callCount, totalCpuTime, totalTime) }
    } catch {
      // sigue al respaldo
    }
  }
  const buc = res.headers.get('x-business-use-case-usage')
  if (buc) {
    try {
      const parsed = JSON.parse(buc) as Record<string, Array<{ call_count?: unknown; total_cputime?: unknown; total_time?: unknown }>>
      let callCount = 0
      let totalCpuTime = 0
      let totalTime = 0
      let found = false
      for (const entries of Object.values(parsed)) {
        if (!Array.isArray(entries)) continue
        for (const item of entries) {
          found = true
          callCount = Math.max(callCount, clampPct(item?.call_count))
          totalCpuTime = Math.max(totalCpuTime, clampPct(item?.total_cputime))
          totalTime = Math.max(totalTime, clampPct(item?.total_time))
        }
      }
      if (found) return { callCount, totalCpuTime, totalTime, peakPct: Math.max(callCount, totalCpuTime, totalTime) }
    } catch {
      return null
    }
  }
  return null
}

/** Guarda el uso de cuota de Meta como máximo cada 30 s (o al instante si sube fuerte / >= 80%). */
export function createMetaQuotaRecorder(save: (usage: MetaAppUsage) => Promise<void>, throttleMs = 30_000) {
  let lastSavedAt = 0
  let lastPeak = -1
  return (res: Response) => {
    const usage = parseMetaAppUsage(res)
    if (!usage) return
    const now = Date.now()
    const urgent = usage.peakPct >= 80 || Math.abs(usage.peakPct - lastPeak) >= 10
    if (!urgent && now - lastSavedAt < throttleMs) return
    lastSavedAt = now
    lastPeak = usage.peakPct
    void save(usage).catch(() => undefined)
  }
}

export interface GraphClientOptions {
  version?: string
  fetch?: typeof fetch
  /** Con el secreto de la app, cada llamada con access_token lleva appsecret_proof. */
  appSecret?: string
  timeoutMs?: number
  /** Host de Graph; por defecto graph.facebook.com. Las cuentas con login de Instagram usan graph.instagram.com. */
  host?: string
  /** Observa los encabezados de cada respuesta de Meta (p. ej. X-App-Usage). */
  onResponse?: (res: Response) => void
}

/** Opciones de una llamada: timeoutMs reemplaza al del cliente (p. ej. subidas largas). */
export interface CallOptions {
  timeoutMs?: number
  /** Ve los encabezados de la respuesta (p. ej. uso de cuota), también cuando Meta responde con error. */
  onResponse?: (res: Response) => void
}

interface GraphBody {
  error?: { message?: string; code?: number; error_subcode?: number; error_user_msg?: string }
  debug_info?: { message?: string }
}

export function createGraphClient(opts: GraphClientOptions = {}) {
  const version = opts.version ?? DEFAULT_GRAPH_VERSION
  // Resolver el fetch global en cada llamada (no al crear el cliente) para que
  // interceptores como MSW, instalados después, también apliquen.
  const doFetch: typeof fetch = opts.fetch ?? ((input, init) => fetch(input, init))
  const timeoutMs = opts.timeoutMs ?? 60_000
  const host = opts.host ?? 'graph.facebook.com'

  const entries = (params: GraphParams): [string, string][] => {
    const withProof =
      opts.appSecret && typeof params.access_token === 'string'
        ? { ...params, appsecret_proof: createHmac('sha256', opts.appSecret).update(params.access_token).digest('hex') }
        : params
    return Object.entries(withProof).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)] as [string, string]]))
  }
  const endpoint = (path: string) => new URL(`https://${host}/${version}/${path.replace(/^\//, '')}`)

  async function send<T>(url: URL | string, init: RequestInit, call: CallOptions = {}): Promise<T> {
    const res = await doFetch(url, { ...init, signal: AbortSignal.timeout(call.timeoutMs ?? timeoutMs) })
    opts.onResponse?.(res)
    call.onResponse?.(res)
    const text = await res.text().catch(() => '')
    // Los ids de Instagram (17 dígitos) no caben en un número de JS: se citan antes de leer el JSON.
    const parsed: unknown = (() => {
      try {
        return text ? JSON.parse(text.replace(/"(user_id|id)":\s*(\d{16,})/g, '"$1":"$2"')) : {}
      } catch {
        return {}
      }
    })()
    // Un cuerpo null o que no es objeto se trata como {} (cae en la ruta normal de "200 sin id").
    const body = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as GraphBody
    if (!res.ok || body.error) {
      throw new GraphError(
        body.error?.message ?? body.debug_info?.message ?? `HTTP ${res.status}`,
        res.status,
        body.error?.code,
        body.error?.error_subcode,
        body,
        body.error?.error_user_msg,
      )
    }
    return body as T
  }

  return {
    version,
    get<T>(path: string, params: GraphParams, call?: CallOptions): Promise<T> {
      const url = endpoint(path)
      for (const [k, v] of entries(params)) url.searchParams.set(k, v)
      return send<T>(url, { method: 'GET' }, call)
    },
    post<T>(path: string, params: GraphParams, call?: CallOptions): Promise<T> {
      return send<T>(endpoint(path), { method: 'POST', body: new URLSearchParams(entries(params)) }, call)
    },
    /** POST JSON (p. ej. Mensajería / Button Template de Instagram); access_token y appsecret_proof van en query. */
    postJson<T>(path: string, body: unknown, params: GraphParams = {}, call?: CallOptions): Promise<T> {
      const url = endpoint(path)
      for (const [k, v] of entries(params)) url.searchParams.set(k, v)
      return send<T>(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, call)
    },
    /** DELETE: Graph responde { success: true }. */
    delete<T>(path: string, params: GraphParams, call?: CallOptions): Promise<T> {
      const url = endpoint(path)
      for (const [k, v] of entries(params)) url.searchParams.set(k, v)
      return send<T>(url, { method: 'DELETE' }, call)
    },
    /** POST a otro host de Meta (rupload.facebook.com) con encabezados y sin cuerpo. */
    postUrl<T>(url: string, headers: Record<string, string>, call?: CallOptions): Promise<T> {
      return send<T>(url, { method: 'POST', headers }, call)
    },
  }
}

export type GraphClient = ReturnType<typeof createGraphClient>
