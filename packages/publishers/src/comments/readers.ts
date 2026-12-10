import { businessUsage, num, unix } from '../stats/graph-reader'
import { isMetaPermission } from '../meta/errors'
import { GraphError, type CallOptions, type GraphClient, type GraphParams } from '../meta/graph'
import type { ZernioClient, ZernioInboxComment } from '../zernio/client'

export interface CommentPost {
  externalId: string
  publishedAt: string
  caption: string
  permalink: string | null
  thumbnailUrl: string | null
  /** null = la red no lo dio: no se puede saber si cambió. */
  commentCount: number | null
}

export interface RemoteComment {
  externalId: string
  parentExternalId: string | null
  /** null = la red no dijo quién fue. */
  authorName: string | null
  text: string
  commentedAt: string
  isOwn: boolean
}

export interface CommentsReader {
  listPosts(since: Date): Promise<CommentPost[]>
  listComments(postId: string): Promise<RemoteComment[]>
  /** Meta avisó que la cuenta va sobre el uso permitido: mejor no pedir más en esta corrida. */
  overQuota(): boolean
  /** Publicaciones que no salen en la lista (las de anuncios): por id, con conteo. `failed` son las que Meta no deja leer. */
  fetchPosts(ids: string[]): Promise<{ posts: CommentPost[]; failed: string[]; stopped?: boolean }>
  /** Cuántas publicaciones conviene pedir así por corrida. */
  directLookups: number
  /** Dueño de una publicación de Instagram; null si Meta no lo dice. */
  ownerOf(postId: string): Promise<string | null>
}

const POSTS_PER_LIST = 50
const MAX_POSTS = 100
// Meta puede dar páginas cortas: tope de llamadas para que una visita siga siendo barata.
const MAX_POST_PAGES = 4
const COMMENTS_PER_PAGE = 50
// Se pide lo más nuevo primero: un hilo enorme no gasta cuota de más.
const MAX_COMMENT_PAGES = 3
const USAGE_LIMIT = 75
const IDS_PER_CALL = 50
const SINGLE_LOOKUPS = 10
const isBadParam = (err: unknown) => err instanceof GraphError && err.code === 100
// Parámetro inválido o sin permiso sobre un id: no es razón para detener la cuenta.
const rejectsId = (err: unknown) => isBadParam(err) || isMetaPermission(err)

interface Page<T> {
  data?: T[]
  paging?: { next?: string }
}

function graphAccess(graph: GraphClient, token: string) {
  let over = false
  const call: CallOptions = {
    onResponse: (res) => { if (businessUsage(res.headers.get('x-business-use-case-usage')) > USAGE_LIMIT) over = true },
  }
  const get = <T>(path: string, params: GraphParams) => graph.get<T>(path, { ...params, access_token: token }, call)
  /** De `paging.next` solo sirven los parámetros, nunca su host ni su token. */
  async function pages<T>(path: string, params: GraphParams, maxPages = MAX_COMMENT_PAGES, maxItems = Infinity): Promise<T[]> {
    const items: T[] = []
    let current = params
    for (let page = 0; page < maxPages && items.length < maxItems; page++) {
      const { data, paging } = await get<Page<T>>(path, current)
      items.push(...(data ?? []))
      if (over || !paging?.next || !data?.length) break
      const next = new URL(paging.next)
      next.searchParams.delete('access_token')
      next.searchParams.delete('appsecret_proof')
      current = Object.fromEntries(next.searchParams)
    }
    return items.slice(0, maxItems)
  }
  /**
   * `ids` ahorra llamadas, pero un id malo tumba el lote: con 100 se parte a la mitad hasta aislarlo.
   * Con 10/200 partir multiplica llamadas sin permiso: se detiene y se prueba un solo id, para que uno malo no bloquee siempre.
   */
  async function lookup<T>(ids: string[], fields: string, batch: boolean): Promise<{ found: T[]; failed: string[]; stopped: boolean }> {
    const found: T[] = []
    const failed: string[] = []
    let stopped = false
    async function read(chunk: string[]): Promise<void> {
      if (over || stopped || !chunk.length) return
      try {
        if (chunk.length === 1) {
          found.push(await get<T>(chunk[0]!, { fields }))
          return
        }
        const map = await get<Record<string, T>>('', { ids: chunk.join(','), fields })
        for (const id of chunk) {
          if (map[id]) found.push(map[id]!)
          else failed.push(id)
        }
      } catch (err) {
        if (!rejectsId(err)) throw err
        if (chunk.length === 1) {
          failed.push(chunk[0]!)
        } else if (isBadParam(err)) {
          const half = Math.ceil(chunk.length / 2)
          await read(chunk.slice(0, half))
          await read(chunk.slice(half))
        } else {
          await read(chunk.slice(0, 1))
          stopped = true
        }
      }
    }
    const size = batch ? IDS_PER_CALL : 1
    for (let i = 0; i < ids.length; i += size) await read(ids.slice(i, i + size))
    return { found, failed, stopped }
  }
  return { pages, lookup, get, overQuota: () => over }
}

