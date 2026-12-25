import 'server-only'
import { chunks } from '@/lib/supabase/chunks'
import { createClient } from '@/lib/supabase/server'
import type { Network } from '@programador/publishers/rules'
import { TEAM_TZ } from '@/lib/time'
import { accountKey, periodStart, STATS_NETWORKS, type FollowerRow, type StatsNetwork, type StatsPost } from './summary'

export interface StatsAccount {
  id: string
  brand_id: string
  network: Network
  external_id: string
  display_name: string
  stats_synced_at: string | null
  stats_error: string | null
}
export interface StatsPostRow extends StatsPost {
  id: string
  accountId: string
  brandId: string
  caption: string
  permalink: string | null
  thumbnailUrl: string | null
  mediaType: string | null
  /** Se eliminó de la red: los números se quedan. */
  removedAt: string | null
}

const PAGE = 1000

/** PostgREST corta en 1000 filas: un total a medias se vería como un dato real, así que se pagina y un error no se calla. */
async function allPages<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await fetchPage(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    rows.push(...(data ?? []))
    if ((data?.length ?? 0) < PAGE) return rows
  }
}

export interface StatsRange {
  fromIso: string
  toIso?: string
  fromDay: string
  toDay?: string
}

export async function loadStats({ brandId, network, days, now, range }: { brandId: string | null; network: StatsNetwork | null; days: number; now: number; range?: StatsRange }) {
  const supabase = await createClient()
  // LinkedIn (perfiles personales) no da estadísticas: no entra aquí.
  let accountsQuery = supabase.from('social_accounts').select('id, brand_id, network, external_id, display_name, stats_synced_at, stats_error').in('network', [...STATS_NETWORKS]).order('display_name')
  if (brandId) accountsQuery = accountsQuery.eq('brand_id', brandId)
  if (network) accountsQuery = accountsQuery.eq('network', network)
  const { data, error } = await accountsQuery
  if (error) throw new Error(error.message)
  const accounts = (data ?? []) as StatsAccount[]
  if (!accounts.length) return { accounts, posts: [] as StatsPostRow[], followers: [] as FollowerRow[] }

  const ids = accounts.map((a) => a.id)
  const keyById = new Map(accounts.map((a) => [a.id, accountKey(a)]))
  const fallback = periodStart(now, days, TEAM_TZ)
  const sinceDay = range?.fromDay ?? fallback.day
  const since = range?.fromIso ?? fallback.iso
  const until = range?.toIso
  const untilDay = range?.toDay
  // Por grupos de cuentas (la URL tiene límite); el orden final se rehace al juntar.
  const [postGroups, followerGroups] = await Promise.all([
    Promise.all(chunks(ids).map((group) => allPages((from, to) => {
      let q = supabase
        .from('post_stats')
        .select('id, social_account_id, brand_id, external_post_id, published_at, caption, permalink, thumbnail_url, media_type, views, reach, likes, comments, shares, saves, completion_rate, synced_at, removed_at')
        .in('social_account_id', group)
        .gte('published_at', since)
      if (until) q = q.lt('published_at', until)
      return q.order('published_at', { ascending: false }).order('id').range(from, to)
    }))),
    Promise.all(chunks(ids).map((group) => allPages((from, to) => {
      let q = supabase
        .from('account_stats_daily')
        .select('social_account_id, day, followers')
        .in('social_account_id', group)
        .gte('day', sinceDay)
      if (untilDay) q = q.lte('day', untilDay)
      return q.order('day').order('social_account_id').range(from, to)
    }))),
  ])
  const postRows = postGroups.flat().sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? '') || a.id.localeCompare(b.id))
  const followerRows = followerGroups.flat().sort((a, b) => a.day.localeCompare(b.day) || a.social_account_id.localeCompare(b.social_account_id))

  const posts: StatsPostRow[] = postRows.map((p) => ({
    id: p.id,
    accountId: p.social_account_id,
    brandId: p.brand_id,
    accountKey: keyById.get(p.social_account_id)!,
    externalPostId: p.external_post_id,
    publishedAt: p.published_at,
    syncedAt: p.synced_at,
    caption: p.caption,
    permalink: p.permalink,
    thumbnailUrl: p.thumbnail_url,
    mediaType: p.media_type,
    removedAt: p.removed_at,
    views: p.views,
    reach: p.reach,
    likes: p.likes,
    comments: p.comments,
    shares: p.shares,
    saves: p.saves,
    completionRate: p.completion_rate,
  }))
  const followers: FollowerRow[] = followerRows.map((r) => ({ accountKey: keyById.get(r.social_account_id)!, day: r.day, followers: r.followers }))
  return { accounts, posts, followers }
}

