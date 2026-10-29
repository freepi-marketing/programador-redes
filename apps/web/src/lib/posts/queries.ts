import 'server-only'
import { mediaStorage } from '@/lib/storage'
import { createClient } from '@/lib/supabase/server'
import { readTikTokOptions, type Format, type Network, type TikTokOptions } from '@programador/publishers/rules'
import { columnOf, type BoardColumnId } from './board'
import type { EditorMediaMeta } from './validate'
import type { TargetStatus } from './status'

export interface BrandLite { id: string; name: string; color: string; timezone: string }
export interface AccountLite { id: string; brand_id: string; network: Network; display_name: string; status: string; avatar_url: string | null }
export interface LibraryItem extends EditorMediaMeta { name: string; thumbUrl: string | null; failed: boolean }
export interface TargetRow {
  id: string
  post_id: string
  social_account_id: string
  format: Format
  caption_override: string | null
  options: Record<string, unknown>
  status: TargetStatus
  committed_at: string | null
  last_error: string | null
  permalink: string | null
  published_at: string | null
}
export interface PostRow { id: string; brand_id: string; base_caption: string; scheduled_at: string | null; source: 'panel' | 'claude'; campaign_id: string | null }

async function signedThumbs(paths: (string | null)[]) {
  const storage = mediaStorage()
  const unique = [...new Set(paths.filter((p): p is string => Boolean(p)))]
  return new Map(await Promise.all(unique.map(async (p) => [p, await storage.presignGet(p)] as const)))
}

/** Miniatura firmada del primer archivo (posición 0) de cada destino. */
async function firstMediaThumbs(targetIds: string[]): Promise<Map<string, string>> {
  if (!targetIds.length) return new Map()
  const supabase = await createClient()
  const { data: links } = await supabase.from('post_target_media').select('post_target_id, media_asset_id').eq('position', 0).in('post_target_id', targetIds)
  if (!links?.length) return new Map()
  const { data: assets } = await supabase.from('media_assets').select('id, thumbnail_path').in('id', [...new Set(links.map((l) => l.media_asset_id))])
  const pathById = new Map((assets ?? []).map((a) => [a.id, a.thumbnail_path as string | null]))
  const thumbs = await signedThumbs([...pathById.values()])
  const result = new Map<string, string>()
  for (const l of links) {
    const url = thumbs.get(pathById.get(l.media_asset_id) ?? '')
    if (url) result.set(l.post_target_id, url)
  }
  return result
}

export async function loadBrand(brandId: string): Promise<BrandLite | null> {
  const supabase = await createClient()
  const { data } = await supabase.from('brands').select('id, name, color, timezone').eq('id', brandId).maybeSingle()
  return data
}

export async function loadBrands(): Promise<BrandLite[]> {
  const supabase = await createClient()
  const { data } = await supabase.from('brands').select('id, name, color, timezone').order('name')
  return data ?? []
}

export async function loadAccounts(brandId: string): Promise<AccountLite[]> {
  const supabase = await createClient()
  const { data } = await supabase
    .from('social_accounts')
    .select('id, brand_id, network, display_name, status, avatar_url')
    .eq('brand_id', brandId)
    .order('network')
  return (data ?? []) as AccountLite[]
}

const MEDIA_COLUMNS = 'id, kind, width, height, duration_sec, publish_mime, publish_size_bytes, video_codec, probed_at, probe_error, thumbnail_path, storage_path, purged_at'

interface MediaRow {
  id: string
  kind: 'image' | 'video'
  width: number | null
  height: number | null
  duration_sec: number | string | null
  publish_mime: string | null
  publish_size_bytes: number | null
  video_codec: string | null
  probed_at: string | null
  probe_error: string | null
  thumbnail_path: string | null
  storage_path: string
  purged_at: string | null
}