interface IgMedia {
  id: string
  caption?: string
  permalink?: string
  thumbnail_url?: string
  media_url?: string
  timestamp: string
  comments_count?: unknown
}

interface IgComment {
  id: string
  text?: string
  username?: string
  timestamp: string
  replies?: { data?: IgComment[] }
}

const IG_POST_FIELDS = 'id,caption,permalink,thumbnail_url,media_url,timestamp,comments_count'
const IG_COMMENT_FIELDS = 'id,text,username,timestamp'

/** Sirve con los dos hosts de Graph: quien llama pasa el cliente según cómo se conectó la cuenta. */
export function instagramComments(graph: GraphClient, account: { externalId: string; username: string | null; batch?: boolean }, token: string): CommentsReader {
  const access = graphAccess(graph, token)
  const batch = account.batch ?? true
  const toPost = (m: IgMedia): CommentPost => ({
    externalId: m.id,
    publishedAt: m.timestamp,
    caption: m.caption ?? '',
    permalink: m.permalink ?? null,
    thumbnailUrl: m.thumbnail_url ?? m.media_url ?? null,
    commentCount: num(m.comments_count),
  })
  const own = account.username?.toLowerCase() ?? null
  const toComment = (c: IgComment, parent: string | null): RemoteComment => ({
    externalId: c.id,
    parentExternalId: parent,
    authorName: c.username ?? null,
    text: c.text ?? '',
    commentedAt: c.timestamp,
    isOwn: own !== null && c.username?.toLowerCase() === own,
  })
  return {
    overQuota: access.overQuota,
    async listPosts(since) {
      const media = await access.pages<IgMedia>(`${account.externalId}/media`, { fields: IG_POST_FIELDS, limit: POSTS_PER_LIST, since: unix(since) }, MAX_POST_PAGES, MAX_POSTS)
      return media.map(toPost)
    },
    directLookups: batch ? IDS_PER_CALL : SINGLE_LOOKUPS,
    async fetchPosts(ids) {
      const { found, failed, stopped } = await access.lookup<IgMedia>(ids, IG_POST_FIELDS, batch)
      return { posts: found.map(toPost), failed, stopped }
    },
    async ownerOf(postId) {
      const { owner } = await access.get<{ owner?: { id?: string } }>(postId, { fields: 'owner' })
      return owner?.id ?? null
    },
    async listComments(postId) {
      const comments = await access.pages<IgComment>(`${postId}/comments`, {
        fields: `${IG_COMMENT_FIELDS},replies.limit(${COMMENTS_PER_PAGE}){${IG_COMMENT_FIELDS}}`,
        limit: COMMENTS_PER_PAGE,
      })
      return comments.flatMap((c) => [toComment(c, null), ...(c.replies?.data ?? []).map((r) => toComment(r, c.id))])
    },
  }
}

interface FbPost {
  id: string
  message?: string
  permalink_url?: string
  full_picture?: string
  created_time: string
  comments?: { summary?: { total_count?: unknown } }
}

interface FbComment {
  id: string
  message?: string
  created_time: string
  from?: { id?: string; name?: string }
  parent?: { id?: string }
}

// Con `toplevel` (el predeterminado) el total no cuenta respuestas y una respuesta nueva pasaría sin verse.
const FB_POST_FIELDS = 'id,message,permalink_url,full_picture,created_time,comments.filter(stream).summary(true).limit(0)'

