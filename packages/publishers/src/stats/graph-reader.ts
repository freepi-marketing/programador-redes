import { isAmbiguousMetaError, isMetaRateLimit, isMetaTokenError } from '../meta/errors'
import { GraphError, type CallOptions, type GraphClient, type GraphParams } from '../meta/graph'
import { sanitize } from './sanitize'
import { MAX_POSTS_PER_ACCOUNT } from './types'
import type { StatsWindow } from './window'

/** Número real de la red (0 incluido); cualquier otra cosa es "sin dato". */
export const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

export interface InsightRow {
  name: string
  values?: { value?: unknown; end_time?: string }[]
  total_value?: { value?: unknown }
}

export const rowValue = (row: InsightRow): unknown => row.total_value?.value ?? row.values?.at(-1)?.value

export const rowsToMap = (rows: InsightRow[]) => new Map<string, unknown>(rows.map((row) => [row.name, rowValue(row)]))

const USAGE_LIMIT = 75
const MAX_NETWORK_FAILURES = 3
const DEFAULT_PAUSE_MS = 200

/** Mayor porcentaje de X-Business-Use-Case-Usage; encabezado ausente o ilegible cuenta como 0. */
export function businessUsage(header: string | null): number {
  if (!header) return 0
  try {
    const entries = Object.values(JSON.parse(header) as Record<string, Record<string, unknown>[]>).flat()
    return Math.max(0, ...entries.flatMap((e) => [num(e.call_count), num(e.total_cputime), num(e.total_time)].map((n) => n ?? 0)))
  } catch {
    return 0
  }
}

const isPermission = (err: unknown) => err instanceof GraphError && err.code !== undefined && (err.code === 10 || (err.code >= 200 && err.code < 300))
// Sin permiso o sobre el límite, insistir solo gasta cuota.
const stopsAccount = (err: unknown) => isPermission(err) || isMetaRateLimit(err)
// 100 es parámetro inválido: Meta rechaza todo el conjunto aunque solo una métrica falle.
const rejectsSet = (err: unknown) => err instanceof GraphError && err.code === 100

interface Page<T> {
  data?: T[]
  paging?: { next?: string }
}