async function toLibraryItems(rows: MediaRow[]): Promise<LibraryItem[]> {
  const thumbs = await signedThumbs(rows.map((r) => r.thumbnail_path))
  return rows.map((r) => ({
    id: r.id,
    name: r.storage_path.split('/').pop() ?? r.id,
    thumbUrl: r.thumbnail_path ? thumbs.get(r.thumbnail_path) ?? null : null,
    ready: Boolean(r.probed_at && r.publish_mime && !r.probe_error && !r.purged_at),
    purged: Boolean(r.purged_at),
    failed: Boolean(r.probe_error),
    kind: r.kind,
    mime: r.publish_mime ?? '',
    width: r.width ?? 0,
    height: r.height ?? 0,
    durationSec: r.duration_sec === null ? null : Number(r.duration_sec),
    sizeBytes: r.publish_size_bytes ?? 0,
    videoCodec: r.video_codec,
  }))
}

/**
 * Biblioteca de la marca (lo más reciente) más los archivos que ya usa la publicación (includeIds),
 * aunque sean viejos o hayan fallado al procesarse: así el editor los muestra y se pueden quitar.
 */
export async function loadLibrary(brandId: string, includeIds: string[] = []): Promise<LibraryItem[]> {
  const supabase = await createClient()
  const [{ data }, { data: included }] = await Promise.all([
    supabase
      .from('media_assets')
      .select(MEDIA_COLUMNS)
      .eq('brand_id', brandId)
      .not('uploaded_at', 'is', null)
      .is('probe_error', null)
      .is('purged_at', null)
      .order('created_at', { ascending: false })
      .limit(200),
    includeIds.length
      ? supabase.from('media_assets').select(MEDIA_COLUMNS).eq('brand_id', brandId).in('id', includeIds)
      : Promise.resolve({ data: [] as never[] }),
  ])
  const seen = new Set((data ?? []).map((r) => r.id))
  const rows = [...(data ?? []), ...(included ?? []).filter((r) => !seen.has(r.id))]
  return toLibraryItems(rows as MediaRow[])
}

/** Solo esos archivos de la marca (el editor los consulta mientras se procesan). */
export async function loadMediaByIds(brandId: string, ids: string[]): Promise<LibraryItem[]> {
  if (!ids.length) return []
  const supabase = await createClient()
  const { data } = await supabase.from('media_assets').select(MEDIA_COLUMNS).eq('brand_id', brandId).in('id', ids)
  return toLibraryItems((data ?? []) as MediaRow[])
}

export interface PostBundle {
  post: PostRow
  brand: BrandLite
  targets: TargetRow[]
  accounts: AccountLite[]
  mediaIds: string[]
}

export async function loadPost(postId: string): Promise<PostBundle | null> {
  const supabase = await createClient()
  const { data: post } = await supabase.from('posts').select('id, brand_id, base_caption, scheduled_at, source, campaign_id').eq('id', postId).maybeSingle()
  if (!post) return null
  const [brand, targets, accounts] = await Promise.all([
    loadBrand(post.brand_id),
    supabase
      .from('post_targets')
      .select('id, post_id, social_account_id, format, caption_override, options, status, committed_at, last_error, permalink, published_at')
      .eq('post_id', postId)
      .order('id'),
    loadAccounts(post.brand_id),
  ])
  const targetRows = (targets.data ?? []) as TargetRow[]
  const firstTarget = targetRows[0]
  const { data: links } = firstTarget
    ? await supabase.from('post_target_media').select('media_asset_id, position').eq('post_target_id', firstTarget.id).order('position')
    : { data: [] }
  return {
    post: post as PostRow,
    brand: brand!,
    targets: targetRows,
    accounts,
    mediaIds: (links ?? []).map((l) => l.media_asset_id),
  }
}

/** Opciones guardadas del destino de TikTok, si la publicación tiene uno. */
export function tiktokOptionsOf(bundle: PostBundle): TikTokOptions | undefined {
  const networkOf = new Map(bundle.accounts.map((a) => [a.id, a.network]))
  const target = bundle.targets.find((t) => networkOf.get(t.social_account_id) === 'tiktok')
  return target ? readTikTokOptions(target.options ?? {}) : undefined
}