/** Números de cada destino publicado, por `social_account_id` + `external_id`. Sin fila, no aparece. */
export async function loadTargetStats(targets: { id: string; social_account_id: string; external_id: string | null }[]) {
  const published = targets.filter((t) => t.external_id)
  if (!published.length) return new Map<string, TargetStats>()
  const supabase = await createClient()
  const { data } = await supabase
    .from('post_stats')
    .select('social_account_id, external_post_id, views, reach, likes, comments, shares, saves, clicks, avg_watch_ms, completion_rate, retention, synced_at')
    .in('social_account_id', [...new Set(published.map((t) => t.social_account_id))])
    .in('external_post_id', published.map((t) => t.external_id!))
  const result = new Map<string, TargetStats>()
  for (const t of published) {
    const row = data?.find((r) => r.social_account_id === t.social_account_id && r.external_post_id === t.external_id)
    if (row) result.set(t.id, row)
  }
  return result
}

export interface TargetStats {
  views: number | null
  reach: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  saves: number | null
  clicks: number | null
  avg_watch_ms: number | null
  completion_rate: number | null
  retention: unknown
  synced_at: string
}

export interface StoryInsightRow {
  id: string
  accountId: string
  brandId: string
  externalStoryId: string
  mediaType: string | null
  thumbnailUrl: string | null
  publishedAt: string | null
  views: number | null
  reach: number | null
  replies: number | null
  tapsForward: number | null
  tapsBack: number | null
  exits: number | null
  source: 'poll' | 'webhook'
  syncedAt: string
}

/** Historias de Instagram capturadas (en vivo o por cierre webhook 24 h) en el rango seleccionado. */
export async function loadStoryInsights({
  accountIds,
  fromIso,
  toIso,
}: {
  accountIds: string[]
  fromIso: string
  toIso?: string
}): Promise<StoryInsightRow[]> {
  if (!accountIds.length) return []
  const supabase = await createClient()
  const groups = await Promise.all(
    chunks(accountIds).map((group) =>
      allPages((from, to) => {
        let q = supabase
          .from('ig_story_insights')
          .select('id, social_account_id, brand_id, external_story_id, media_type, thumbnail_url, published_at, views, reach, replies, taps_forward, taps_back, exits, source, synced_at')
          .in('social_account_id', group)
          .gte('published_at', fromIso)
        if (toIso) q = q.lt('published_at', toIso)
        return q.order('published_at', { ascending: false }).order('id').range(from, to)
      }),
    ),
  )
  return groups
    .flat()
    .sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? '') || a.id.localeCompare(b.id))
    .map((r) => ({
      id: r.id,
      accountId: r.social_account_id,
      brandId: r.brand_id,
      externalStoryId: r.external_story_id,
      mediaType: r.media_type,
      thumbnailUrl: r.thumbnail_url,
      publishedAt: r.published_at,
      views: r.views,
      reach: r.reach,
      replies: r.replies,
      tapsForward: r.taps_forward,
      tapsBack: r.taps_back,
      exits: r.exits,
      source: r.source === 'webhook' ? 'webhook' : 'poll',
      syncedAt: r.synced_at,
    }))
}
