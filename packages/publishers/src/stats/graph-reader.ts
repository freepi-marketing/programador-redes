import { isMetaTokenError } from '../meta/errors'
import { GraphError, type GraphClient, type GraphParams } from '../meta/graph'
import { MAX_POSTS_PER_ACCOUNT } from './types'

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

/** Número real de la red (0 incluido); cualquier otra cosa es "sin dato". */
export const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

export interface InsightRow {
  name: string
  values?: { value?: unknown }[]
  total_value?: { value?: unknown }
}

const rowValue = (row: InsightRow): unknown => row.total_value?.value ?? row.values?.at(-1)?.value

// Permisos (10, 200-299) y límite de llamadas (4, 17, 32, 613): insistir solo gasta cuota.
const stopsAccount = (err: unknown) =>
  err instanceof GraphError && err.code !== undefined && (err.code === 10 || (err.code >= 200 && err.code < 300) || [4, 17, 32, 613].includes(err.code))
// 100 es parámetro inválido: Meta rechaza todo el conjunto aunque solo una métrica falle.
const rejectsSet = (err: unknown) => err instanceof GraphError && err.code === 100

/** Avisos sin repetir y corte de la cuenta cuando seguir pidiendo no sirve. */
export function createInsightsReader(graph: GraphClient, token: string) {
  const warnings = new Set<string>()
  let halted = false

  const warn = (text: string) => { warnings.add(text) }
  /** Un error de token se propaga; los demás quedan como aviso. */
  const note = (err: unknown, context: string) => {
    if (isMetaTokenError(err)) throw err
    warn(`${context}: ${message(err)}`)
    if (stopsAccount(err)) halted = true
  }

  async function fetchRows(path: string, metrics: string[], params: GraphParams): Promise<InsightRow[]> {
    const { data } = await graph.get<{ data?: InsightRow[] }>(path, { ...params, metric: metrics.join(','), access_token: token })
    return data ?? []
  }

  /**
   * Pide varias métricas; si Meta rechaza el conjunto, una por una.
   * `rejected` guarda las que fallan solas para no volver a pedirlas en esta corrida.
   */
  async function insights(path: string, metrics: string[], context: string, params: GraphParams = {}, rejected = new Set<string>()): Promise<Map<string, unknown>> {
    const out = new Map<string, unknown>()
    const wanted = metrics.filter((m) => !rejected.has(m))
    if (halted || wanted.length === 0) return out
    const keep = (rows: InsightRow[]) => { for (const row of rows) out.set(row.name, rowValue(row)) }
    try {
      keep(await fetchRows(path, wanted, params))
      return out
    } catch (err) {
      if (!rejectsSet(err) || wanted.length === 1) {
        note(err, `${context} (${wanted.join(', ')})`)
        return out
      }
    }
    const failed: [string, unknown][] = []
    for (const metric of wanted) {
      if (halted) break
      try {
        keep(await fetchRows(path, [metric], params))
      } catch (err) {
        if (isMetaTokenError(err)) throw err
        if (stopsAccount(err)) note(err, `${context} (${metric})`)
        else failed.push([metric, err])
      }
    }
    // Si fallaron todas, el problema es de la publicación; si no, es de esas métricas.
    const metricProblem = failed.length < wanted.length
    for (const [metric, err] of failed) {
      if (metricProblem) {
        rejected.add(metric)
        warn(`Meta rechazó ${metric}: ${message(err)}`)
      } else {
        warn(`${context}: ${message(err)}`)
      }
    }
    return out
  }

  return { insights, note, warn, warnings }
}

interface Page<T> {
  data?: T[]
  paging?: { next?: string }
}

/**
 * Sigue la paginación hasta el tope. Se reutilizan solo los parámetros de `paging.next`
 * (con `since` Meta pagina por tiempo, sin cursores), nunca su host ni su token.
 */
export async function listAll<T>(
  graph: GraphClient,
  path: string,
  params: GraphParams,
  token: string,
  onLaterPageError: (err: unknown) => void,
): Promise<T[]> {
  const items: T[] = []
  let current: GraphParams = params
  for (;;) {
    let page: Page<T>
    try {
      page = await graph.get<Page<T>>(path, { ...current, access_token: token })
    } catch (err) {
      // Sin la primera página no hay nada que guardar: la cuenta falla. Después, se conserva lo leído.
      if (items.length === 0 || isMetaTokenError(err)) throw err
      onLaterPageError(err)
      return items
    }
    const data = page.data ?? []
    items.push(...data)
    if (items.length >= MAX_POSTS_PER_ACCOUNT) return items.slice(0, MAX_POSTS_PER_ACCOUNT)
    if (!page.paging?.next || data.length === 0) return items
    const next = new URL(page.paging.next)
    next.searchParams.delete('access_token')
    next.searchParams.delete('appsecret_proof')
    current = Object.fromEntries(next.searchParams)
  }
}

export const unix = (date: Date) => Math.floor(date.getTime() / 1000)

/** Ayer completo en UTC: el día más reciente que las redes ya cerraron. */
export function yesterdayRange(now: Date): { since: number; until: number } {
  const until = Math.floor(now.getTime() / 86_400_000) * 86_400
  return { since: until - 86_400, until }
}