/** Lecturas de una cuenta: avisos sin repetir y corte cuando seguir pidiendo no sirve. */
export function createInsightsReader(graph: GraphClient, token: string, window: StatsWindow) {
  const warnings = new Set<string>()
  const deadPaths = new Set<string>()
  let halted = false
  let quotaHigh = false
  let networkFailures = 0
  let perPostCalls = 0

  const text = (err: unknown) => sanitize(err instanceof Error ? err.message : String(err), token)
  const warn = (value: string) => { warnings.add(sanitize(value, token)) }
  const call: CallOptions = {
    onResponse: (res) => {
      const usage = businessUsage(res.headers.get('x-business-use-case-usage'))
      if (usage > USAGE_LIMIT) quotaHigh = true
      if (usage > USAGE_LIMIT && !halted) {
        halted = true
        warn(`Meta va al ${usage}% de la cuota de la cuenta; se omite el resto de esta lectura.`)
      }
    },
  }

  async function get<T>(path: string, params: GraphParams): Promise<T> {
    try {
      const result = await graph.get<T>(path, { ...params, access_token: token }, call)
      networkFailures = 0
      return result
    } catch (err) {
      if (isMetaRateLimit(err)) quotaHigh = true
      if (isAmbiguousMetaError(err) && !isMetaRateLimit(err)) {
        networkFailures++
        if (networkFailures >= MAX_NETWORK_FAILURES && !halted) {
          halted = true
          warn('Meta no respondió varias veces seguidas; se omite el resto de esta lectura.')
        }
      } else {
        networkFailures = 0
      }
      throw err
    }
  }

  /** Un error de token se propaga; los demás quedan como aviso. */
  const note = (err: unknown, context: string) => {
    if (isMetaTokenError(err)) throw err
    warn(`${context}: ${text(err)}`)
    if (stopsAccount(err)) halted = true
  }

  const fetchRows = async (path: string, metrics: string[], params: GraphParams) =>
    (await get<{ data?: InsightRow[] }>(path, { ...params, metric: metrics.join(',') })).data ?? []

  /**
   * Pide varias métricas; si Meta rechaza el conjunto, una por una.
   * `rejected` guarda las que fallan solas para no volver a pedirlas en esta corrida;
   * una ruta que rechaza todas tampoco se vuelve a pedir.
   */
  async function rows(path: string, metrics: string[], context: string, params: GraphParams = {}, rejected = new Set<string>()): Promise<InsightRow[]> {
    const wanted = metrics.filter((m) => !rejected.has(m))
    if (halted || wanted.length === 0 || deadPaths.has(path)) return []
    try {
      return await fetchRows(path, wanted, params)
    } catch (err) {
      if (!rejectsSet(err)) {
        note(err, `${context} (${wanted.join(', ')})`)
        return []
      }
      if (wanted.length === 1) {
        rejected.add(wanted[0]!)
        warn(`Meta rechazó ${wanted[0]}: ${text(err)}`)
        return []
      }
    }
    const out: InsightRow[] = []
    const failed: [string, unknown][] = []
    for (const metric of wanted) {
      if (halted) break
      try {
        out.push(...(await fetchRows(path, [metric], params)))
      } catch (err) {
        if (isMetaTokenError(err)) throw err
        if (stopsAccount(err)) note(err, `${context} (${metric})`)
        else failed.push([metric, err])
      }
    }
    // Si fallaron todas, el problema es de la publicación; si no, es de esas métricas.
    const metricProblem = failed.length < wanted.length
    if (!metricProblem) deadPaths.add(path)
    for (const [metric, err] of failed) {
      if (metricProblem) {
        rejected.add(metric)
        warn(`Meta rechazó ${metric}: ${text(err)}`)
      } else {
        warn(`${context}: ${text(err)}`)
      }
    }
    return out
  }

  /** Para las lecturas por publicación: una pausa antes de cada una, salvo la primera. */
  async function perPost(path: string, metrics: string[], context: string, rejected: Set<string>): Promise<Map<string, unknown>> {
    if (halted || deadPaths.has(path)) return new Map()
    if (perPostCalls++ > 0) await (window.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(window.pauseMs ?? DEFAULT_PAUSE_MS)
    return rowsToMap(await rows(path, metrics, context, {}, rejected))
  }

  /**
   * Sigue la paginación hasta el tope. Se reutilizan solo los parámetros de `paging.next`
   * (con `since` Meta pagina por tiempo, sin cursores), nunca su host ni su token.
   */
  async function list<T>(path: string, params: GraphParams): Promise<T[]> {
    const items: T[] = []
    let current = params
    for (;;) {
      let page: Page<T>
      try {
        page = await get<Page<T>>(path, current)
      } catch (err) {
        // Sin la primera página no hay nada que guardar: la cuenta falla. Después, se conserva lo leído.
        if (items.length === 0 || isMetaTokenError(err)) throw err
        note(err, 'No se pudieron leer más publicaciones')
        return items
      }
      const data = page.data ?? []
      items.push(...data)
      if (items.length >= MAX_POSTS_PER_ACCOUNT) return items.slice(0, MAX_POSTS_PER_ACCOUNT)
      if (halted || !page.paging?.next || data.length === 0) return items
      const next = new URL(page.paging.next)
      next.searchParams.delete('access_token')
      next.searchParams.delete('appsecret_proof')
      current = Object.fromEntries(next.searchParams)
    }
  }

  /**
   * Lista con las métricas anidadas: una llamada por página en vez de una por publicación.
   * Si Meta no acepta el anidado (o falta el permiso) se lista sin él y las métricas van por publicación.
   */
  async function listWithInsights<T>(path: string, fields: string, nestedMetrics: string[], params: GraphParams): Promise<T[]> {
    try {
      return await list<T>(path, { ...params, fields: `${fields},insights.metric(${nestedMetrics.join(',')})` })
    } catch (err) {
      if (isMetaTokenError(err) || isMetaRateLimit(err)) throw err
    }
    return list<T>(path, { ...params, fields })
  }

  async function followers(id: string): Promise<number | null> {
    if (halted) return null
    try {
      return num((await get<{ followers_count?: unknown }>(id, { fields: 'followers_count' })).followers_count)
    } catch (err) {
      note(err, 'Seguidores')
      return null
    }
  }

  return { rows, perPost, listWithInsights, followers, warnings, quota: () => (quotaHigh ? { quotaHigh: true } : {}) }
}

export const unix = (date: Date) => Math.floor(date.getTime() / 1000)
