import type { Db } from '@programador/db'
import type { Format } from '@programador/publishers/rules'
import { TEAM_TZ } from '@/lib/time'
import type { TargetStatus } from '@/lib/posts/status'
import { MEDIA_META_COLUMNS, toMediaMeta, type MediaMetaRow } from '@/lib/posts/data'
import type {
  AgendaPost,
  BrandSummary,
  CampaignSummary,
  MediaSummary,
  MetaCampaign,
  PautaSummary,
  PendingAccount,
  PendingTarget,
  PostDetail,
  PostStatsLite,
} from './format'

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

/** Enlace sin protocolo, query, ancla ni "/" final: así se empareja un reel de Facebook con su estadística. */
export function permalinkKey(link: string | null): string | null {
  if (!link) return null
  try {
    const u = new URL(link)
    return `${u.host}${u.pathname.replace(/\/+$/, '')}`
  } catch {
    return null
  }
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

  // Respaldo: en reels de Facebook el destino guarda el id del video y la estadística el de la publicación.
  const unmatched = published.filter((t) => !stats.has(`${t.social_account_id}:${t.external_id}`))
  const byLink = new Map<string, PostStatsLite>()
  if (unmatched.length) {
    const { data: rows, error: linkError } = await db
      .from('post_stats')
      .select('social_account_id, permalink, views, reach, likes, comments, shares, saves')
      .in('social_account_id', unmatched.map((t) => t.social_account_id))
      .gte('published_at', new Date(Date.parse(row.scheduled_at ?? '1970-01-01') - 2 * 86_400_000).toISOString())
      .not('permalink', 'is', null)
      .limit(200)
    if (linkError) throw new Error(linkError.message)
    for (const s of rows ?? []) {
      const key = permalinkKey(s.permalink)
      if (key) byLink.set(`${s.social_account_id}:${key}`, s)
    }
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
      stats: t.external_id
        ? stats.get(`${t.social_account_id}:${t.external_id}`) ?? byLink.get(`${t.social_account_id}:${permalinkKey(t.permalink) ?? ''}`) ?? null
        : null,
    })),
  }
}

/** Texto de la persona para ilike: sin % ni _, que actuarían como comodines. */
function likeTerm(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/[%_]/g, '')
}

const ATTENTION = ['pending_approval', 'failed', 'needs_review', 'expired', 'paused'] as const

export async function readPending(db: Db): Promise<{ targets: PendingTarget[]; accounts: PendingAccount[] }> {
  type Row = {
    status: string
    last_error: string | null
    social_accounts: { network: string; display_name: string } | null
    posts: { id: string; title: string | null; base_caption: string; scheduled_at: string | null; brands: { name: string; timezone: string } | null } | null
  }
  const [{ data: targets, error }, { data: accounts, error: accError }] = await Promise.all([
    db.from('post_targets')
      .select('status, last_error, social_accounts(network, display_name), posts(id, title, base_caption, scheduled_at, brands(name, timezone))')
      .in('status', [...ATTENTION])
      .limit(100)
      .returns<Row[]>(),
    db.from('social_accounts').select('network, display_name, status, brands(name)').neq('status', 'active'),
  ])
  if (error) throw new Error(error.message)
  if (accError) throw new Error(accError.message)
  return {
    targets: (targets ?? [])
      .flatMap((t) => (t.posts ? [{ ...t, posts: t.posts }] : []))
      .map((t) => ({
        postId: t.posts.id,
        brand: t.posts.brands?.name ?? '?',
        timezone: t.posts.brands?.timezone ?? TEAM_TZ,
        title: t.posts.title,
        caption: t.posts.base_caption,
        scheduled_at: t.posts.scheduled_at,
        network: t.social_accounts?.network ?? '?',
        account: t.social_accounts?.display_name ?? '?',
        status: t.status as TargetStatus,
        last_error: t.last_error,
      }))
      .sort((a, b) => (a.scheduled_at ?? '').localeCompare(b.scheduled_at ?? '')),
    accounts: (accounts ?? []).map((a) => ({
      brand: (a.brands as { name: string } | null)?.name ?? '?',
      network: a.network,
      account: a.display_name,
      status: a.status,
    })),
  }
}