export function facebookComments(graph: GraphClient, account: { externalId: string }, token: string): CommentsReader {
  const access = graphAccess(graph, token)
  const toPost = (p: FbPost): CommentPost => ({
    externalId: p.id,
    publishedAt: p.created_time,
    caption: p.message ?? '',
    permalink: p.permalink_url ?? null,
    thumbnailUrl: p.full_picture ?? null,
    commentCount: num(p.comments?.summary?.total_count),
  })
  return {
    overQuota: access.overQuota,
    async listPosts(since) {
      const posts = await access.pages<FbPost>(`${account.externalId}/published_posts`, { fields: FB_POST_FIELDS, limit: POSTS_PER_LIST, since: unix(since) }, MAX_POST_PAGES, MAX_POSTS)
      return posts.map(toPost)
    },
    directLookups: IDS_PER_CALL,
    async fetchPosts(ids) {
      const { found, failed, stopped } = await access.lookup<FbPost>(ids, FB_POST_FIELDS, true)
      return { posts: found.map(toPost), failed, stopped }
    },
    ownerOf: async () => null,
    async listComments(postId) {
      const comments = await access.pages<FbComment>(`${postId}/comments`, {
        fields: 'id,message,created_time,from{id,name},parent{id}',
        filter: 'stream',
        order: 'reverse_chronological',
        limit: COMMENTS_PER_PAGE,
      })
      return comments.map((c) => ({
        externalId: c.id,
        parentExternalId: c.parent?.id ?? null,
        authorName: c.from?.name ?? null,
        text: c.message ?? '',
        commentedAt: c.created_time,
        isOwn: c.from?.id === account.externalId,
      }))
    },
  }
}

/** Zernio guarda 10 minutos en caché y tiene su propio tope: aquí no hay aviso de cuota. */
export function tiktokComments(zernio: ZernioClient, account: { externalId: string; username: string | null }): CommentsReader {
  const own = account.username?.toLowerCase() ?? null
  const author = (c: ZernioInboxComment) => c.from?.name ?? c.from?.username ?? null
  const toComment = (c: ZernioInboxComment, parent: string | null): RemoteComment => ({
    externalId: c.id,
    parentExternalId: parent,
    authorName: author(c),
    text: c.message ?? '',
    commentedAt: c.createdTime,
    isOwn: c.from?.isOwner === true || (own !== null && c.from?.username?.toLowerCase() === own),
  })
  return {
    overQuota: () => false,
    directLookups: 0,
    fetchPosts: async () => ({ posts: [], failed: [] }),
    ownerOf: async () => null,
    async listPosts(since) {
      const posts = await zernio.listCommentedPosts({ platform: 'tiktok', accountId: account.externalId, since: since.toISOString(), limit: POSTS_PER_LIST })
      return posts.filter((p) => p.accountId === account.externalId).map((p) => ({
        externalId: p.id,
        publishedAt: p.createdTime,
        caption: p.content ?? '',
        permalink: p.permalink ?? null,
        thumbnailUrl: p.picture ?? null,
        commentCount: num(p.commentCount),
      }))
    },
    async listComments(postId) {
      const comments = await zernio.listPostComments(postId, account.externalId, COMMENTS_PER_PAGE)
      return comments.flatMap((c) => [toComment(c, null), ...(c.replies ?? []).map((r) => toComment(r, c.id))])
    },
  }
}

export interface SentReply {
  /** null = salió, pero la red no devolvió su id. */
  externalId: string | null
}

export async function sendGraphReply(graph: GraphClient, network: 'instagram' | 'facebook', commentId: string, text: string, token: string): Promise<SentReply> {
  const edge = network === 'instagram' ? 'replies' : 'comments'
  const { id } = await graph.post<{ id?: string }>(`${commentId}/${edge}`, { message: text, access_token: token })
  return { externalId: id ?? null }
}

const isCommentGone = (err: unknown) => err instanceof GraphError && (err.status === 404 || (err.code === 100 && err.subcode === 33))

/** Elimina un comentario en Instagram o Facebook. Si ya no existe en Meta, cuenta como eliminado. */
export async function deleteGraphComment(graph: GraphClient, commentId: string, token: string): Promise<void> {
  try {
    await graph.delete<{ success?: boolean }>(commentId, { access_token: token })
  } catch (err) {
    if (isCommentGone(err)) return
    throw err
  }
}

/** Oculta o vuelve visible un comentario de terceros en Instagram (`hide`) o Facebook (`is_hidden`). */
export async function hideGraphComment(graph: GraphClient, network: 'instagram' | 'facebook', commentId: string, hide: boolean, token: string): Promise<void> {
  const param = network === 'instagram' ? { hide } : { is_hidden: hide }
  await graph.post<{ success?: boolean }>(commentId, { ...param, access_token: token })
}

export async function sendTikTokReply(zernio: ZernioClient, reply: { accountId: string; postId: string; commentId: string; text: string; idempotencyKey: string }): Promise<SentReply> {
  return { externalId: await zernio.replyToComment(reply.postId, { accountId: reply.accountId, commentId: reply.commentId, message: reply.text }, reply.idempotencyKey) }
}
