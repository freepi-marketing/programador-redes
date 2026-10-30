import { readSecret, type Db, type Json } from '@programador/db'
import {
  createZernioClient,
  isMetaTokenError,
  readFacebookStats,
  readInstagramStats,
  readTikTokStats,
  type AccountStats,
  type GraphClient,
  type PostStat,
} from '@programador/publishers'
import { isInstagramLogin } from '../publish/route-instagram'

const STALE_MS = 3 * 3_600_000
const LOOKBACK_MS = 90 * 86_400_000
const ACCOUNTS_PER_RUN = 10
const MAX_ERROR_LENGTH = 1000

export interface StatsAccount {
  id: string
  brand_id: string
  network: string
  external_id: string
  meta: unknown
  access_token_secret_id: string | null
}

type Reader = (account: StatsAccount, token: string, since: Date) => Promise<AccountStats>
export type StatsReaders = Record<'instagram' | 'facebook' | 'tiktok', Reader>

export function createStatsReaders(graph: GraphClient, instagramGraph: GraphClient): StatsReaders {
  return {
    instagram: (a, token, since) =>
      readInstagramStats(isInstagramLogin((a.meta ?? {}) as Record<string, unknown>) ? instagramGraph : graph, a.external_id, token, since),
    facebook: (a, token, since) => readFacebookStats(graph, a.external_id, token, since),
    // En TikTok el token guardado es la llave de Zernio y external_id es la cuenta en Zernio.
    tiktok: (a, token, since) => readTikTokStats(createZernioClient(token), a.external_id, since.toISOString().slice(0, 10)),
  }
}

const toRow = (p: PostStat) => ({
  external_post_id: p.externalId,
  published_at: p.publishedAt,
  caption: p.caption,
  permalink: p.permalink,
  thumbnail_url: p.thumbnailUrl,
  media_type: p.mediaType,
  views: p.views,
  reach: p.reach,
  likes: p.likes,
  comments: p.comments,
  shares: p.shares,
  saves: p.saves,
  clicks: p.clicks,
  avg_watch_ms: p.avgWatchMs,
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
    return { ...row, social_account_id: account.id, brand_id: account.brand_id, synced_at: now.toISOString() }
  })
  const { error } = await db.from('post_stats').upsert(rows as never, { onConflict: 'social_account_id,external_post_id' })
  if (error) throw error
}

async function saveDays(db: Db, account: StatsAccount, stats: AccountStats, now: Date): Promise<void> {
  const day = now.toISOString().slice(0, 10)
  const keys = { social_account_id: account.id, brand_id: account.brand_id }
  // Solo las columnas con dato: al chocar con la fila del día, las demás se conservan.
  const known = Object.fromEntries(Object.entries(stats.today).filter(([, v]) => v !== null))
  const upsert = async (rows: Record<string, unknown>[]) => {
    const { error } = await db.from('account_stats_daily').upsert(rows as never, { onConflict: 'social_account_id,day' })
    if (error) throw error
  }
  const history = (stats.history ?? []).filter((h) => h.day !== day).map((h) => ({ ...keys, day: h.day, followers: h.followers }))
  if (history.length) await upsert(history)
  if (Object.keys(known).length) await upsert([{ ...keys, day, ...known }])
}

const errorMessage = (err: unknown): string => {
  if (err instanceof Error) return err.message
  const message = (err as { message?: unknown } | null)?.message
  return typeof message === 'string' ? message : 'Error desconocido'
}

async function syncAccount({ db, readers }: { db: Db; readers: StatsReaders }, account: StatsAccount, now: Date): Promise<string | null> {
  const reader = readers[account.network as keyof StatsReaders]
  if (!reader) throw new Error(`Red sin lector de estadísticas: ${account.network}`)
  const token = account.access_token_secret_id ? await readSecret(db, account.access_token_secret_id) : null
  if (!token) throw new Error('No hay token guardado para la cuenta.')
  const stats = await reader(account, token, new Date(now.getTime() - LOOKBACK_MS))
  await savePosts(db, account, stats.posts, now)
  await saveDays(db, account, stats, now)
  return stats.warnings.length ? stats.warnings.join('; ') : null
}

/** Trae métricas de las cuentas más atrasadas. Solo un token de Meta rechazado pide reconectar. */
export async function syncStats({ db, readers }: { db: Db; readers: StatsReaders }, now = new Date()): Promise<void> {
  const staleBefore = new Date(now.getTime() - STALE_MS).toISOString()
  const { data, error } = await db
    .from('social_accounts')
    .select('id, brand_id, network, external_id, meta, access_token_secret_id')
    .eq('status', 'active')
    .or(`stats_synced_at.is.null,stats_synced_at.lt.${staleBefore}`)
    .order('stats_synced_at', { ascending: true, nullsFirst: true })
    .limit(ACCOUNTS_PER_RUN)
  if (error) throw error

  for (const account of data ?? []) {
    let statsError: string | null = null
    let reconnect = false
    try {
      statsError = await syncAccount({ db, readers }, account, now)
    } catch (err) {
      statsError = errorMessage(err)
      reconnect = isMetaTokenError(err)
      console.error(`[sync-stats] ${account.id}:`, statsError)
    }
    const { error: updateError } = await db
      .from('social_accounts')
      .update({ stats_synced_at: now.toISOString(), stats_error: statsError?.slice(0, MAX_ERROR_LENGTH) ?? null })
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