export async function readPautas(db: Db, opts: { brandId?: string; search?: string }): Promise<{ pautas: PautaSummary[]; loose: MetaCampaign[] }> {
  let query = db.from('pautas').select('id, name, platform, starts_on, ends_on, budget, brands(name)').eq('cancelled', false)
    .order('starts_on', { ascending: false, nullsFirst: false }).limit(50)
  if (opts.brandId) query = query.eq('brand_id', opts.brandId)
  const { data: rows, error } = await query
  if (error) throw new Error(error.message)
  const ids = (rows ?? []).map((r) => r.id)
  const [costs, links] = await Promise.all([
    ids.length ? db.from('pauta_costs').select('pauta_id, cost, currency, running').in('pauta_id', ids) : null,
    ids.length ? db.from('pauta_campaigns').select('pauta_id, ad_account_external_id, campaign_id').in('pauta_id', ids) : null,
  ])
  if (costs?.error) throw new Error(costs.error.message)
  if (links?.error) throw new Error(links.error.message)
  const linkRows = links?.data ?? []
  const campaignIds = [...new Set(linkRows.map((l) => l.campaign_id))]
  const states = campaignIds.length
    ? await db.from('ad_campaign_state').select('ad_account_external_id, campaign_id, name, effective_status, running').in('campaign_id', campaignIds)
    : null
  if (states?.error) throw new Error(states.error.message)
  const stateOf = new Map((states?.data ?? []).map((s) => [`${s.ad_account_external_id}:${s.campaign_id}`, s]))
  const costOf = new Map((costs?.data ?? []).map((c) => [c.pauta_id, c]))
  const term = likeTerm(opts.search)

  const pautas: PautaSummary[] = (rows ?? []).map((r) => {
    const c = costOf.get(r.id)
    const campaigns = linkRows
      .filter((l) => l.pauta_id === r.id)
      .map((l) => stateOf.get(`${l.ad_account_external_id}:${l.campaign_id}`))
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .map((s) => ({ name: s.name || s.campaign_id, status: s.effective_status, running: s.running }))
    return {
      id: r.id,
      brand: (r.brands as { name: string } | null)?.name ?? '',
      name: r.name,
      platform: r.platform,
      startsOn: r.starts_on,
      endsOn: r.ends_on,
      budget: r.budget === null ? null : Number(r.budget),
      cost: c?.cost === null || c?.cost === undefined ? null : Number(c.cost),
      currency: c?.currency ?? 'MXN',
      running: c?.running ?? null,
      campaigns,
    }
  }).filter((p) => !term || p.name.toLowerCase().includes(term) || p.campaigns.some((c) => c.name.toLowerCase().includes(term)))

  let loose: MetaCampaign[] = []
  if (term) {
    const linked = new Set(linkRows.map((l) => `${l.ad_account_external_id}:${l.campaign_id}`))
    const { data: found, error: foundError } = await db.from('ad_campaign_state')
      .select('ad_account_external_id, campaign_id, name, effective_status, running').ilike('name', `%${term}%`).limit(20)
    if (foundError) throw new Error(foundError.message)
    loose = (found ?? [])
      .filter((s) => !linked.has(`${s.ad_account_external_id}:${s.campaign_id}`))
      .map((s) => ({ name: s.name || s.campaign_id, status: s.effective_status, running: s.running }))
  }
  return { pautas, loose }
}

export async function readMedia(db: Db, opts: { brandId: string; search?: string }): Promise<MediaSummary[]> {
  let query = db.from('media_assets').select(`${MEDIA_META_COLUMNS}, storage_path, created_at`)
    .eq('brand_id', opts.brandId).not('uploaded_at', 'is', null).is('purged_at', null)
    .order('created_at', { ascending: false }).limit(30)
  const term = likeTerm(opts.search)
  if (term) query = query.ilike('storage_path', `%${term}%`)
  const { data, error } = await query.returns<(MediaMetaRow & { storage_path: string; created_at: string })[]>()
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => {
    const m = toMediaMeta(r)
    return {
      id: r.id, name: r.storage_path.split('/').pop() ?? r.id, kind: m.kind, ready: m.ready, failed: m.failed,
      width: m.width, height: m.height, durationSec: m.durationSec, sizeBytes: m.sizeBytes, createdAt: r.created_at,
    }
  })
}

export async function readCampaigns(db: Db, brandId?: string): Promise<CampaignSummary[]> {
  let query = db.from('campaigns').select('id, name, objective, starts_on, ends_on, status, brands(name)').order('starts_on', { ascending: false }).limit(50)
  if (brandId) query = query.eq('brand_id', brandId)
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return (data ?? []).map((c) => ({
    id: c.id, brand: (c.brands as { name: string } | null)?.name ?? '', name: c.name, objective: c.objective,
    startsOn: c.starts_on, endsOn: c.ends_on, status: c.status,
  }))
}

export interface DraftState {
  brandId: string
  caption: string
  title: string | null
  scheduledAt: string | null
  campaignId: string | null
  editable: boolean
  mediaIds: string[]
  targets: { accountId: string; format: Format; captionOverride: string; options: Record<string, unknown> }[]
}

export async function readDraftState(db: Db, postId: string): Promise<DraftState | null> {
  type Row = {
    brand_id: string
    base_caption: string
    title: string | null
    scheduled_at: string | null
    campaign_id: string | null
    post_targets: {
      social_account_id: string
      format: Format
      caption_override: string | null
      options: Record<string, unknown> | null
      status: string
      post_target_media: { media_asset_id: string; position: number }[]
    }[]
  }
  const { data, error } = await db.from('posts')
    .select('brand_id, base_caption, title, scheduled_at, campaign_id, post_targets(social_account_id, format, caption_override, options, status, post_target_media(media_asset_id, position))')
    .eq('id', postId).returns<Row[]>().maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  const first = data.post_targets[0]
  return {
    brandId: data.brand_id,
    caption: data.base_caption,
    title: data.title,
    scheduledAt: data.scheduled_at,
    campaignId: data.campaign_id,
    editable: data.post_targets.every((t) => t.status === 'draft'),
    // El panel usa los mismos archivos en todos los destinos.
    mediaIds: first ? [...first.post_target_media].sort((a, b) => a.position - b.position).map((m) => m.media_asset_id) : [],
    targets: data.post_targets.map((t) => ({ accountId: t.social_account_id, format: t.format, captionOverride: t.caption_override ?? '', options: t.options ?? {} })),
  }
}
