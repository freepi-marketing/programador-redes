import { businessUsage, num, unix } from '../stats/graph-reader'
import type { CallOptions, GraphClient, GraphParams } from '../meta/graph'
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
}

const POSTS_PER_LIST = 50
const MAX_POSTS = 100
// Meta puede dar páginas cortas: tope de llamadas para que una visita siga siendo barata.
const MAX_POST_PAGES = 4
const COMMENTS_PER_PAGE = 50
// Se pide lo más nuevo primero: un hilo enorme no gasta cuota de más.
const MAX_COMMENT_PAGES = 3
const USAGE_LIMIT = 75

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
  return { pages, overQuota: () => over }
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
export function instagramComments(graph: GraphClient, account: { externalId: string; username: string | null }, token: string): CommentsReader {
  const access = graphAccess(graph, token)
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
      return media.map((m) => ({
        externalId: m.id,
        publishedAt: m.timestamp,
        caption: m.caption ?? '',
        permalink: m.permalink ?? null,
        thumbnailUrl: m.thumbnail_url ?? m.media_url ?? null,
        commentCount: num(m.comments_count),
      }))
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
  return {
    overQuota: access.overQuota,
    async listPosts(since) {
      const posts = await access.pages<FbPost>(`${account.externalId}/published_posts`, { fields: FB_POST_FIELDS, limit: POSTS_PER_LIST, since: unix(since) }, MAX_POST_PAGES, MAX_POSTS)
      return posts.map((p) => ({
        externalId: p.id,
        publishedAt: p.created_time,
        caption: p.message ?? '',
        permalink: p.permalink_url ?? null,
        thumbnailUrl: p.full_picture ?? null,
        commentCount: num(p.comments?.summary?.total_count),
      }))
    },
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

export async function sendTikTokReply(zernio: ZernioClient, reply: { accountId: string; postId: string; commentId: string; text: string; idempotencyKey: string }): Promise<SentReply> {
  return { externalId: await zernio.replyToComment(reply.postId, { accountId: reply.accountId, commentId: reply.commentId, message: reply.text }, reply.idempotencyKey) }
}
