import { readSecret, type Db } from '@programador/db'
import {
  fetchCampaignInsights,
  isMetaRateLimit,
  isMetaTokenError,
  localDay,
  sanitize,
  shiftDay,
  type GraphClient,
  type InsightRow,
} from '@programador/publishers'

const STALE_MS = 3 * 60 * 60_000
const RATE_LIMIT_WAIT_MS = 15 * 60_000
// Meta documenta un máximo de 37 meses de insights; se piden 36 para no rozar el límite.
const MAX_DAYS = 1095
const MAX_ERROR_LENGTH = 500
const RECONNECT = 'Reconecta la cuenta publicitaria de Meta.'
const RATE_LIMITED = 'Meta pidió esperar por exceso de llamadas; se reintentará solo.'

export interface AdToSync {
  id: string
  ad_account_id: string
  meta_campaign_id: string
  starts_on: string
  ends_on: string | null
  insights_synced_at: string | null
  insights_requested_at: string | null
  insights_error: string | null
  brands: { timezone: string } | null
}

const todayOf = (ad: Pick<AdToSync, 'brands'>, now: Date) => localDay(now, ad.brands?.timezone ?? 'UTC')

export function needsSync(ad: AdToSync, now: Date): boolean {
  const today = todayOf(ad, now)
  // Un rango que aún no empieza no se le puede pedir a Meta.
  if (ad.starts_on > today) return false
  const synced = ad.insights_synced_at ? Date.parse(ad.insights_synced_at) : null
  if (ad.insights_requested_at && (synced === null || Date.parse(ad.insights_requested_at) > synced)) return true
  if (synced !== null && ad.ends_on && ad.ends_on < shiftDay(today, -7) && !ad.insights_error) return false
  return synced === null || now.getTime() - synced > STALE_MS
}

export function syncRange(ad: Pick<AdToSync, 'starts_on' | 'ends_on' | 'brands'>, now: Date): { since: string; until: string } {
  const today = todayOf(ad, now)
  const until = ad.ends_on && ad.ends_on < today ? ad.ends_on : today
  const floor = shiftDay(until, -(MAX_DAYS - 1))
  return { since: ad.starts_on > floor ? ad.starts_on : floor, until }
}

/** Las columnas son bigint: se redondea; lo que no vino sigue en null. */
const int = (value: number | null) => (value === null ? null : Math.round(value))

const metrics = (r: InsightRow) => ({
  spend: r.spend, impressions: int(r.impressions), reach: int(r.reach), clicks: int(r.clicks),
  link_clicks: int(r.linkClicks), leads: int(r.leads), purchases: int(r.purchases), engagements: int(r.engagements),
})

const NO_DATA: InsightRow = { day: null, spend: null, impressions: null, reach: null, clicks: null, linkClicks: null, leads: null, purchases: null, engagements: null }

const errorMessage = (err: unknown): string => {
  if (err instanceof Error) return err.message
  const message = (err as { message?: unknown } | null)?.message
  return typeof message === 'string' ? message : 'Error desconocido'
}

type FetchInsights = typeof fetchCampaignInsights

/**
 * Trae de Meta los resultados de los anuncios ligados que lo necesitan (máximo `limit` por vuelta).
 * Nunca toca social_accounts ni lo programado: solo `isMetaTokenError` pide reconectar la cuenta publicitaria.
 */
