export const ZERNIO_API = 'https://zernio.com/api/v1'

export class ZernioError extends Error {
  override name = 'ZernioError'
  constructor(message: string, readonly status: number, readonly body: unknown) {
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

const TIMEOUT_MS = 300_000 // publishNow responde cuando la red terminó de recibir el video

export function createZernioClient(apiKey: string, opts: { baseUrl?: string; timeoutMs?: number } = {}) {
  const base = opts.baseUrl ?? ZERNIO_API
  async function request<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; data: T }> {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${apiKey}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS),
    })
    const data = (await res.json().catch(() => null)) as T & { error?: string; message?: string }
    if (!res.ok) throw new ZernioError(data?.error ?? data?.message ?? `Zernio respondió ${res.status}`, res.status, data)
    return { status: res.status, data }
  }
  return {
    async listAccounts(platform: string): Promise<ZernioAccount[]> {
      const { data } = await request<{ accounts?: ZernioAccount[] }>('GET', `/accounts?platform=${encodeURIComponent(platform)}`)
      return data.accounts ?? []
    },
    async createPost(body: unknown, idempotencyKey: string): Promise<{ status: number; post: ZernioPost }> {
      const { status, data } = await request<{ post: ZernioPost }>('POST', '/posts', body, { 'Idempotency-Key': idempotencyKey })
      return { status, post: data.post }
    },
    async getPost(id: string): Promise<ZernioPost> {
      const { data } = await request<{ post?: ZernioPost } & Partial<ZernioPost>>('GET', `/posts/${encodeURIComponent(id)}`)
      return (data.post ?? data) as ZernioPost
    },
  }
}

export type ZernioClient = ReturnType<typeof createZernioClient>
