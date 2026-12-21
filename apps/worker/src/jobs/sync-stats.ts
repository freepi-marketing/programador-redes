import { readSecret, type Db, type Json } from '@programador/db'
import {
  createZernioClient,
  isMetaRateLimit,
  isMetaTokenError,
  localDay,
  readFacebookStats,
  readInstagramStats,
  readTikTokStats,
  sanitize,
  shiftDay,
  startOfLocalDay,
  statsWindow,
  type AccountStats,
  type GraphClient,
  type PostStat,
  type StatsWindow,
} from '@programador/publishers'
import { isInstagramLogin } from '../publish/route-instagram'

const STALE_MS = 3 * 3_600_000
const FULL_LOOKBACK_DAYS = 90
const RECENT_LOOKBACK_DAYS = 30
const OLD_POSTS_REFRESH_MS = 86_400_000
// Una publicación reciente se lee cada hora, pero solo unos días: releer 30 cada hora triplicaría las llamadas.
const FRESH_STALE_MS = 3_600_000
const FRESH_POST_MS = 48 * 3_600_000
const FRESH_LOOKBACK_DAYS = 3
const QUOTA_PAUSE_MS = 60 * 60_000
const TOKEN_REJECTED = 'Meta rechazó el token; reconecta la cuenta'
const ACCOUNTS_PER_RUN = 10
const MAX_ERROR_LENGTH = 1000

export interface StatsAccount {
  id: string
  brand_id: string
  network: string
  external_id: string
  meta: unknown
  access_token_secret_id: string | null
  stats_full_synced_at?: string | null
  brands: { timezone: string } | null
}

type Reader = (account: StatsAccount, token: string, since: Date, window: StatsWindow) => Promise<AccountStats>
export type StatsReaders = Record<'instagram' | 'facebook' | 'tiktok', Reader>

export function createStatsReaders(graph: GraphClient, instagramGraph: GraphClient): StatsReaders {
  return {
    instagram: (a, token, since, window) =>
      readInstagramStats(isInstagramLogin((a.meta ?? {}) as Record<string, unknown>) ? instagramGraph : graph, a.external_id, token, since, window),
    facebook: (a, token, since, window) => readFacebookStats(graph, a.external_id, token, since, window),
    // En TikTok el token guardado es la llave de Zernio y external_id es la cuenta en Zernio.
    tiktok: (a, token, since, window) => readTikTokStats(createZernioClient(token), a.external_id, localDay(since, a.brands?.timezone ?? 'UTC'), window.today),
  }
}

/** Las columnas son bigint: se redondea y lo que no es número es "sin dato". */
const int = (value: number | null): number | null => (value !== null && Number.isFinite(value) ? Math.round(value) : null)