export interface CalendarItem {
  postId: string
  brand: BrandLite
  scheduledAt: string
  caption: string
  thumbUrl: string | null
  targets: { network: Network; format: Format; status: TargetStatus; accountName: string }[]
}

/** Publicaciones con fecha entre fromIso y toIso (UTC), opcionalmente de una sola marca. */
export async function loadCalendar(fromIso: string, toIso: string, brandId?: string): Promise<CalendarItem[]> {
  const supabase = await createClient()
  let query = supabase
    .from('posts')
    .select('id, brand_id, base_caption, scheduled_at')
    .gte('scheduled_at', fromIso)
    .lt('scheduled_at', toIso)
    .order('scheduled_at')
  if (brandId) query = query.eq('brand_id', brandId)
  const { data: posts } = await query
  if (!posts?.length) return []
  const postIds = posts.map((p) => p.id)
  const [{ data: targets }, brands, { data: accounts }] = await Promise.all([
    supabase.from('post_targets').select('id, post_id, social_account_id, format, status').in('post_id', postIds).order('id'),
    loadBrands(),
    supabase.from('social_accounts').select('id, network, display_name'),
  ])
  const brandById = new Map(brands.map((b) => [b.id, b]))
  const accountById = new Map((accounts ?? []).map((a) => [a.id, a]))
  // Igual que el editor: el primer destino (por id) manda en los archivos.
  const firstTargetOf = new Map<string, string>()
  for (const t of targets ?? []) if (!firstTargetOf.has(t.post_id)) firstTargetOf.set(t.post_id, t.id)
  const thumbs = await firstMediaThumbs([...firstTargetOf.values()])
  return posts.map((p) => ({
    postId: p.id,
    brand: brandById.get(p.brand_id)!,
    scheduledAt: p.scheduled_at!,
    caption: p.base_caption,
    thumbUrl: thumbs.get(firstTargetOf.get(p.id) ?? '') ?? null,
    targets: (targets ?? [])
      .filter((t) => t.post_id === p.id)
      .map((t) => {
        const account = accountById.get(t.social_account_id)
        return {
          network: (account?.network ?? 'instagram') as Network,
          format: t.format as Format,
          status: t.status as TargetStatus,
          accountName: account?.display_name ?? '',
        }
      }),
  }))
}

export interface PendingItem {
  targetId: string
  postId: string
  brand: BrandLite
  network: Network
  accountName: string
  format: Format
  status: TargetStatus
  scheduledAt: string | null
  lastError: string | null
  caption: string
}

const PENDING: TargetStatus[] = ['needs_review', 'failed', 'expired', 'paused', 'pending_approval']

export async function loadPending(): Promise<PendingItem[]> {
  const supabase = await createClient()
  const { data: targets } = await supabase
    .from('post_targets')
    .select('id, post_id, social_account_id, format, status, last_error')
    .in('status', PENDING)
  if (!targets?.length) return []
  const [{ data: posts }, brands, { data: accounts }] = await Promise.all([
    supabase.from('posts').select('id, brand_id, base_caption, scheduled_at').in('id', [...new Set(targets.map((t) => t.post_id))]),
    loadBrands(),
    supabase.from('social_accounts').select('id, network, display_name'),
  ])
  const postById = new Map((posts ?? []).map((p) => [p.id, p]))
  const brandById = new Map(brands.map((b) => [b.id, b]))
  const accountById = new Map((accounts ?? []).map((a) => [a.id, a]))
  const order = (s: TargetStatus) => PENDING.indexOf(s)
  return targets
    .map((t) => {
      const post = postById.get(t.post_id)!
      const account = accountById.get(t.social_account_id)
      return {
        targetId: t.id,
        postId: t.post_id,
        brand: brandById.get(post.brand_id)!,
        network: (account?.network ?? 'instagram') as Network,
        accountName: account?.display_name ?? '',
        format: t.format as Format,
        status: t.status as TargetStatus,
        scheduledAt: post.scheduled_at,
        lastError: t.last_error,
        caption: post.base_caption,
      }
    })
    .sort((a, b) => order(a.status) - order(b.status) || (a.scheduledAt ?? '').localeCompare(b.scheduledAt ?? ''))
}

