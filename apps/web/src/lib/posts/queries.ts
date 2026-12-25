import 'server-only'
import { mediaStorage } from '@/lib/storage'
import { createClient } from '@/lib/supabase/server'
import { readCollaborators, readCover, readStoryAssist, readTikTokOptions, type Format, type ReelCover, type Network, type StoryAssist, type TikTokOptions } from '@programador/publishers/rules'
import { topCollaborators } from './collaborators'
import { BOARD_COLUMNS, sortBoardItems, statusesOf, type BoardColumnId } from './board'
import type { EditorMediaMeta } from './validate'
import { needsApproval, type TargetStatus } from './status'
import { MEDIA_META_COLUMNS, toMediaMeta, type MediaMetaRow } from './data'

export interface BrandLite { id: string; name: string; color: string; timezone: string }
export interface AccountLite { id: string; brand_id: string; network: Network; display_name: string; status: string; avatar_url: string | null; /** 'instagram' si entra con login directo de Instagram. */ login?: string | null }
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
  external_id: string | null
}
export interface PostRow { id: string; brand_id: string; base_caption: string; scheduled_at: string | null; source: 'panel' | 'claude'; campaign_id: string | null; title: string | null; notion_page_id: string | null; deleted_at: string | null }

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

export async function postNeedsApproval(postId: string): Promise<boolean> {
  const supabase = await createClient()
  const { data } = await supabase.from('posts').select('source, brands(auto_approve_claude)').eq('id', postId).maybeSingle()
  return needsApproval(data?.source, data?.brands?.auto_approve_claude)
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
    .select('id, brand_id, network, display_name, status, avatar_url, login:meta->>login')
    .eq('brand_id', brandId)
    .order('network')
  return withAvatars((data ?? []) as AccountLite[])
}

/** La foto vive en R2 (el worker la renueva a diario): los enlaces de las redes caducan en días. */
export async function withAvatars<T extends { id: string; avatar_url: string | null }>(accounts: T[]): Promise<T[]> {
  const storage = mediaStorage()
  return Promise.all(accounts.map(async (a) => ({ ...a, avatar_url: await storage.presignGet(`avatars/${a.id}.jpg`) })))
}

const MEDIA_COLUMNS = `${MEDIA_META_COLUMNS}, thumbnail_path, storage_path`

interface MediaRow extends MediaMetaRow {
  thumbnail_path: string | null
  storage_path: string
}

