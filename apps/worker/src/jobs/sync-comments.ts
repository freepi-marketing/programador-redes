import { readSecret, type Db } from '@programador/db'
import {
  createZernioClient,
  facebookComments,
  GraphError,
  instagramComments,
  isMetaRateLimit,
  isMetaTokenError,
  sanitize,
  tiktokComments,
  ZernioError,
  type CommentPost,
  type CommentsReader,
  type GraphClient,
  type RemoteComment,
} from '@programador/publishers'
import { isInstagramLogin } from '../publish/route-instagram'

const STALE_MS = 15 * 60_000
const QUOTA_PAUSE_MS = 60 * 60_000
const ACCOUNTS_PER_RUN = 10
const LOOKBACK_MS = 90 * 86_400_000
const ALREADY_READ_MS = 48 * 3_600_000
const POSTS_PER_RUN = 30
const FIRST_READS_PER_RUN = 10
const MAX_FAILURES_IN_A_ROW = 3
const PAUSE_MS = 200
const ID_CHUNK = 200
const AD_KEEP_READING_MS = 7 * 86_400_000
const AD_UNREADABLE_MS = 24 * 3_600_000
const MAX_ERROR_LENGTH = 1000
const NETWORKS = ['instagram', 'facebook', 'tiktok'] as const
const TOKEN_REJECTED = 'Meta rechazó el token; reconecta la cuenta'
const META_WAIT = 'Meta pidió esperar por exceso de llamadas; se sigue en la próxima lectura.'
const META_OVER_QUOTA = 'Meta va alto de cuota en esta cuenta; se sigue en la próxima lectura.'
const ZERNIO_WAIT = 'Zernio pidió esperar; se sigue en la próxima lectura.'
const ZERNIO_NO_INBOX = 'Zernio no permite leer comentarios de esta cuenta: requiere el add-on Inbox y conectarla con TikTok for Business.'

export interface CommentsAccount {
  id: string
  brand_id: string
  network: string
  external_id: string
  display_name: string
  meta: unknown
  access_token_secret_id: string | null
  comments_synced_at: string | null
  created_at: string
  quota_high_until: string | null
}

export type CommentReaders = (account: Pick<CommentsAccount, 'network' | 'external_id' | 'display_name' | 'meta'> & { id?: string }, token: string) => CommentsReader

export function createCommentReaders(graph: GraphClient, instagramGraph: GraphClient): CommentReaders {
  return (account, token) => {
    const username = account.display_name.replace(/^@/, '') || null
    if (account.network === 'instagram') {
      const client = isInstagramLogin((account.meta ?? {}) as Record<string, unknown>) ? instagramGraph : graph
      // `ids` no está confirmado en graph.instagram.com: con ese login van de una en una.
      return instagramComments(client, { externalId: account.external_id, username, batch: client !== instagramGraph }, token)
    }
    if (account.network === 'facebook') return facebookComments(graph, { externalId: account.external_id }, token)
    // En TikTok el token guardado es la llave de Zernio y external_id es la cuenta en Zernio.
    if (account.network === 'tiktok') return tiktokComments(createZernioClient(token), { externalId: account.external_id, username })
    throw new Error(`Red sin lector de comentarios: ${account.network}`)
  }
}

interface Deps {
  db: Db
  readers: CommentReaders
  sleep?: (ms: number) => Promise<void>
}

const errorMessage = (err: unknown): string => {
  if (err instanceof Error) return err.message
  const message = (err as { message?: unknown } | null)?.message
  return typeof message === 'string' ? message : 'Error desconocido'
}