/** Solo enlaces web: el enlace termina en un href del panel. */
const httpUrl = (value: string | null): string | null => (value && /^https?:\/\//i.test(value) ? value : null)

const toRow = (p: PostStat) => ({
  external_post_id: p.externalId,
  published_at: p.publishedAt,
  caption: p.caption,
  permalink: httpUrl(p.permalink),
  thumbnail_url: p.thumbnailUrl,
  media_type: p.mediaType,
  views: int(p.views),
  reach: int(p.reach),
  likes: int(p.likes),
  comments: int(p.comments),
  shares: int(p.shares),
  saves: int(p.saves),
  clicks: int(p.clicks),
  avg_watch_ms: int(p.avgWatchMs),
  completion_rate: p.completionRate,
  retention: p.retention as unknown as Json,
})

const KEEP_LAST_KNOWN = ['permalink', 'thumbnail_url', 'media_type', 'views', 'reach', 'likes', 'comments', 'shares', 'saves', 'clicks', 'avg_watch_ms', 'completion_rate', 'retention'] as const

async function savePosts(db: Db, account: StatsAccount, posts: PostStat[], now: Date): Promise<void> {
  const unique = [...new Map(posts.map((p) => [p.externalId, p])).values()]
  if (unique.length === 0) return
  const { data: existing, error: readError } = await db
    .from('post_stats')
    .select(`external_post_id, ${KEEP_LAST_KNOWN.join(', ')}`)
    .eq('social_account_id', account.id)
    .in('external_post_id', unique.map((p) => p.externalId))
  if (readError) throw readError
  const previous = new Map(((existing ?? []) as unknown as Record<string, unknown>[]).map((r) => [r.external_post_id, r]))

  const rows = unique.map((p) => {
    const row: Record<string, unknown> = toRow(p)
    const before = previous.get(p.externalId)
    // Una lectura sin dato (permiso, fallo temporal) no borra el último valor conocido.
    if (before) for (const key of KEEP_LAST_KNOWN) row[key] ??= before[key] ?? null
    // Facebook responde alcance 0 aunque haya vistas: no es un dato real.
    if (row.reach === 0 && Number(row.views) > 0) row.reach = null
    return { ...row, social_account_id: account.id, brand_id: account.brand_id, synced_at: now.toISOString() }
  })
  const { error } = await db.from('post_stats').upsert(rows as never, { onConflict: 'social_account_id,external_post_id' })
  if (error) throw error
}

async function saveDays(db: Db, account: StatsAccount, stats: AccountStats, today: string): Promise<void> {
  const keys = { social_account_id: account.id, brand_id: account.brand_id }
  const upsert = async (rows: Record<string, unknown>[]) => {
    const { error } = await db.from('account_stats_daily').upsert(rows as never, { onConflict: 'social_account_id,day' })
    if (error) throw error
  }
  const history = (stats.history ?? []).flatMap((h) => {
    const followers = int(h.followers)
    return followers === null ? [] : [{ ...keys, day: h.day, followers }]
  })
  if (history.length) await upsert(history)
  // Solo columnas con dato: lo tardío reemplaza a lo anterior y un null no borra nada.
  for (const { day, ...metrics } of stats.days) {
    const known = Object.fromEntries(Object.entries(metrics).map(([k, v]) => [k, int(v)]).filter(([, v]) => v !== null))
    if (Object.keys(known).length) await upsert([{ ...keys, day, ...known }])
  }
  const followers = int(stats.followers)
  if (followers !== null) await upsert([{ ...keys, day: today, followers }])
}

/** Publicaciones viejas una vez al día; si ninguna se leyó en 24 h, toca la lectura completa. */
async function lookbackDays(db: Db, account: StatsAccount, window: StatsWindow, timeZone: string, now: Date): Promise<number> {
  const cutoff = startOfLocalDay(shiftDay(window.today, -RECENT_LOOKBACK_DAYS), timeZone).toISOString()
  const { data, error } = await db
    .from('post_stats')
    .select('synced_at')
    .eq('social_account_id', account.id)
    .lt('published_at', cutoff)
    .order('synced_at', { ascending: false })
    .limit(1)
  if (error) throw error
  const last = data?.[0]?.synced_at
  return last && now.getTime() - Date.parse(last) < OLD_POSTS_REFRESH_MS ? RECENT_LOOKBACK_DAYS : FULL_LOOKBACK_DAYS
}

const errorMessage = (err: unknown): string => {
  if (err instanceof Error) return err.message
  const message = (err as { message?: unknown } | null)?.message
  return typeof message === 'string' ? message : 'Error desconocido'
}

async function syncAccount({ db, readers }: { db: Db; readers: StatsReaders }, account: StatsAccount, token: string, full: boolean, now: Date): Promise<{ warnings: string | null; quotaHigh: boolean }> {
  const reader = readers[account.network as keyof StatsReaders]
  if (!reader) throw new Error(`Red sin lector de estadísticas: ${account.network}`)
  const timeZone = account.brands?.timezone ?? 'UTC'
  const window = statsWindow(now, timeZone)
  const back = full ? await lookbackDays(db, account, window, timeZone, now) : FRESH_LOOKBACK_DAYS
  const stats = await reader(account, token, startOfLocalDay(shiftDay(window.today, -back), timeZone), window)
  await savePosts(db, account, stats.posts, now)
  await saveDays(db, account, stats, window.today)
  return { warnings: stats.warnings.length ? stats.warnings.join('; ') : null, quotaHigh: stats.quotaHigh === true }
}

/** Cuentas con algo publicado en 48 horas: lo salido de Planner aún puede no estar en post_stats. */
async function accountsWithFreshPosts(db: Db, now: Date): Promise<string[]> {
  const since = new Date(now.getTime() - FRESH_POST_MS).toISOString()
  const [stats, targets] = await Promise.all([
    db.from('post_stats').select('social_account_id').gte('published_at', since),
    db.from('post_targets').select('social_account_id').eq('status', 'published').gte('published_at', since),
  ])
  if (stats.error) throw stats.error
  if (targets.error) throw targets.error
  return [...new Set([...(stats.data ?? []), ...(targets.data ?? [])].map((r) => r.social_account_id))]
}

/** Trae métricas de las cuentas más atrasadas. Solo un token de Meta rechazado pide reconectar. */
/** Si una cuenta de IG tiene DMs automáticos en cola, pospone sync-stats para reservarle la cuota de Meta. */
async function hasQueuedDms(db: Db, accountId: string): Promise<boolean> {
  try {
    const { data } = await db
      .from('post_comments')
      .select('id, dm_state')
      .eq('social_account_id', accountId)
      .eq('dm_state', 'queued')
      .limit(1)
    return (data ?? []).some((row) => row.dm_state === 'queued')
  } catch {
    return false
  }
}

export async function syncStats({ db, readers }: { db: Db; readers: StatsReaders }, now = new Date()): Promise<void> {
  const staleBefore = new Date(now.getTime() - STALE_MS).toISOString()
  const fresh = await accountsWithFreshPosts(db, now)
  const freshBefore = new Date(now.getTime() - FRESH_STALE_MS).toISOString()
  const due = [`stats_synced_at.is.null`, `stats_full_synced_at.is.null`, `stats_full_synced_at.lt.${staleBefore}`]
  if (fresh.length) due.push(`and(id.in.(${fresh.join(',')}),stats_synced_at.lt.${freshBefore})`)
  const { data, error } = await db
    .from('social_accounts')
    .select('id, brand_id, network, external_id, meta, access_token_secret_id, stats_full_synced_at, brands(timezone)')
    .eq('status', 'active')
    // LinkedIn (perfiles personales) no da estadísticas.
    .in('network', ['instagram', 'facebook', 'tiktok'])
    .or(`quota_high_until.is.null,quota_high_until.lt.${now.toISOString()}`)
    .or(due.join(','))
    .order('stats_synced_at', { ascending: true, nullsFirst: true })
    .limit(ACCOUNTS_PER_RUN)
  if (error) throw error

  for (const account of data ?? []) {
    if (account.network === 'instagram' && await hasQueuedDms(db, account.id)) continue
    let statsError: string | null = null
    let reconnect = false
    let token: string | null = null
    let quotaHigh = false
    const full = !account.stats_full_synced_at || Date.parse(account.stats_full_synced_at) < now.getTime() - STALE_MS
    try {
      token = account.access_token_secret_id ? await readSecret(db, account.access_token_secret_id) : null
      if (!token) throw new Error('No hay token guardado para la cuenta.')
      const read = await syncAccount({ db, readers }, account, token, full, now)
      statsError = read.warnings
      quotaHigh = read.quotaHigh
    } catch (err) {
      reconnect = isMetaTokenError(err)
      quotaHigh = isMetaRateLimit(err)
      statsError = reconnect ? TOKEN_REJECTED : errorMessage(err)
      console.error(`[sync-stats] ${account.id}:`, sanitize(statsError, token))
    }
    const { error: updateError } = await db
      .from('social_accounts')
      .update({
        stats_synced_at: now.toISOString(),
        ...(full ? { stats_full_synced_at: now.toISOString() } : {}),
        stats_error: statsError === null ? null : sanitize(statsError, token).slice(0, MAX_ERROR_LENGTH),
        ...(quotaHigh ? { quota_high_until: new Date(now.getTime() + QUOTA_PAUSE_MS).toISOString() } : {}),
      })
      .eq('id', account.id)
    if (updateError) console.error(`[sync-stats] ${account.id}:`, updateError.message)
    if (reconnect && account.access_token_secret_id) {
      // Con el token que falló: si la reconectaron mientras se leía, no se pausa.
      const { error: statusError } = await db
        .from('social_accounts')
        .update({ status: 'needs_reconnect' })
        .eq('id', account.id)
        .eq('access_token_secret_id', account.access_token_secret_id)
      if (statusError) console.error(`[sync-stats] ${account.id}:`, statusError.message)
    }
  }
}
