import { GraphError, type GraphClient } from '../meta/graph'

export const INSTAGRAM_SCOPES = [
  'instagram_business_basic',
  'instagram_business_content_publish',
  'instagram_business_manage_insights',
  'instagram_business_manage_comments',
  'instagram_business_manage_messages',
] as const
export const INSTAGRAM_GRAPH_HOST = 'graph.instagram.com'

export interface InstagramToken {
  accessToken: string
  expiresAt: Date | null
}

export interface InstagramProfile {
  /** Id de la cuenta profesional (texto: no cabe en un número de JS sin perder precisión). */
  userId: string
  username: string
  pictureUrl: string | null
  accountType: string
}

type Fetch = typeof fetch
const TIMEOUT_MS = 30_000

interface ErrorBody {
  error?: { message?: string; code?: number; error_subcode?: number }
  error_message?: string
  code?: number
}

async function send<T>(doFetch: Fetch, url: URL | string, init: RequestInit = {}): Promise<T> {
  const res = await doFetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  const body = ((await res.json().catch(() => ({}))) ?? {}) as T & ErrorBody
  if (!res.ok || body.error) {
    throw new GraphError(body.error?.message ?? body.error_message ?? `HTTP ${res.status}`, res.status, body.error?.code ?? body.code, body.error?.error_subcode, body)
  }
  return body
}

const withParams = (base: string, params: Record<string, string>) => {
  const url = new URL(base)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  return url
}

const toToken = (body: { access_token: string; expires_in?: number }, now: Date): InstagramToken => ({
  accessToken: body.access_token,
  expiresAt: body.expires_in ? new Date(now.getTime() + body.expires_in * 1000) : null,
})

export function buildInstagramAuthorizeUrl(opts: { appId: string; redirectUri: string; state: string }): string {
  const url = new URL('https://www.instagram.com/oauth/authorize')
  url.searchParams.set('client_id', opts.appId)
  url.searchParams.set('redirect_uri', opts.redirectUri)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', INSTAGRAM_SCOPES.join(','))
  url.searchParams.set('state', opts.state)
  return url.toString()
}

/** código → token corto (api.instagram.com; plano o en data[0]) → token largo de ~60 días. */
export async function exchangeInstagramCode(opts: {
  appId: string
  appSecret: string
  redirectUri: string
  code: string
  fetch?: Fetch
  now?: Date
}): Promise<InstagramToken> {
  const doFetch: Fetch = opts.fetch ?? ((input, init) => fetch(input, init))
  const raw = await send<{ access_token?: string; data?: { access_token: string }[] }>(doFetch, 'https://api.instagram.com/oauth/access_token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: opts.appId, client_secret: opts.appSecret, grant_type: 'authorization_code', redirect_uri: opts.redirectUri, code: opts.code,
    }),
  })
  const short = raw.data?.[0]?.access_token ?? raw.access_token
  if (!short) throw new GraphError('Instagram no devolvió un token.', 502, undefined, undefined, raw)
  const long = await send<{ access_token: string; expires_in?: number }>(
    doFetch,
    withParams('https://graph.instagram.com/access_token', { grant_type: 'ig_exchange_token', client_secret: opts.appSecret, access_token: short }),
  )
  return toToken(long, opts.now ?? new Date())
}

/** Renueva un token largo vigente por otros ~60 días (Meta pide que tenga al menos 24 h). */
export async function refreshInstagramToken(token: string, opts: { fetch?: Fetch; now?: Date } = {}): Promise<InstagramToken> {
  const doFetch: Fetch = opts.fetch ?? ((input, init) => fetch(input, init))
  const body = await send<{ access_token: string; expires_in?: number }>(
    doFetch,
    withParams('https://graph.instagram.com/refresh_access_token', { grant_type: 'ig_refresh_token', access_token: token }),
  )
  return toToken(body, opts.now ?? new Date())
}

export async function fetchInstagramProfile(client: GraphClient, token: string): Promise<InstagramProfile> {
  const me = await client.get<{ user_id: string | number; username: string; profile_picture_url?: string; account_type?: string }>('me', {
    fields: 'user_id,username,profile_picture_url,account_type',
    access_token: token,
  })
  return { userId: String(me.user_id), username: me.username, pictureUrl: me.profile_picture_url ?? null, accountType: me.account_type ?? '' }
}
