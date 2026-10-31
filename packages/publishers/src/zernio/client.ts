export const ZERNIO_API = 'https://zernio.com/api/v1'

export class ZernioError extends Error {
  override name = 'ZernioError'
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
    /** body.code, p. ej. idempotency_conflict: la primera solicitud con esa llave sigue en curso. */
    readonly code: string | null = null,
    readonly retryAfterSec: number | null = null,
  ) {
    super(message)
  }
}

export interface ZernioAccount {
  _id: string
  platform: string
  username: string
  displayName?: string
  isActive?: boolean
  profilePicture?: string
}

export interface ZernioPlatformEntry {
  platform: string
  status: string
  platformPostId?: string | null
  platformPostUrl?: string | null
  error?: string | null
  errorMessage?: string | null
  errorCategory?: string | null
}

export interface ZernioPost {
  _id: string
  status: string
  platforms: ZernioPlatformEntry[]
}

export interface ZernioAnalyticsPost {
  publishedAt?: string | null
  content?: string | null
  thumbnailUrl?: string | null
  mediaType?: string | null
  platforms?: {
    accountId?: string
    platformPostId?: string | null
    platformPostUrl?: string | null
    analytics?: Record<string, unknown> | null
  }[]
}

export interface ZernioAnalytics {
  posts: ZernioAnalyticsPost[]
  pagination?: { pages?: number }
}

export interface ZernioCommentedPost {
  id: string
  accountId?: string
  content?: string | null
  picture?: string | null
  permalink?: string | null
  createdTime: string
  commentCount?: unknown
}

export interface ZernioInboxComment {
  id: string
  message?: string | null
  createdTime: string
  from?: { name?: string; username?: string; isOwner?: boolean } | null
  replies?: ZernioInboxComment[]
}

const TIMEOUT_MS = 30_000
const CREATE_TIMEOUT_MS = 300_000 // publishNow responde cuando la red terminó de recibir el video

function retryAfter(value: string | null): number | null {
  const sec = value === null || value.trim() === '' ? NaN : Number(value)
  return Number.isFinite(sec) && sec >= 0 ? sec : null
}

function normalizePost(data: unknown): ZernioPost {
  const raw = (data as { post?: ZernioPost } | null)?.post ?? (data as ZernioPost)
  return { ...raw, platforms: raw?.platforms ?? [] }
}

export function createZernioClient(apiKey: string, opts: { baseUrl?: string; timeoutMs?: number } = {}) {
  const base = opts.baseUrl ?? ZERNIO_API
  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
    timeoutMs = opts.timeoutMs ?? TIMEOUT_MS,
  ): Promise<{ status: number; data: T }> {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${apiKey}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    const data = (await res.json().catch(() => null)) as T & { error?: string; message?: string; code?: unknown }
    if (!res.ok) {
      throw new ZernioError(
        data?.error ?? data?.message ?? `Zernio respondió ${res.status}`,
        res.status,
        data,
        typeof data?.code === 'string' ? data.code : null,
        retryAfter(res.headers.get('retry-after')),
      )
    }
    return { status: res.status, data }
  }
  return {
    async listAccounts(platform: string): Promise<ZernioAccount[]> {
      const { data } = await request<{ accounts?: ZernioAccount[] }>('GET', `/accounts?platform=${encodeURIComponent(platform)}`)
      return data.accounts ?? []
    },
    async createPost(body: unknown, idempotencyKey: string): Promise<{ status: number; post: ZernioPost }> {
      const { status, data } = await request<unknown>('POST', '/posts', body, { 'Idempotency-Key': idempotencyKey }, opts.timeoutMs ?? CREATE_TIMEOUT_MS)
      return { status, post: normalizePost(data) }
    },
    async getPost(id: string): Promise<ZernioPost> {
      const { data } = await request<unknown>('GET', `/posts/${encodeURIComponent(id)}`)
      return normalizePost(data)
    },
    async getAnalytics(query: { platform: string; accountId?: string; fromDate: string; page: number; limit: number }): Promise<ZernioAnalytics> {
      // Las más nuevas primero: el tope de 100 debe quedarse con las recientes.
      const params = new URLSearchParams({ platform: query.platform, fromDate: query.fromDate, page: String(query.page), limit: String(query.limit), sortBy: 'date', order: 'desc' })
      if (query.accountId) params.set('accountId', query.accountId)
      const { data } = await request<Partial<ZernioAnalytics> | null>('GET', `/analytics?${params}`)
      return { posts: data?.posts ?? [], pagination: data?.pagination }
    },
    async getFollowerStats(accountId: string, fromDate: string): Promise<{ date?: string; followers?: unknown }[]> {
      const params = new URLSearchParams({ accountIds: accountId, fromDate })
      const { data } = await request<{ stats?: Record<string, { date?: string; followers?: unknown }[]> } | null>('GET', `/accounts/follower-stats?${params}`)
      return data?.stats?.[accountId] ?? []
    },
    async listCommentedPosts(query: { platform: string; accountId: string; since: string; limit: number }): Promise<ZernioCommentedPost[]> {
      const params = new URLSearchParams({ platform: query.platform, accountId: query.accountId, since: query.since, limit: String(query.limit) })
      const { data } = await request<{ data?: ZernioCommentedPost[] } | null>('GET', `/inbox/comments?${params}`)
      return data?.data ?? []
    },
    async listPostComments(postId: string, accountId: string, limit: number): Promise<ZernioInboxComment[]> {
      const params = new URLSearchParams({ accountId, limit: String(limit) })
      const { data } = await request<{ comments?: ZernioInboxComment[] } | null>('GET', `/inbox/comments/${encodeURIComponent(postId)}?${params}`)
      return data?.comments ?? []
    },
    /** La forma de la respuesta no está en la documentación revisada: se aceptan las variantes y si no hay id, null. */
    async replyToComment(postId: string, body: { accountId: string; commentId: string; message: string }, idempotencyKey: string): Promise<string | null> {
      const { data } = await request<{ data?: { commentId?: string; id?: string }; commentId?: string; id?: string } | null>('POST', `/inbox/comments/${encodeURIComponent(postId)}`, body, { 'Idempotency-Key': idempotencyKey })
      return data?.data?.commentId ?? data?.data?.id ?? data?.commentId ?? data?.id ?? null
    },
  }
}

export type ZernioClient = ReturnType<typeof createZernioClient>