export async function syncAdInsights(
  { db, graph, fetchInsights = fetchCampaignInsights }: { db: Db; graph: GraphClient; fetchInsights?: FetchInsights },
  now = new Date(),
  limit = 20,
): Promise<void> {
  const { data: rows, error } = await db
    .from('ad_plans')
    .select('id, ad_account_id, meta_campaign_id, starts_on, ends_on, insights_synced_at, insights_requested_at, insights_error, brands(timezone)')
    .not('meta_campaign_id', 'is', null)
    .not('ad_account_id', 'is', null)
  if (error) throw error
  const candidates = ((rows ?? []) as unknown as AdToSync[]).filter((a) => needsSync(a, now))
  if (!candidates.length) return

  const { data: accounts, error: accountsError } = await db
    .from('ad_accounts')
    .select('id, status, rate_limited_until, access_token_secret_id')
    .in('id', [...new Set(candidates.map((a) => a.ad_account_id))])
  if (accountsError) throw accountsError
  const accountById = new Map((accounts ?? []).map((a) => [a.id, a]))

  // Las cuentas en espera no gastan lugar en la vuelta: sus anuncios siguen pendientes.
  const waiting = new Set((accounts ?? []).filter((a) => a.rate_limited_until && Date.parse(a.rate_limited_until) > now.getTime()).map((a) => a.id))
  const due = candidates.filter((a) => !waiting.has(a.ad_account_id)).slice(0, limit)

  const tokens = new Map<string, string | null>()
  const tokenFor = async (accountId: string): Promise<string | null> => {
    if (tokens.has(accountId)) return tokens.get(accountId)!
    const account = accountById.get(accountId)
    const token = account?.status === 'active' ? await readSecret(db, account.access_token_secret_id) : null
    tokens.set(accountId, token)
    return token
  }
  const logUpdate = (label: string, result: { error: { message: string } | null }) => {
    if (result.error) console.error(`[sync-ad-insights] ${label}:`, result.error.message)
  }

  for (const ad of due) {
    if (waiting.has(ad.ad_account_id)) continue
    const stamp = now.toISOString()
    let token: string | null = null
    try {
      token = await tokenFor(ad.ad_account_id)
      if (!token) {
        logUpdate(ad.id, await db.from('ad_plans').update({ insights_error: RECONNECT, insights_synced_at: stamp }).eq('id', ad.id))
        continue
      }
      const { since, until } = syncRange(ad, now)
      const [daily, totals] = await Promise.all([
        fetchInsights(graph, token, ad.meta_campaign_id, since, until, true),
        fetchInsights(graph, token, ad.meta_campaign_id, since, until, false),
      ])
      if (daily.length) {
        const { error: dailyError } = await db.from('ad_insights_daily').upsert(daily.map((r) => ({ ad_plan_id: ad.id, day: r.day!, ...metrics(r) })))
        if (dailyError) throw dailyError
      }
      // Días que ya no entran en las fechas del anuncio.
      const [before, after] = await Promise.all([
        db.from('ad_insights_daily').delete().eq('ad_plan_id', ad.id).lt('day', since),
        db.from('ad_insights_daily').delete().eq('ad_plan_id', ad.id).gt('day', until),
      ])
      if (before.error) throw before.error
      if (after.error) throw after.error
      // Una fila devuelta reemplaza todo; una lectura vacía no borra lo que ya había.
      const total = totals[0] ?? NO_DATA
      const totalsRow = { ad_plan_id: ad.id, date_start: since, date_stop: until, ...metrics(total) }
      const { error: totalsError } = totals[0]
        ? await db.from('ad_insights_totals').upsert(totalsRow)
        : await db.from('ad_insights_totals').upsert(totalsRow, { onConflict: 'ad_plan_id', ignoreDuplicates: true })
      if (totalsError) throw totalsError
      logUpdate(ad.id, await db.from('ad_plans').update({ insights_synced_at: stamp, insights_error: null }).eq('id', ad.id))
      logUpdate(ad.ad_account_id, await db.from('ad_accounts').update({ last_synced_at: stamp, last_error: null }).eq('id', ad.ad_account_id))
      console.log(`[sync-ad-insights] ${ad.id} ${since}..${until} gasto ${total.spend ?? 'sin dato'}`)
    } catch (err) {
      if (isMetaRateLimit(err)) {
        // No se estampa el anuncio: queda pendiente para cuando termine la espera.
        waiting.add(ad.ad_account_id)
        logUpdate(ad.ad_account_id, await db.from('ad_accounts').update({ rate_limited_until: new Date(now.getTime() + RATE_LIMIT_WAIT_MS).toISOString(), last_error: RATE_LIMITED }).eq('id', ad.ad_account_id))
        logUpdate(ad.id, await db.from('ad_plans').update({ insights_error: RATE_LIMITED }).eq('id', ad.id))
        console.error(`[sync-ad-insights] ${ad.ad_account_id}: ${RATE_LIMITED}`)
        continue
      }
      const tokenProblem = isMetaTokenError(err)
      if (tokenProblem) {
        // Con el token que falló: si la reconectaron mientras se leía, no se pausa.
        const secretId = accountById.get(ad.ad_account_id)!.access_token_secret_id
        logUpdate(ad.ad_account_id, await db.from('ad_accounts').update({ status: 'needs_reconnect', last_error: 'Meta rechazó el acceso.' }).eq('id', ad.ad_account_id).eq('access_token_secret_id', secretId))
        tokens.set(ad.ad_account_id, null)
      }
      const message = tokenProblem ? RECONNECT : sanitize(errorMessage(err), token).slice(0, MAX_ERROR_LENGTH)
      logUpdate(ad.id, await db.from('ad_plans').update({ insights_error: message, insights_synced_at: stamp }).eq('id', ad.id))
      console.error(`[sync-ad-insights] ${ad.id}: ${message}`)
    }
  }
}
