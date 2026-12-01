export const LINKEDIN_API = 'https://api.linkedin.com'
export const LINKEDIN_OAUTH = 'https://www.linkedin.com/oauth/v2'
export const LINKEDIN_SCOPES = ['openid', 'profile', 'email', 'w_member_social'] as const
/** Versión de la API (AAAAMM). LinkedIn retira las versiones de más de un año: se cambia con LINKEDIN_API_VERSION. */
export const DEFAULT_LINKEDIN_VERSION = '202610'
const TIMEOUT_MS = 60_000

export class LinkedInError extends Error {
  constructor(message: string, readonly status: number | null, readonly body?: unknown) {
    super(message)
    this.name = 'LinkedInError'
  }
}

type Fetch = typeof fetch

export interface VideoUpload { video: string; uploadToken: string; parts: { uploadUrl: string; firstByte: number; lastByte: number }[] }

/** Cliente mínimo de la API REST de LinkedIn con el token de una persona. */
export function createLinkedInClient(token: string, { version = DEFAULT_LINKEDIN_VERSION, fetchImpl = fetch }: { version?: string; fetchImpl?: Fetch } = {}) {
  async function call(method: string, path: string, body?: unknown): Promise<Response> {
    let res: Response
    try {
      res = await fetchImpl(`${LINKEDIN_API}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          'LinkedIn-Version': version,
          'X-Restli-Protocol-Version': '2.0.0',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch (err) {
      throw new LinkedInError(`Sin respuesta de LinkedIn: ${(err as Error).message}`, null)
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      let parsed: unknown = text
      try { parsed = JSON.parse(text) } catch { /* texto plano */ }
      const message = (parsed as { message?: string } | null)?.message ?? text.slice(0, 200)
      throw new LinkedInError(`LinkedIn respondió ${res.status}: ${message}`, res.status, parsed)
    }
    return res
  }
  const json = async <T>(res: Response) => (await res.json()) as T

  return {
    async initImage(owner: string): Promise<{ uploadUrl: string; image: string }> {
      const r = await json<{ value: { uploadUrl: string; image: string } }>(await call('POST', '/rest/images?action=initializeUpload', { initializeUploadRequest: { owner } }))
      return r.value
    },
    async initVideo(owner: string, fileSizeBytes: number): Promise<VideoUpload> {
      const r = await json<{ value: { video: string; uploadToken?: string; uploadInstructions: { uploadUrl: string; firstByte: number; lastByte: number }[] } }>(
        await call('POST', '/rest/videos?action=initializeUpload', { initializeUploadRequest: { owner, fileSizeBytes, uploadCaptions: false, uploadThumbnail: false } }),
      )
      return { video: r.value.video, uploadToken: r.value.uploadToken ?? '', parts: r.value.uploadInstructions }
    },
    /** Sube bytes a una URL que dio LinkedIn; devuelve el ETag (los videos lo necesitan para cerrar). */
    async upload(url: string, bytes: Uint8Array, withAuth: boolean): Promise<string | null> {
      let res: Response
      try {
        res = await fetchImpl(url, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream', ...(withAuth ? { Authorization: `Bearer ${token}` } : {}) },
          body: bytes.slice().buffer as ArrayBuffer,
          signal: AbortSignal.timeout(5 * TIMEOUT_MS),
        })
      } catch (err) {
        throw new LinkedInError(`No se pudo subir el archivo a LinkedIn: ${(err as Error).message}`, null)
      }
      if (!res.ok) throw new LinkedInError(`LinkedIn rechazó el archivo (${res.status})`, res.status)
      return res.headers.get('etag')
    },
    async finalizeVideo(video: string, uploadToken: string, uploadedPartIds: string[]): Promise<void> {
      await call('POST', '/rest/videos?action=finalizeUpload', { finalizeUploadRequest: { video, uploadToken, uploadedPartIds } })
    },
    async videoStatus(video: string): Promise<string> {
      const r = await json<{ status?: string }>(await call('GET', `/rest/videos/${encodeURIComponent(video)}`))
      return r.status ?? 'PROCESSING'
    },
    /** Crea la publicación; el id viene en el encabezado x-restli-id. */
    /** Borra un post propio. 204 si se borró. */
    async deletePost(urn: string): Promise<void> {
      await call('DELETE', `/rest/posts/${encodeURIComponent(urn)}`)
    },
    async createPost(body: unknown): Promise<string | null> {
      const res = await call('POST', '/rest/posts', body)
      return res.headers.get('x-restli-id') ?? res.headers.get('x-linkedin-id')
    },
  }
}
export type LinkedInClient = ReturnType<typeof createLinkedInClient>

export function buildLinkedInAuthorizeUrl({ clientId, redirectUri, state }: { clientId: string; redirectUri: string; state: string }): string {
  const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri, state, scope: LINKEDIN_SCOPES.join(' ') })
  return `${LINKEDIN_OAUTH}/authorization?${q}`
}

export async function exchangeLinkedInCode(
  { clientId, clientSecret, redirectUri, code }: { clientId: string; clientSecret: string; redirectUri: string; code: string },
  fetchImpl: Fetch = fetch,
): Promise<{ accessToken: string; expiresAt: Date; scopes: string[] }> {
  const res = await fetchImpl(`${LINKEDIN_OAUTH}/accessToken`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: clientId, client_secret: clientSecret }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!res.ok) throw new LinkedInError(`LinkedIn no entregó el token (${res.status})`, res.status)
  const r = (await res.json()) as { access_token: string; expires_in: number; scope?: string }
  return { accessToken: r.access_token, expiresAt: new Date(Date.now() + r.expires_in * 1000), scopes: (r.scope ?? '').split(/[ ,]+/).filter(Boolean) }
}

/** Perfil de la persona (OpenID): `sub` es su id para `urn:li:person:{sub}`. */
export async function fetchLinkedInProfile(token: string, fetchImpl: Fetch = fetch): Promise<{ id: string; name: string; pictureUrl: string | null }> {
  const res = await fetchImpl(`${LINKEDIN_API}/v2/userinfo`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new LinkedInError(`LinkedIn no dio el perfil (${res.status})`, res.status)
  const r = (await res.json()) as { sub: string; name?: string; given_name?: string; family_name?: string; picture?: string }
  return { id: r.sub, name: r.name ?? [r.given_name, r.family_name].filter(Boolean).join(' ') ?? r.sub, pictureUrl: r.picture ?? null }
}