const httpUrl = (value: string | null): string | null => (value && /^https?:\/\//i.test(value) ? value : null)

const isZernioNoInbox = (err: unknown) => err instanceof ZernioError && (err.status === 403 || err.code === 'PLATFORM_LIMITATION')
const isZernioWait = (err: unknown) => err instanceof ZernioError && err.status === 429
const isMetaPermission = (err: unknown) => err instanceof GraphError && err.code !== undefined && (err.code === 10 || (err.code >= 200 && err.code < 300))
// Insistir con estos solo gasta cuota: se detiene la cuenta hasta la siguiente lectura.
const stopsAccount = (err: unknown) => isMetaTokenError(err) || isMetaRateLimit(err) || isMetaPermission(err) || isZernioNoInbox(err) || isZernioWait(err)

function accountError(err: unknown): string {
  if (isMetaTokenError(err)) return TOKEN_REJECTED
  if (isMetaRateLimit(err)) return META_WAIT
  if (isZernioNoInbox(err)) return ZERNIO_NO_INBOX
  if (isZernioWait(err)) return ZERNIO_WAIT
  return errorMessage(err)
}

async function saveComments(db: Db, account: CommentsAccount, postId: string, comments: RemoteComment[], firstRead: boolean, isAd: boolean, now: Date): Promise<void> {
  const unique = [...new Map(comments.filter((c) => !Number.isNaN(Date.parse(c.commentedAt))).map((c) => [c.externalId, c])).values()]
  const known = new Map<string, unknown>()
  for (let i = 0; i < unique.length; i += ID_CHUNK) {
    const { data, error } = await db
      .from('post_comments')
      .select('external_comment_id, text')
      .eq('social_account_id', account.id)
      .in('external_comment_id', unique.slice(i, i + ID_CHUNK).map((c) => c.externalId))
    if (error) throw error
    for (const row of data ?? []) known.set(row.external_comment_id, row.text)
  }

  const stamp = now.toISOString()
  const firstFill = account.comments_synced_at === null
  // Si la marca ya respondió directo en la red, el comentario padre entra como respondido (ni sin leer ni dispara regla).
  const ownRepliedParents = new Set(unique.filter((c) => c.isOwn && c.parentExternalId).map((c) => c.parentExternalId!))
  const rows = unique.filter((c) => !known.has(c.externalId)).map((c) => {
    // Un orgánico viejo que se promociona trae comentarios antiguos no vistos: tampoco son nuevos.
    const old = (firstRead || isAd) && now.getTime() - Date.parse(c.commentedAt) > ALREADY_READ_MS
    const answeredByBrand = !c.isOwn && ownRepliedParents.has(c.externalId)
    return {
      social_account_id: account.id,
      brand_id: account.brand_id,
      external_comment_id: c.externalId,
      external_post_id: postId,
      parent_external_id: c.parentExternalId,
      author_name: c.authorName,
      text: c.text,
      commented_at: c.commentedAt,
      is_own: c.isOwn,
      // Sin esto la bandeja empezaría con cientos sin leer y el notificador con cientos de avisos.
      status: c.isOwn || old ? 'read' : answeredByBrand ? 'answered' : 'new',
      replied_at: answeredByBrand ? stamp : null,
      notified_at: c.isOwn || old || answeredByBrand || (firstRead && firstFill) ? stamp : null,
      synced_at: stamp,
    }
  })
  if (rows.length) {
    // ignoreDuplicates: si la respuesta se guardó mientras se leía, no se pisa su estado.
    const { error } = await db.from('post_comments').upsert(rows, { onConflict: 'social_account_id,external_comment_id', ignoreDuplicates: true })
    if (error) throw error
  }
  // Comentarios ya guardados como 'new' que recibieron una respuesta propia directo en la red pasan a 'answered'.
  const existingReplied = [...ownRepliedParents].filter((id) => known.has(id))
  for (let i = 0; i < existingReplied.length; i += ID_CHUNK) {
    const { error } = await db
      .from('post_comments')
      .update({ status: 'answered', replied_at: stamp, notified_at: stamp })
      .eq('social_account_id', account.id)
      .eq('is_own', false)
      .eq('status', 'new')
      .in('external_comment_id', existingReplied.slice(i, i + ID_CHUNK))
    if (error) throw error
  }
  for (const comment of unique) {
    if (!known.has(comment.externalId) || known.get(comment.externalId) === comment.text) continue
    const { error } = await db.from('post_comments').update({ text: comment.text, synced_at: stamp }).eq('social_account_id', account.id).eq('external_comment_id', comment.externalId)
    if (error) throw error
  }
}

interface PendingRead {
  post: CommentPost
  firstRead: boolean
  isAd: boolean
}

/** Guarda los datos de cada publicación y devuelve cuáles hay que leer. */
async function savePosts(db: Db, account: CommentsAccount, posts: CommentPost[], now: Date) {
  const unique = [...new Map(posts.map((p) => [p.externalId, p])).values()]
  if (!unique.length) return []
  const { data, error } = await db
    .from('comment_posts')
    .select('external_post_id, seen_count, comments_read_at, is_ad')
    .eq('social_account_id', account.id)
    .in('external_post_id', unique.map((p) => p.externalId))
  if (error) throw error
  const seen = new Map((data ?? []).map((row) => [row.external_post_id, row]))

  const changed: PendingRead[] = []
  const firstReads: PendingRead[] = []
  const rows = unique.map((post) => {
    const known = seen.get(post.externalId)
    const before = known?.seen_count ?? null
    const count = post.commentCount
    const read = Boolean(known?.comments_read_at)
    // Sin comentarios no hay nada que leer: queda leída sin gastar una llamada.
    const nothingToRead = !read && count === 0
    if (count !== null && !nothingToRead) {
      const isAd = known?.is_ad === true
      if (!read) firstReads.push({ post, firstRead: true, isAd })
      else if (count !== before) changed.push({ post, firstRead: false, isAd })
    }
    return {
      social_account_id: account.id,
      brand_id: account.brand_id,
      external_post_id: post.externalId,
      published_at: post.publishedAt,
      caption: post.caption,
      permalink: httpUrl(post.permalink),
      thumbnail_url: post.thumbnailUrl,
      // El conteo solo avanza tras leer: lo aplazado o fallido sigue pendiente.
      seen_count: nothingToRead ? count : before,
      comments_read_at: nothingToRead ? now.toISOString() : known?.comments_read_at ?? null,
    }
  })
  const { error: saveError } = await db.from('comment_posts').upsert(rows, { onConflict: 'social_account_id,external_post_id' })
  if (saveError) throw saveError
  const newestFirst = (a: PendingRead, b: PendingRead) => Date.parse(b.post.publishedAt) - Date.parse(a.post.publishedAt)
  // Ponerse al día va de a poco y no le quita lugar a un cambio en lo ya leído.
  return [...changed, ...firstReads.sort(newestFirst).slice(0, FIRST_READS_PER_RUN)].sort(newestFirst).slice(0, POSTS_PER_RUN)
}

/** Lo de anuncios no sale en la lista normal (oscuros o viejos): su conteo se pide directo. */
async function adPosts(db: Db, account: CommentsAccount, reader: CommentsReader, listed: CommentPost[], now: Date, notes: string[]): Promise<CommentPost[]> {
  if (!reader.directLookups) return []
  const { data, error } = await db
    .from('comment_posts')
    .select('external_post_id, ad_seen_at, ad_checked_at, ad_unreadable_until')
    .eq('social_account_id', account.id)
    .eq('is_ad', true)
  if (error) throw error
  const inList = new Set(listed.map((p) => p.externalId))
  const stamp = (value: string | null | undefined) => (value ? Date.parse(value) : 0)
  const ids = (data ?? [])
    .filter((p) => !inList.has(p.external_post_id))
    .filter((p) => now.getTime() - stamp(p.ad_seen_at) < AD_KEEP_READING_MS && stamp(p.ad_unreadable_until) <= now.getTime())
    .sort((a, b) => stamp(a.ad_checked_at) - stamp(b.ad_checked_at))
    .slice(0, reader.directLookups)
    .map((p) => p.external_post_id)
  if (!ids.length) return []
  const { posts, failed, stopped } = await reader.fetchPosts(ids)
  if (stopped) notes.push('Anuncios: Meta negó el permiso sobre el lote; se sigue en la próxima lectura.')
  const { error: checkedError } = await db.from('comment_posts').update({ ad_checked_at: now.toISOString() }).eq('social_account_id', account.id).in('external_post_id', ids)
  if (checkedError) throw checkedError
  if (failed.length) {
    const { error: failedError } = await db.from('comment_posts').update({ ad_unreadable_until: new Date(now.getTime() + AD_UNREADABLE_MS).toISOString() }).eq('social_account_id', account.id).in('external_post_id', failed)
    if (failedError) throw failedError
  }
  return posts
}

async function syncAccount({ db, sleep }: Required<Pick<Deps, 'db' | 'sleep'>>, account: CommentsAccount, reader: CommentsReader, now: Date): Promise<string | null> {
  const posts = await reader.listPosts(new Date(now.getTime() - LOOKBACK_MS))
  const notes: string[] = []
  let ads: CommentPost[] = []
  try {
    ads = await adPosts(db, account, reader, posts, now, notes)
  } catch (err) {
    if (isMetaTokenError(err) || isMetaRateLimit(err)) throw err
    // Lo orgánico sigue aunque falle lo de anuncios.
    notes.push(`Anuncios: ${errorMessage(err)}`)
  }
  const pending = await savePosts(db, account, [...posts, ...ads], now)
  const direct = new Set(ads.map((p) => p.externalId))
  let failures = 0
  for (const [index, { post, firstRead, isAd }] of pending.entries()) {
    if (reader.overQuota()) {
      notes.push(META_OVER_QUOTA)
      break
    }
    if (index > 0) await sleep(PAUSE_MS)
    let comments: RemoteComment[]
    try {
      comments = await reader.listComments(post.externalId)
      failures = 0
    } catch (err) {
      // Una publicación de anuncio que no se deja leer no detiene lo orgánico: descansa y se sigue.
      if (direct.has(post.externalId) && !isMetaTokenError(err) && !isMetaRateLimit(err)) {
        const { error } = await db.from('comment_posts').update({ ad_unreadable_until: new Date(now.getTime() + AD_UNREADABLE_MS).toISOString() }).eq('social_account_id', account.id).eq('external_post_id', post.externalId)
        if (error) throw error
        notes.push(`Anuncio ${post.externalId}: ${errorMessage(err)}`)
        continue
      }
      if (stopsAccount(err)) throw err
      // Sin anotar el conteo: se reintenta en la siguiente lectura.
      notes.push(`Publicación ${post.externalId}: ${errorMessage(err)}`)
      if (++failures >= MAX_FAILURES_IN_A_ROW) break
      continue
    }
    await saveComments(db, account, post.externalId, comments, firstRead, isAd, now)
    const { error } = await db.from('comment_posts').update({ seen_count: post.commentCount, comments_read_at: now.toISOString() }).eq('social_account_id', account.id).eq('external_post_id', post.externalId)
    if (error) throw error
  }
  if (reader.overQuota() && !notes.includes(META_OVER_QUOTA)) notes.push(META_OVER_QUOTA)
  return notes.length ? notes.join('; ') : null
}

/** Lee comentarios sin tocar lo programado. Solo un token de Meta rechazado pide reconectar. */
export async function syncComments({ db, readers, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: Deps, now = new Date()): Promise<void> {
  const { data, error } = await db
    .from('social_accounts')
    .select('id, brand_id, network, external_id, display_name, meta, access_token_secret_id, comments_synced_at, created_at, quota_high_until')
    .eq('status', 'active')
    .in('network', [...NETWORKS])
  if (error) throw error

  // Una cuenta en dos marcas se lee una vez, por la fila más vieja: una fila nueva no cambia cuál es y no duplica lo leído.
  const groups = new Map<string, CommentsAccount[]>()
  for (const account of (data ?? []) as CommentsAccount[]) {
    const key = `${account.network}:${account.external_id}`
    groups.set(key, [...(groups.get(key) ?? []), account])
  }
  const staleBefore = now.getTime() - STALE_MS
  const due = [...groups.values()]
    .map((group) => ({ canonical: [...group].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))[0]!, ids: group.map((a) => a.id) }))
    .filter(({ canonical }) => !canonical.comments_synced_at || Date.parse(canonical.comments_synced_at) < staleBefore)
    .filter(({ canonical }) => !canonical.quota_high_until || Date.parse(canonical.quota_high_until) <= now.getTime())
    .sort((a, b) => (a.canonical.comments_synced_at ? Date.parse(a.canonical.comments_synced_at) : 0) - (b.canonical.comments_synced_at ? Date.parse(b.canonical.comments_synced_at) : 0))
    .slice(0, ACCOUNTS_PER_RUN)

  for (const { canonical: account, ids } of due) {
    let commentsError: string | null = null
    let reconnect = false
    let token: string | null = null
    let quotaHigh = false
    try {
      token = account.access_token_secret_id ? await readSecret(db, account.access_token_secret_id) : null
      if (!token) throw new Error('No hay token guardado para la cuenta.')
      const reader = readers(account, token)
      try {
        commentsError = await syncAccount({ db, sleep }, account, reader, now)
      } finally {
        quotaHigh = reader.overQuota()
      }
    } catch (err) {
      reconnect = isMetaTokenError(err)
      quotaHigh ||= isMetaRateLimit(err)
      commentsError = accountError(err)
      console.error(`[sync-comments] ${account.id}:`, sanitize(commentsError, token))
    }
    const { error: updateError } = await db
      .from('social_accounts')
      .update({
        comments_synced_at: now.toISOString(),
        comments_error: commentsError === null ? null : sanitize(commentsError, token).slice(0, MAX_ERROR_LENGTH),
        ...(quotaHigh ? { quota_high_until: new Date(now.getTime() + QUOTA_PAUSE_MS).toISOString() } : {}),
      })
      .in('id', ids)
    if (updateError) console.error(`[sync-comments] ${account.id}:`, updateError.message)
    if (reconnect && account.access_token_secret_id) {
      // Con el token que falló: si la reconectaron mientras se leía, no se pausa.
      const { error: statusError } = await db
        .from('social_accounts')
        .update({ status: 'needs_reconnect' })
        .eq('id', account.id)
        .eq('access_token_secret_id', account.access_token_secret_id)
      if (statusError) console.error(`[sync-comments] ${account.id}:`, statusError.message)
    }
  }
}
