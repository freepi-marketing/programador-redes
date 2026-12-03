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
  'id, title, base_caption, scheduled_at, source, deleted_at, brands(name, timezone), post_targets(status, format, permalink, last_error, published_at, external_id, social_account_id, social_accounts(network, display_name))'

export async function readBrands(db: Db): Promise<BrandSummary[]> {
  const { data, error } = await db.from('brands').select('id, name, timezone, social_accounts(id, network, display_name, status)').order('name')
  if (error) throw new Error(error.message)
  return (data ?? []).map((b) => ({
    id: b.id,
    name: b.name,
    timezone: b.timezone,
    accounts: (b.social_accounts ?? []).map((a) => ({ id: a.id, network: a.network, display_name: a.display_name, status: a.status })),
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
  deleted_at: string | null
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
  let query = db.from('posts').select(POST_SELECT).is('deleted_at', null).gte('scheduled_at', opts.fromIso).lt('scheduled_at', opts.toIso).order('scheduled_at').limit(AGENDA_LIMIT)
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

/** Parámetros de query que identifican la publicación (watch?v=, permalink.php?story_fbid=&id=…). */
const LINK_ID_PARAMS = ['fbid', 'id', 'story_fbid', 'v']

/**
 * Enlace sin protocolo, ancla ni "/" final, y de la query solo los parámetros que identifican la publicación
 * (ordenados): así se empareja un reel de Facebook con su estadística sin juntar dos videos de watch?v=.
 */
export function permalinkKey(link: string | null): string | null {
  if (!link) return null
  try {
    const u = new URL(link)
    const ids = LINK_ID_PARAMS.filter((p) => u.searchParams.has(p)).map((p) => `${p}=${u.searchParams.get(p)}`)
    return `${u.host}${u.pathname.replace(/\/+$/, '')}${ids.length ? `?${ids.join('&')}` : ''}`
  } catch {
    return null
  }
}

type LinkStat = PostStatsLite & { social_account_id: string; permalink: string | null }

/** Estadísticas por "cuenta:enlace". Si dos estadísticas distintas dan el mismo enlace, no se usa ninguna. */
export function indexByLink<T extends LinkStat>(rows: T[]): Map<string, T> {
  const index = new Map<string, T>()
  const ambiguous = new Set<string>()
  for (const s of rows) {
    const key = permalinkKey(s.permalink)
    if (!key) continue
    const full = `${s.social_account_id}:${key}`
    if (index.has(full) && index.get(full) !== s) ambiguous.add(full)
    else index.set(full, s)
  }
  for (const key of ambiguous) index.delete(key)
  return index
}

const DAY_MS = 86_400_000

export async function readPost(db: Db, postId: string): Promise<PostDetail | null> {
  const { data: row, error } = await db.from('posts').select(POST_SELECT).eq('id', postId).returns<PostRow[]>().maybeSingle()
  if (error) throw new Error(error.message)
  if (!row) return null

  const published = row.post_targets.filter((t) => t.external_id)
  const stats = new Map<string, PostStatsLite>()
  if (published.length) {
    const { data: rows, error: statsError } = await db
      .from('post_stats')
      .select('social_account_id, external_post_id, views, reach, likes, comments, shares, saves, thumbnail_url')
      // Los dos .in() traen el producto cruzado (cuenta × id externo); abajo solo se usa el par exacto cuenta:id.
      .in('social_account_id', published.map((t) => t.social_account_id))
      .in('external_post_id', published.map((t) => t.external_id as string))
    if (statsError) throw new Error(statsError.message)
    for (const s of rows ?? []) stats.set(`${s.social_account_id}:${s.external_post_id}`, s)
  }

  // Respaldo: en reels de Facebook el destino guarda el id del video y la estadística el de la publicación.
  // Se busca por enlace alrededor de cuándo salió cada destino sin pareja (±2 días); sin fecha de publicación no hay respaldo.
  const unmatched = published.filter((t) => t.published_at && !stats.has(`${t.social_account_id}:${t.external_id}`))
  let byLink = new Map<string, LinkStat>()
  if (unmatched.length) {
    const times = unmatched.map((t) => Date.parse(t.published_at as string))
    const { data: rows, error: linkError } = await db
      .from('post_stats')
      .select('social_account_id, permalink, views, reach, likes, comments, shares, saves, thumbnail_url')
      .in('social_account_id', unmatched.map((t) => t.social_account_id))
      .gte('published_at', new Date(Math.min(...times) - 2 * DAY_MS).toISOString())
      .lte('published_at', new Date(Math.max(...times) + 2 * DAY_MS).toISOString())
      .not('permalink', 'is', null)
      .order('published_at', { ascending: false })
      .limit(200)
    if (linkError) throw new Error(linkError.message)
    byLink = indexByLink(rows ?? [])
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
    deleted_at: row.deleted_at,
    targets: row.post_targets.map((t, i) => ({
      ...base[i],
      published_at: t.published_at,
      stats: t.external_id
        ? stats.get(`${t.social_account_id}:${t.external_id}`) ?? byLink.get(`${t.social_account_id}:${permalinkKey(t.permalink) ?? ''}`) ?? null
        : null,
    })),
  }
}

/** Texto de la persona para ilike: sin % ni _ (comodines) ni la barra invertida (escape). */
function likeTerm(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/[%_\\]/g, '')
}

/** Lo que hay que decidir (aprobar, revisar) va primero; los problemas, de lo más reciente a lo más viejo. */
const TO_DECIDE = ['pending_approval', 'needs_review'] as const
const PROBLEMS = ['failed', 'expired', 'paused'] as const
/** Tope por cada una de las dos consultas de pendientes; si se llega, formatPending avisa. */
export const PENDING_LIMIT = 50

export async function readPending(db: Db): Promise<{ targets: PendingTarget[]; accounts: PendingAccount[]; truncated: boolean }> {
  type Row = {
    status: string
    last_error: string | null
    social_accounts: { network: string; display_name: string } | null
    posts: { id: string; title: string | null; base_caption: string; scheduled_at: string | null; brands: { name: string; timezone: string } | null } | null
  }
  const targetsWith = (statuses: readonly TargetStatus[], ascending: boolean) =>
    db.from('post_targets')
      .select('status, last_error, social_accounts(network, display_name), posts(id, title, base_caption, scheduled_at, brands(name, timezone))')
      .in('status', [...statuses])
      // post_targets no tiene fecha propia: se ordena por la fecha de su publicación.
      .order('posts(scheduled_at)', { ascending, nullsFirst: false })
      .limit(PENDING_LIMIT)
      .returns<Row[]>()
  const [toDecide, problems, { data: accounts, error: accError }] = await Promise.all([
    targetsWith(TO_DECIDE, true),
    targetsWith(PROBLEMS, false),
    db.from('social_accounts').select('network, display_name, status, brands(name)').neq('status', 'active'),
  ])
  if (toDecide.error) throw new Error(toDecide.error.message)
  if (problems.error) throw new Error(problems.error.message)
  if (accError) throw new Error(accError.message)
  const rows = [...(toDecide.data ?? []), ...(problems.data ?? [])]
  return {
    targets: rows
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
    truncated: (toDecide.data?.length ?? 0) >= PENDING_LIMIT || (problems.data?.length ?? 0) >= PENDING_LIMIT,
  }
}

const CAMPAIGN_STATE_COLUMNS = 'ad_account_external_id, campaign_id, name, effective_status, running'

/** Valor entre comillas para un filtro or() de PostgREST (comas o paréntesis del texto no rompen el filtro). */
const quoted = (value: string) => `"${value.replace(/"/g, '\\"')}"`

export async function readPautas(db: Db, opts: { brandId?: string; search?: string }): Promise<{ pautas: PautaSummary[]; loose: MetaCampaign[] }> {
  const term = likeTerm(opts.search)
  // Con búsqueda: campañas de Meta cuyo nombre coincide y las pautas a las que están ligadas.
  let found: { ad_account_external_id: string; campaign_id: string; name: string; effective_status: string; running: boolean }[] = []
  let pautaIdsByCampaign: string[] = []
  if (term) {
    const { data, error: foundError } = await db.from('ad_campaign_state').select(CAMPAIGN_STATE_COLUMNS).ilike('name', `%${term}%`).limit(100)
    if (foundError) throw new Error(foundError.message)
    found = data ?? []
    if (found.length) {
      const { data: linked, error: linkedError } = await db.from('pauta_campaigns')
        .select('pauta_id, ad_account_external_id, campaign_id').in('campaign_id', [...new Set(found.map((s) => s.campaign_id))])
      if (linkedError) throw new Error(linkedError.message)
      const pairs = new Set(found.map((s) => `${s.ad_account_external_id}:${s.campaign_id}`))
      pautaIdsByCampaign = [...new Set((linked ?? []).filter((l) => pairs.has(`${l.ad_account_external_id}:${l.campaign_id}`)).map((l) => l.pauta_id))]
    }
  }

  let query = db.from('pautas').select('id, name, platform, starts_on, ends_on, budget, brands(name)').eq('cancelled', false)
    .order('starts_on', { ascending: false, nullsFirst: false }).limit(50)
  if (opts.brandId) query = query.eq('brand_id', opts.brandId)
  if (term) {
    const byName = `name.ilike.${quoted(`%${term}%`)}`
    query = query.or(pautaIdsByCampaign.length ? `${byName},id.in.(${pautaIdsByCampaign.join(',')})` : byName)
  }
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
    ? await db.from('ad_campaign_state').select(CAMPAIGN_STATE_COLUMNS).in('campaign_id', campaignIds)
    : null
  if (states?.error) throw new Error(states.error.message)
  const stateOf = new Map((states?.data ?? []).map((s) => [`${s.ad_account_external_id}:${s.campaign_id}`, s]))
  const costOf = new Map((costs?.data ?? []).map((c) => [c.pauta_id, c]))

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
  })

  // Campañas que coinciden y no salen ya dentro de una de las pautas mostradas.
  const shown = new Set(linkRows.map((l) => `${l.ad_account_external_id}:${l.campaign_id}`))
  const loose: MetaCampaign[] = found
    .filter((s) => !shown.has(`${s.ad_account_external_id}:${s.campaign_id}`))
    .slice(0, 20)
    .map((s) => ({ name: s.name || s.campaign_id, status: s.effective_status, running: s.running }))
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
  source: string
  /** Estado de cada red, para decidir qué acción vale. */
  states: { status: TargetStatus; committed_at: string | null }[]
  /** En la papelera (null si no). */
  deletedAt: string | null
  targetInfo: TargetInfo[]
}

export interface TargetInfo { id: string; network: string; account: string; status: TargetStatus; externalId: string | null; permalink: string | null; login?: string | null }

export async function readDraftState(db: Db, postId: string): Promise<DraftState | null> {
  type Row = {
    brand_id: string
    base_caption: string
    title: string | null
    scheduled_at: string | null
    campaign_id: string | null
    source: string
    post_targets: {
      social_account_id: string
      format: Format
      caption_override: string | null
      options: Record<string, unknown> | null
      id: string
      status: string
      committed_at: string | null
      external_id: string | null
      permalink: string | null
      social_accounts: { network: string; display_name: string; meta: { login?: string } | null } | null
      post_target_media: { media_asset_id: string; position: number }[]
    }[]
    deleted_at: string | null
  }
  const { data, error } = await db.from('posts')
    .select('brand_id, base_caption, title, scheduled_at, campaign_id, source, deleted_at, post_targets(id, social_account_id, format, caption_override, options, status, committed_at, external_id, permalink, social_accounts(network, display_name, meta), post_target_media(media_asset_id, position))')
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
    source: data.source,
    states: data.post_targets.map((t) => ({ status: t.status as TargetStatus, committed_at: t.committed_at })),
    deletedAt: data.deleted_at,
    /** Para eliminar de redes: mismo orden que targets. */
    targetInfo: data.post_targets.map((t) => ({
      id: t.id,
      network: t.social_accounts?.network ?? '?',
      account: t.social_accounts?.display_name ?? '?',
      status: t.status as TargetStatus,
      externalId: t.external_id,
      permalink: t.permalink,
      login: t.social_accounts?.meta?.login ?? null,
    })),
  }
}
