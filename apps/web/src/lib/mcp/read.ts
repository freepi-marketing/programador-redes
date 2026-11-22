import type { Db } from '@programador/db'
import { TEAM_TZ } from '@/lib/time'
import type { TargetStatus } from '@/lib/posts/status'
import type { AgendaPost, BrandSummary, PostDetail, PostStatsLite } from './format'

const POST_SELECT =
  'id, title, base_caption, scheduled_at, source, brands(name, timezone), post_targets(status, format, permalink, last_error, published_at, external_id, social_account_id, social_accounts(network, display_name))'

export async function readBrands(db: Db): Promise<BrandSummary[]> {
  const { data, error } = await db.from('brands').select('id, name, timezone, social_accounts(network, display_name, status)').order('name')
  if (error) throw new Error(error.message)
  return (data ?? []).map((b) => ({
    id: b.id,
    name: b.name,
    timezone: b.timezone,
    accounts: (b.social_accounts ?? []).map((a) => ({ network: a.network, display_name: a.display_name, status: a.status })),
  }))
}

export async function readBrandTimezone(db: Db, brandId: string): Promise<string | null> {
  const { data, error } = await db.from('brands').select('timezone').eq('id', brandId).maybeSingle()
  if (error) throw new Error(error.message)
  return data?.timezone ?? null
}

type PostRow = {
  id: string
  title: string | null
  base_caption: string
  scheduled_at: string | null
  source: 'panel' | 'claude'
  brands: { name: string; timezone: string } | null
  post_targets: {
    status: string
    format: string
    permalink: string | null
    last_error: string | null
    published_at: string | null
    external_id: string | null
    social_account_id: string
    social_accounts: { network: string; display_name: string } | null
  }[]
}

function toTargets(row: PostRow) {
  return row.post_targets.map((t) => ({
    network: t.social_accounts?.network ?? '?',
    account: t.social_accounts?.display_name ?? '?',
    status: t.status as TargetStatus,
    format: t.format,
    permalink: t.permalink,
    last_error: t.last_error,
  }))
}

/** Tope de publicaciones por consulta de agenda; si se llega, server.ts avisa que hay más. */
export const AGENDA_LIMIT = 200

export async function readAgenda(db: Db, opts: { fromIso: string; toIso: string; brandId?: string }): Promise<AgendaPost[]> {
  let query = db.from('posts').select(POST_SELECT).gte('scheduled_at', opts.fromIso).lt('scheduled_at', opts.toIso).order('scheduled_at').limit(AGENDA_LIMIT)
  if (opts.brandId) query = query.eq('brand_id', opts.brandId)
  const { data, error } = await query.returns<PostRow[]>()
  if (error) throw new Error(error.message)
  return (data ?? []).map((row) => ({
    id: row.id,
    brand: row.brands?.name ?? '?',
    timezone: row.brands?.timezone ?? TEAM_TZ,
    title: row.title,
    caption: row.base_caption,
    scheduled_at: row.scheduled_at as string,
    source: row.source,
    targets: toTargets(row),
  }))
}

export async function readPost(db: Db, postId: string): Promise<PostDetail | null> {
  const { data: row, error } = await db.from('posts').select(POST_SELECT).eq('id', postId).returns<PostRow[]>().maybeSingle()
  if (error) throw new Error(error.message)
  if (!row) return null

  const published = row.post_targets.filter((t) => t.external_id)
  const stats = new Map<string, PostStatsLite>()
  if (published.length) {
    const { data: rows, error: statsError } = await db
      .from('post_stats')
      .select('social_account_id, external_post_id, views, reach, likes, comments, shares, saves')
      // Los dos .in() traen el producto cruzado (cuenta × id externo); abajo solo se usa el par exacto cuenta:id.
      .in('social_account_id', published.map((t) => t.social_account_id))
      .in('external_post_id', published.map((t) => t.external_id as string))
    if (statsError) throw new Error(statsError.message)
    for (const s of rows ?? []) stats.set(`${s.social_account_id}:${s.external_post_id}`, s)
  }

  const base = toTargets(row)
  return {
    id: row.id,
    brand: row.brands?.name ?? '?',
    timezone: row.brands?.timezone ?? TEAM_TZ,
    title: row.title,
    caption: row.base_caption,
    scheduled_at: row.scheduled_at,
    source: row.source,
    targets: row.post_targets.map((t, i) => ({
      ...base[i],
      published_at: t.published_at,
      stats: t.external_id ? stats.get(`${t.social_account_id}:${t.external_id}`) ?? null : null,
    })),
  }
}
