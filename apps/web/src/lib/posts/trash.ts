import type { Db } from '@programador/db'
import { dbErrorMessage } from './errors'
import { LOST_RESPONSE } from './status'

export type Simple = { ok: true } | { ok: false; error: string }
const result = (error: { message: string; code?: string } | null): Simple =>
  !error ? { ok: true } : { ok: false, error: error.code ? dbErrorMessage(error) : LOST_RESPONSE }

/** Una por una: si una falla, las demás sí se van. Devuelve cuáles no y por qué. */
export async function trashPosts(db: Db, postIds: string[], draftsOnly = false) {
  const trashed: string[] = []
  const failed: { postId: string; error: string }[] = []
  for (const postId of postIds) {
    const { error } = await db.rpc('trash_post', { p_post_id: postId, p_drafts_only: draftsOnly })
    const r = result(error)
    if (r.ok) trashed.push(postId)
    else failed.push({ postId, error: r.error })
  }
  return { trashed, failed }
}

export const restorePost = async (db: Db, postId: string) => result((await db.rpc('restore_post', { p_post_id: postId })).error)
export const purgePost = async (db: Db, postId: string) => result((await db.rpc('purge_post', { p_post_id: postId })).error)
export const markRemovedManual = async (db: Db, targetId: string) =>
  result((await db.rpc('mark_target_removed_manual', { p_target_id: targetId })).error)

export type RemovalResult = { ok: true; mode: 'api' | 'manual'; network: string; permalink: string | null } | { ok: false; error: string }

export async function requestRemoval(db: Db, targetId: string): Promise<RemovalResult> {
  const { data, error } = await db.rpc('request_target_removal', { p_target_id: targetId })
  if (error || !data) return result(error ?? { message: 'sin respuesta' }) as { ok: false; error: string }
  const r = data as { mode: 'api' | 'manual'; network: string; permalink: string | null }
  return { ok: true, mode: r.mode, network: r.network, permalink: r.permalink }
}

export interface TrashItem {
  postId: string
  brandId: string
  caption: string
  title: string | null
  deletedAt: string
  networks: { network: string; status: string }[]
}

/** Lo que está en la papelera, lo más reciente primero. */
export async function readTrash(db: Db, opts: { brandId?: string; limit?: number } = {}): Promise<TrashItem[]> {
  let query = db.from('posts')
    .select('id, brand_id, base_caption, title, deleted_at, post_targets(status, social_accounts(network))')
    .not('deleted_at', 'is', null)
    .order('deleted_at', { ascending: false })
    .limit(opts.limit ?? 100)
  if (opts.brandId) query = query.eq('brand_id', opts.brandId)
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return (data ?? []).map((p) => ({
    postId: p.id,
    brandId: p.brand_id,
    caption: p.base_caption,
    title: p.title,
    deletedAt: p.deleted_at!,
    networks: p.post_targets.map((t) => ({ network: t.social_accounts?.network ?? '?', status: t.status })),
  }))
}