async function toLibraryItems(rows: MediaRow[]): Promise<LibraryItem[]> {
  const thumbs = await signedThumbs(rows.map((r) => r.thumbnail_path))
  return rows.map((r) => ({
    ...toMediaMeta(r),
    name: r.storage_path.split('/').pop() ?? r.id,
    thumbUrl: r.thumbnail_path ? thumbs.get(r.thumbnail_path) ?? null : null,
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

/** URL firmada del video para elegir el cuadro de portada; null si no es un video disponible de la marca (RLS). */
export async function loadVideoUrl(brandId: string, mediaId: string): Promise<string | null> {
  const supabase = await createClient()
  const { data } = await supabase.from('media_assets').select('kind, publish_path, storage_path, purged_at').eq('brand_id', brandId).eq('id', mediaId).maybeSingle()
  if (!data || data.kind !== 'video' || data.purged_at) return null
  return mediaStorage().presignGet(data.publish_path ?? data.storage_path)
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
  const { data: post } = await supabase.from('posts').select('id, brand_id, base_caption, scheduled_at, source, campaign_id, title, notion_page_id, deleted_at').eq('id', postId).maybeSingle()
  if (!post) return null
  const [brand, targets, accounts] = await Promise.all([
    loadBrand(post.brand_id),
    supabase
      .from('post_targets')
      .select('id, post_id, social_account_id, format, caption_override, options, status, committed_at, last_error, permalink, published_at, external_id')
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

/** Colaboradores guardados en el destino de Instagram, si la publicación tiene uno. */
export function collaboratorsOf(bundle: PostBundle): string[] {
  const networkOf = new Map(bundle.accounts.map((a) => [a.id, a.network]))
  const target = bundle.targets.find((t) => networkOf.get(t.social_account_id) === 'instagram')
  return target ? readCollaborators(target.options ?? {}) : []
}

/** Portada guardada en el destino de Instagram, si la publicación tiene uno. */
export function coverOf(bundle: PostBundle): ReelCover | null {
  const networkOf = new Map(bundle.accounts.map((a) => [a.id, a.network]))
  const target = bundle.targets.find((t) => networkOf.get(t.social_account_id) === 'instagram')
  return target ? readCover(target.options ?? {}) : null
}

/** Modo asistido por Telegram guardado en destinos Story. */
export function storyAssistOf(bundle: PostBundle): StoryAssist | null {
  const target = bundle.targets.find((t) => t.format === 'story')
  return target ? readStoryAssist(target.options ?? {}) : null
}

/** Archivos que el editor debe tener a la mano: los de la publicación y la imagen de portada, aunque sea vieja. */
export function coverMediaIds(bundle: PostBundle): string[] {
  const cover = coverOf(bundle)
  return cover?.kind === 'image' && !bundle.mediaIds.includes(cover.mediaId) ? [...bundle.mediaIds, cover.mediaId] : bundle.mediaIds
}

/** Sugerencias: los colaboradores más usados en las publicaciones recientes de Instagram de la marca. */
export async function loadCollaboratorSuggestions(brandId: string): Promise<string[]> {
  const supabase = await createClient()
  const { data } = await supabase
    .from('posts')
    .select('id, post_targets!inner(options, social_accounts!inner(network))')
    .eq('brand_id', brandId)
    .eq('post_targets.social_accounts.network', 'instagram')
    .is('deleted_at', null)
    .not('post_targets.options->instagram->collaborators', 'is', null)
    .order('created_at', { ascending: false })
    .limit(100)
  return topCollaborators((data ?? []).flatMap((p) => p.post_targets.map((t) => ({ post_id: p.id, options: t.options }))))
}

export interface CalendarItem {
  postId: string
  brand: BrandLite
  scheduledAt: string
  caption: string
  /** Nombre de la pieza de Notion; las tarjetas lo muestran si no hay texto. */
  title: string | null
  thumbUrl: string | null
  targets: { network: Network; format: Format; status: TargetStatus; accountName: string }[]
}

/** Publicaciones con fecha entre fromIso y toIso (UTC), opcionalmente de una sola marca. */
export async function loadCalendar(fromIso: string, toIso: string, brandId?: string): Promise<CalendarItem[]> {
  const supabase = await createClient()
  let query = supabase
    .from('posts')
    .select('id, brand_id, base_caption, scheduled_at, title')
    .is('deleted_at', null)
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
    title: p.title,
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

export interface BoardItem extends PendingItem {
  permalink: string | null
  thumbUrl: string | null
  publishedAt: string | null
}

export interface BoardColumnData {
  items: BoardItem[]
  /** Total real, aunque se muestren solo BOARD_LIMIT. */
  total: number
}

const BOARD_LIMIT = 120
/** Publicación y cuenta embebidas (a uno): una consulta por columna, sin listas de ids en la URL. */
const BOARD_SELECT = 'id, post_id, brand_id, format, status, caption_override, last_error, permalink, published_at, posts!inner(base_caption, scheduled_at, title, deleted_at), social_accounts!inner(network, display_name)'

interface BoardRow {
  permalink: string | null
  id: string
  post_id: string
  brand_id: string
  format: Format
  status: TargetStatus
  caption_override: string | null
  last_error: string | null
  published_at: string | null
  posts: { base_caption: string; scheduled_at: string | null; title: string | null } | null
  social_accounts: { network: Network; display_name: string } | null
}

/**
 * Hasta BOARD_LIMIT destinos por columna, con el total real de cada una; lo publicado solo de los últimos 7 días.
 * Cada columna se pide ya ordenada en la base (lo publicado por fecha de publicación, lo demás por la fecha
 * programada de su publicación) y luego se ordena en memoria por estado, así que con más de BOARD_LIMIT
 * se muestran los más próximos de la columna.
 */
export async function loadBoard(): Promise<Record<BoardColumnId, BoardColumnData>> {
  const supabase = await createClient()
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
  const [brands, ...columns] = await Promise.all([
    loadBrands(),
    ...BOARD_COLUMNS.map(async ({ id }) => {
      const statuses = statusesOf(id)
      const isPublished = id === 'published'
      // Lo que está en la papelera no cuenta ni se muestra.
      let countQuery = supabase.from('post_targets').select('id, posts!inner(deleted_at)', { count: 'exact', head: true }).in('status', statuses).is('posts.deleted_at', null)
      let rowsQuery = supabase.from('post_targets').select(BOARD_SELECT).in('status', statuses).is('posts.deleted_at', null)
      if (isPublished) {
        countQuery = countQuery.gte('published_at', since)
        rowsQuery = rowsQuery.gte('published_at', since).order('published_at', { ascending: false })
      } else {
        rowsQuery = rowsQuery.order('posts(scheduled_at)', { ascending: true, nullsFirst: true })
      }
      const [{ count }, { data }] = await Promise.all([countQuery, rowsQuery.order('id').limit(BOARD_LIMIT)])
      return { id, total: count ?? 0, rows: (data ?? []) as unknown as BoardRow[] }
    }),
  ])
  const brandById = new Map(brands.map((b) => [b.id, b]))
  const board = {} as Record<BoardColumnId, BoardColumnData>
  for (const { id, total, rows } of columns) {
    const items: BoardItem[] = []
    for (const t of rows) {
      const brand = brandById.get(t.brand_id)
      // Si falta algo (p. ej. se borró mientras se leía), se omite la tarjeta en vez de romper la página.
      if (!t.posts || !t.social_accounts || !brand) continue
      items.push({
        targetId: t.id,
        postId: t.post_id,
        brand,
        network: t.social_accounts.network,
        accountName: t.social_accounts.display_name,
        format: t.format,
        status: t.status,
        scheduledAt: t.posts.scheduled_at,
        lastError: t.last_error,
        caption: t.caption_override?.trim() || t.posts.base_caption || (t.posts.title ?? ''),
        publishedAt: t.published_at,
        permalink: t.permalink,
        thumbUrl: null,
      })
    }
    board[id] = { items: sortBoardItems(items), total }
  }
  const shown = Object.values(board).flatMap((c) => c.items)
  const thumbs = await firstMediaThumbs(shown.map((i) => i.targetId))
  for (const item of shown) item.thumbUrl = thumbs.get(item.targetId) ?? null
  return board
}

export async function countPending(): Promise<number> {
  const supabase = await createClient()
  const { count } = await supabase.from('post_targets').select('id, posts!inner(deleted_at)', { count: 'exact', head: true }).in('status', PENDING).is('posts.deleted_at', null)
  return count ?? 0
}