export interface BoardItem extends PendingItem {
  thumbUrl: string | null
  publishedAt: string | null
}

export interface BoardColumnData {
  items: BoardItem[]
  /** Total real, aunque se muestren solo BOARD_LIMIT. */
  total: number
}

const BOARD_LIMIT = 50
const BOARD_STATUS_ORDER: TargetStatus[] = [...PENDING, 'draft', 'scheduled', 'publishing', 'published']
const TARGET_COLUMNS = 'id, post_id, social_account_id, format, status, last_error, published_at'

/** Todos los destinos por columna del tablero; lo publicado solo de los últimos 7 días. */
export async function loadBoard(): Promise<Record<BoardColumnId, BoardColumnData>> {
  const supabase = await createClient()
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
  const [{ data: open }, { data: published }] = await Promise.all([
    supabase.from('post_targets').select(TARGET_COLUMNS).neq('status', 'published'),
    supabase.from('post_targets').select(TARGET_COLUMNS).eq('status', 'published').gte('published_at', since),
  ])
  const targets = [...(open ?? []), ...(published ?? [])]
  const board: Record<BoardColumnId, BoardColumnData> = {
    draft: { items: [], total: 0 },
    approval: { items: [], total: 0 },
    scheduled: { items: [], total: 0 },
    problems: { items: [], total: 0 },
    published: { items: [], total: 0 },
  }
  if (!targets.length) return board
  const [{ data: posts }, brands, { data: accounts }] = await Promise.all([
    supabase.from('posts').select('id, brand_id, base_caption, scheduled_at').in('id', [...new Set(targets.map((t) => t.post_id))]),
    loadBrands(),
    supabase.from('social_accounts').select('id, network, display_name'),
  ])
  const postById = new Map((posts ?? []).map((p) => [p.id, p]))
  const brandById = new Map(brands.map((b) => [b.id, b]))
  const accountById = new Map((accounts ?? []).map((a) => [a.id, a]))
  const order = (s: TargetStatus) => BOARD_STATUS_ORDER.indexOf(s)
  const items = targets
    .map((t) => {
      const post = postById.get(t.post_id)!
      const account = accountById.get(t.social_account_id)
      return {
        targetId: t.id,
        postId: t.post_id,
        brand: brandById.get(post.brand_id)!,
        network: (account?.network ?? 'instagram') as Network,
        accountName: account?.display_name ?? '',
        format: t.format as Format,
        status: t.status as TargetStatus,
        scheduledAt: post.scheduled_at,
        lastError: t.last_error,
        caption: post.base_caption,
        publishedAt: t.published_at,
        thumbUrl: null as string | null,
      }
    })
    .sort((a, b) =>
      a.status === 'published' && b.status === 'published'
        ? (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '')
        : order(a.status) - order(b.status) || (a.scheduledAt ?? '').localeCompare(b.scheduledAt ?? ''),
    )
  for (const item of items) {
    const column = board[columnOf(item.status)]
    column.total++
    if (column.items.length < BOARD_LIMIT) column.items.push(item)
  }
  const shown = Object.values(board).flatMap((c) => c.items)
  const thumbs = await firstMediaThumbs(shown.map((i) => i.targetId))
  for (const item of shown) item.thumbUrl = thumbs.get(item.targetId) ?? null
  return board
}

export async function countPending(): Promise<number> {
  const supabase = await createClient()
  const { count } = await supabase.from('post_targets').select('id', { count: 'exact', head: true }).in('status', PENDING)
  return count ?? 0
}
