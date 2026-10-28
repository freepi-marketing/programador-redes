# Instagram directo — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Conectar cuentas profesionales de Instagram con Business Login for Instagram (sin página de Facebook), publicar con ellas y renovar su token solo.

**Architecture:**
- **Login:** `packages/publishers/src/instagram/login.ts` hace el intercambio de tokens, la renovación y lee el perfil, con pruebas MSW. `GraphClient` gana un `host` configurable.
- **Web:** rutas `/api/oauth/instagram/start` y `/callback`, que guardan la cuenta con `meta.login = 'instagram'` usando `upsertSocialAccount`.
- **Worker:** elige el publicador de Instagram según `meta.login` y renueva los tokens cada 6 horas.
- **Base de datos:** no hay migración.

**Tech Stack:** Instagram Platform (Business Login, `graph.instagram.com` v26.0), Next.js 15.5, Supabase + Vault, MSW, Vitest.

**Spec:** `programador-redes/docs/specs/2026-10-28-programador-instagram-directo.md`

---

## Reglas para quien ejecute

- **Dónde trabajar:** repo `/Users/javierlara/Documents/Claude/Projects/programador-redes`. Comandos desde la raíz.
- **Prohibido:** **NUNCA** `supabase db reset` ni `next build`.
- **Meta:** no llamar a Meta o Instagram reales en pruebas; usa MSW o funciones falsas.
- **Commits:** en español, terminando con la línea `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

### Task 1: Publishers — host configurable y login de Instagram

**Files:**
- Modify: `packages/publishers/src/meta/graph.ts` (opción `host`)
- Create: `packages/publishers/src/instagram/login.ts`
- Modify: `packages/publishers/src/index.ts`
- Create: `packages/publishers/tests/instagram/login.test.ts`
- Modify: `packages/publishers/tests/meta/graph.test.ts` (una prueba nueva)

- [ ] **Step 1: Pruebas que fallan**

Agrega a `packages/publishers/tests/meta/graph.test.ts` (usa los imports que ya tenga ese archivo: `http`, `HttpResponse`, `server`, `useMsw`, `createGraphClient`):

```ts
  it('puede hablar con otro host de Graph (Instagram)', async () => {
    server.use(http.get('https://graph.instagram.com/v26.0/me', () => HttpResponse.json({ ok: true })))
    const client = createGraphClient({ version: 'v26.0', host: 'graph.instagram.com' })
    expect(await client.get('me', { access_token: 'T' })).toEqual({ ok: true })
  })
```

`packages/publishers/tests/instagram/login.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { createGraphClient, GraphError } from '../../src/meta/graph'
import { buildInstagramAuthorizeUrl, exchangeInstagramCode, fetchInstagramProfile, INSTAGRAM_SCOPES, refreshInstagramToken } from '../../src/instagram/login'
import { server, useMsw } from '../msw'

useMsw()
const now = new Date('2026-10-28T12:00:00Z')

describe('Business Login for Instagram', () => {
  it('arma la URL de autorización', () => {
    const url = new URL(buildInstagramAuthorizeUrl({ appId: 'APP', redirectUri: 'https://x/cb', state: 'S' }))
    expect(url.origin + url.pathname).toBe('https://www.instagram.com/oauth/authorize')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'APP', redirect_uri: 'https://x/cb', response_type: 'code', state: 'S', scope: INSTAGRAM_SCOPES.join(','),
    })
  })

  it.each([
    ['plana', { access_token: 'SHORT', user_id: 1, permissions: ['instagram_business_basic'] }],
    ['en data[0]', { data: [{ access_token: 'SHORT', user_id: 1, permissions: 'instagram_business_basic' }] }],
  ])('cambia el código por un token largo (respuesta %s)', async (_name, shortBody) => {
    server.use(
      http.post('https://api.instagram.com/oauth/access_token', async ({ request }) => {
        const form = new URLSearchParams(await request.text())
        expect(Object.fromEntries(form)).toMatchObject({ client_id: 'APP', client_secret: 'SECRET', grant_type: 'authorization_code', redirect_uri: 'https://x/cb', code: 'CODE' })
        return HttpResponse.json(shortBody)
      }),
      http.get('https://graph.instagram.com/access_token', ({ request }) => {
        const p = new URL(request.url).searchParams
        expect(Object.fromEntries(p)).toMatchObject({ grant_type: 'ig_exchange_token', client_secret: 'SECRET', access_token: 'SHORT' })
        return HttpResponse.json({ access_token: 'LONG', token_type: 'bearer', expires_in: 5184000 })
      }),
    )
    const token = await exchangeInstagramCode({ appId: 'APP', appSecret: 'SECRET', redirectUri: 'https://x/cb', code: 'CODE', now })
    expect(token).toEqual({ accessToken: 'LONG', expiresAt: new Date(now.getTime() + 5184000 * 1000) })
  })

  it('un código inválido lanza GraphError con el mensaje de Instagram', async () => {
    server.use(http.post('https://api.instagram.com/oauth/access_token', () => HttpResponse.json({ error_type: 'OAuthException', code: 400, error_message: 'Invalid code' }, { status: 400 })))
    await expect(exchangeInstagramCode({ appId: 'A', appSecret: 'S', redirectUri: 'r', code: 'bad', now })).rejects.toMatchObject({ name: 'GraphError', message: 'Invalid code' })
  })

  it('renueva un token largo', async () => {
    server.use(
      http.get('https://graph.instagram.com/refresh_access_token', ({ request }) => {
        const p = new URL(request.url).searchParams
        expect(Object.fromEntries(p)).toMatchObject({ grant_type: 'ig_refresh_token', access_token: 'LONG' })
        return HttpResponse.json({ access_token: 'LONG2', token_type: 'bearer', expires_in: 5184000 })
      }),
    )
    expect(await refreshInstagramToken('LONG', { now })).toEqual({ accessToken: 'LONG2', expiresAt: new Date(now.getTime() + 5184000 * 1000) })
  })

  it('una renovación rechazada trae el código de Meta', async () => {
    server.use(http.get('https://graph.instagram.com/refresh_access_token', () => HttpResponse.json({ error: { message: 'Session expired', code: 190 } }, { status: 400 })))
    const err = await refreshInstagramToken('OLD', { now }).catch((e) => e)
    expect(err).toBeInstanceOf(GraphError)
    expect((err as GraphError).code).toBe(190)
  })

  it('lee el perfil con el id de la cuenta como texto (17 dígitos)', async () => {
    server.use(
      http.get('https://graph.instagram.com/v26.0/me', () =>
        new HttpResponse('{"user_id":17841400000000001,"username":"freeby.mx","profile_picture_url":"https://cdn/p.jpg","account_type":"BUSINESS","id":"999"}', {
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )
    const client = createGraphClient({ version: 'v26.0', host: 'graph.instagram.com' })
    expect(await fetchInstagramProfile(client, 'LONG')).toEqual({ userId: '17841400000000001', username: 'freeby.mx', pictureUrl: 'https://cdn/p.jpg', accountType: 'BUSINESS' })
  })
})
```

- [ ] **Step 2: Verificar que fallan**

Run: `pnpm --filter @programador/publishers test -- tests/instagram/login.test.ts tests/meta/graph.test.ts`
Expected: FAIL (no existe `login.ts`; `host` no se usa).

- [ ] **Step 3: Implementación**

En `packages/publishers/src/meta/graph.ts`:
- `GraphClientOptions` gana:

```ts
  /** Host de Graph; por defecto graph.facebook.com. Las cuentas con login de Instagram usan graph.instagram.com. */
  host?: string
```

- En `createGraphClient`, `const host = opts.host ?? 'graph.facebook.com'` y `endpoint` pasa a ``new URL(`https://${host}/${version}/${path.replace(/^\//, '')}`)``.

`packages/publishers/src/instagram/login.ts`:

```ts
import { GraphError, type GraphClient } from '../meta/graph'

export const INSTAGRAM_SCOPES = ['instagram_business_basic', 'instagram_business_content_publish'] as const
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
```

**Importante: precisión del id.** `res.json()` convierte `17841400000000001` en un número y pierde precisión. Para que la prueba de 17 dígitos pase, `fetchInstagramProfile` no puede depender de `client.get` tal cual. Haz que el cliente de Graph lea el cuerpo como texto y lo convierta respetando los enteros grandes de `user_id`. La forma mínima es, en `graph.ts` dentro de `send`, reemplazar `await res.json()` por:

```ts
const text = await res.text()
// Los ids de Instagram (17 dígitos) no caben en un número de JS: se citan antes de leer el JSON.
const parsed: unknown = text ? JSON.parse(text.replace(/"(user_id|id)":\s*(\d{16,})/g, '"$1":"$2"')) : {}
```

y conservar el manejo actual de cuerpos vacíos o inválidos (si `JSON.parse` falla, usar `{}` como hoy). Corre todas las pruebas de publishers para confirmar que nada más cambió.

En `packages/publishers/src/index.ts` agrega `export * from './instagram/login'`.

- [ ] **Step 4: Verificar**

Run: `pnpm --filter @programador/publishers test && pnpm typecheck`
Expected: todas pasan (las anteriores + 1 de host + 7 de login); typecheck limpio.

- [ ] **Step 5: Commit**

```bash
git add packages/publishers
git commit -m "feat(publishers): login de Instagram (tokens, renovación y perfil) y host configurable"
```

---

### Task 2: Worker — publicar por el camino correcto y renovar tokens

**Files:**
- Create: `apps/worker/src/publish/route-instagram.ts` (+ `route-instagram.test.ts`)
- Create: `apps/worker/src/jobs/refresh-instagram-tokens.ts` (+ `refresh-instagram-tokens.test.ts`)
- Modify: `apps/worker/src/index.ts`

- [ ] **Step 1: Pruebas que fallan**

`apps/worker/src/publish/route-instagram.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest'
import type { Publisher } from '@programador/publishers'
import { routeInstagram } from './route-instagram'

const fake = (name: string) => ({ network: 'instagram', formats: [], validate: () => [], publish: vi.fn(async () => ({ kind: 'done' as const, externalId: name, permalink: null })) }) as unknown as Publisher

describe('routeInstagram', () => {
  it('usa el publicador directo solo para cuentas conectadas con Instagram', async () => {
    const viaFacebook = fake('fb')
    const direct = fake('ig')
    const routed = routeInstagram(viaFacebook, direct)
    const target = {} as never
    await routed.publish(target, { accessToken: 'T', accountId: '1', meta: { login: 'instagram' } }, null)
    await routed.publish(target, { accessToken: 'T', accountId: '1', meta: { page_id: '9' } }, null)
    expect(direct.publish).toHaveBeenCalledTimes(1)
    expect(viaFacebook.publish).toHaveBeenCalledTimes(1)
  })
})
```

`apps/worker/src/jobs/refresh-instagram-tokens.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest'
import { GraphError } from '@programador/publishers'
import type { Db } from '@programador/db'
import { refreshInstagramTokens, refreshState } from './refresh-instagram-tokens'

const now = new Date('2026-10-28T12:00:00Z')
const inDays = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString()

describe('qué tokens renovar', () => {
  it('menos de 20 días: renovar; vencido: reconectar; si no, nada', () => {
    expect(refreshState(inDays(10), now)).toBe('refresh')
    expect(refreshState(inDays(-1), now)).toBe('expired')
    expect(refreshState(inDays(45), now)).toBe('ok')
    expect(refreshState(null, now)).toBe('ok')
  })
})

function fakeDb(accounts: { id: string; token_expires_at: string | null; access_token_secret_id: string }[]) {
  const updates: { id: string; value: Record<string, unknown> }[] = []
  const stored: string[] = []
  const query = (result: unknown) => {
    const p = Promise.resolve(result) as Promise<unknown> & Record<string, () => unknown>
    for (const m of ['select', 'eq']) p[m] = () => p
    return p
  }
  const db = {
    from: () => ({
      select: () => query({ data: accounts, error: null }),
      update: (value: Record<string, unknown>) => ({ eq: (_c: string, id: string) => { updates.push({ id, value }); return Promise.resolve({ error: null }) } }),
    }),
    rpc: async (name: string, args: { p_secret?: string }) => {
      if (name === 'vault_read_secret') return { data: 'OLD', error: null }
      if (name === 'vault_store_secret') { stored.push(args.p_secret!); return { data: `secret-${stored.length}`, error: null } }
      return { data: null, error: null }
    },
  }
  return { db: db as unknown as Db, updates, stored }
}

describe('refreshInstagramTokens', () => {
  it('renueva, guarda el secreto nuevo y marca vencidas o rechazadas para reconectar', async () => {
    const { db, updates, stored } = fakeDb([
      { id: 'a', token_expires_at: inDays(5), access_token_secret_id: 's-a' },
      { id: 'b', token_expires_at: inDays(-2), access_token_secret_id: 's-b' },
      { id: 'c', token_expires_at: inDays(3), access_token_secret_id: 's-c' },
      { id: 'd', token_expires_at: inDays(50), access_token_secret_id: 's-d' },
    ])
    const refresh = vi.fn(async () => {
      if (refresh.mock.calls.length === 2) throw new GraphError('Session expired', 400, 190)
      return { accessToken: 'NEW', expiresAt: new Date(inDays(60)) }
    })
    await refreshInstagramTokens({ db, refresh }, now)
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(stored).toEqual(['NEW'])
    expect(updates).toEqual(expect.arrayContaining([
      { id: 'a', value: { access_token_secret_id: 'secret-1', token_expires_at: inDays(60) } },
      { id: 'b', value: { status: 'needs_reconnect' } },
      { id: 'c', value: { status: 'needs_reconnect' } },
    ]))
    expect(updates.some((u) => u.id === 'd')).toBe(false)
  })
})
```

- [ ] **Step 2: Verificar que fallan**

Run: `pnpm --filter @programador/worker test -- src/publish/route-instagram.test.ts src/jobs/refresh-instagram-tokens.test.ts`
Expected: FAIL (no existen los módulos).

- [ ] **Step 3: Implementación**

`apps/worker/src/publish/route-instagram.ts`:

```ts
import type { Publisher } from '@programador/publishers'

export const isInstagramLogin = (meta: Record<string, unknown>) => meta.login === 'instagram'

/** Mismo publicador de Instagram por dos caminos: Graph de Facebook (página) o Graph de Instagram (login directo). */
export function routeInstagram(viaFacebook: Publisher, direct: Publisher): Publisher {
  return {
    ...viaFacebook,
    publish: (target, ctx, checkpoint) => (isInstagramLogin(ctx.meta) ? direct : viaFacebook).publish(target, ctx, checkpoint),
  }
}
```

(Si el tipo `Publisher` llama de otra forma a sus parámetros o al contexto, ajusta las firmas; la regla es la misma.)

`apps/worker/src/jobs/refresh-instagram-tokens.ts`:

```ts
import { deleteSecret, readSecret, storeSecret, type Db } from '@programador/db'
import { isMetaTokenError, refreshInstagramToken } from '@programador/publishers'

const REFRESH_BEFORE_MS = 20 * 86_400_000

export function refreshState(expiresAt: string | null, now: Date): 'refresh' | 'expired' | 'ok' {
  if (!expiresAt) return 'ok'
  const left = Date.parse(expiresAt) - now.getTime()
  if (left <= 0) return 'expired'
  return left < REFRESH_BEFORE_MS ? 'refresh' : 'ok'
}

/** Renueva los tokens de las cuentas conectadas con login de Instagram antes de que venzan. */
export async function refreshInstagramTokens(
  { db, refresh = refreshInstagramToken }: { db: Db; refresh?: typeof refreshInstagramToken },
  now = new Date(),
): Promise<void> {
  const { data, error } = await db
    .from('social_accounts')
    .select('id, token_expires_at, access_token_secret_id')
    .eq('network', 'instagram')
    .eq('status', 'active')
    .eq('meta->>login', 'instagram')
  if (error) throw error

  for (const acc of data ?? []) {
    const state = refreshState(acc.token_expires_at, now)
    if (state === 'ok' || !acc.access_token_secret_id) continue
    if (state === 'expired') {
      await db.from('social_accounts').update({ status: 'needs_reconnect' }).eq('id', acc.id)
      continue
    }
    try {
      const token = await readSecret(db, acc.access_token_secret_id)
      if (!token) continue
      const fresh = await refresh(token)
      const secretId = await storeSecret(db, fresh.accessToken)
      const { error: updateError } = await db
        .from('social_accounts')
        .update({ access_token_secret_id: secretId, token_expires_at: fresh.expiresAt?.toISOString() ?? null })
        .eq('id', acc.id)
      if (updateError) {
        await deleteSecret(db, secretId)
        throw updateError
      }
      console.log(`[refresh-instagram-tokens] ${acc.id} renovado hasta ${fresh.expiresAt?.toISOString()}`)
    } catch (err) {
      if (isMetaTokenError(err)) await db.from('social_accounts').update({ status: 'needs_reconnect' }).eq('id', acc.id)
      console.error(`[refresh-instagram-tokens] ${acc.id}:`, err instanceof Error ? err.message : err)
    }
  }
}
```

En `apps/worker/src/index.ts`:

```ts
import { createFacebookPublisher, createGraphClient, createInstagramPublisher, INSTAGRAM_GRAPH_HOST } from '@programador/publishers'
import { refreshInstagramTokens } from './jobs/refresh-instagram-tokens'
import { routeInstagram } from './publish/route-instagram'
// …
const graph = createGraphClient({ version: env.META_GRAPH_VERSION, appSecret: env.META_APP_SECRET })
// Las cuentas conectadas con login de Instagram hablan con graph.instagram.com (sin appsecret_proof de la app de Facebook).
const instagramGraph = createGraphClient({ version: env.META_GRAPH_VERSION, host: INSTAGRAM_GRAPH_HOST })
const publishers = {
  instagram: routeInstagram(createInstagramPublisher(graph), createInstagramPublisher(instagramGraph)),
  facebook: createFacebookPublisher(graph),
}
```

y en la lista de `runForever`:

```ts
    { name: 'refresh-instagram-tokens', run: every(6 * 60 * 60_000, () => refreshInstagramTokens({ db })) },
```

- [ ] **Step 4: Verificar**

Run: `pnpm --filter @programador/worker test && pnpm typecheck`
Expected: todas pasan (las anteriores + 3); typecheck limpio.

- [ ] **Step 5: Commit**

```bash
git add apps/worker
git commit -m "feat(worker): publicar con cuentas de Instagram directo y renovar sus tokens"
```

---

### Task 3: Web — botón, rutas de conexión y etiqueta "vía …"

**Files:**
- Modify: `apps/web/src/lib/env.ts` (`INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET` opcionales)
- Create: `apps/web/src/lib/instagram.ts`, `apps/web/src/lib/accounts.ts`, `apps/web/src/lib/accounts.test.ts`
- Create: `apps/web/src/app/api/oauth/instagram/start/route.ts`, `apps/web/src/app/api/oauth/instagram/callback/route.ts`
- Modify: `apps/web/src/app/(app)/brands/[id]/page.tsx`

- [ ] **Step 1: Prueba que falla**

`apps/web/src/lib/accounts.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { connectedVia } from './accounts'

describe('cómo se conectó la cuenta', () => {
  it('Instagram dice por qué camino; las demás redes nada', () => {
    expect(connectedVia('instagram', { login: 'instagram' })).toBe('vía Instagram')
    expect(connectedVia('instagram', { page_id: '1' })).toBe('vía Facebook')
    expect(connectedVia('instagram', null)).toBe('vía Facebook')
    expect(connectedVia('facebook', {})).toBeNull()
  })
})
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @programador/web test -- src/lib/accounts.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementación**

`apps/web/src/lib/accounts.ts`:

```ts
export function connectedVia(network: string, meta: unknown): string | null {
  if (network !== 'instagram') return null
  const login = meta && typeof meta === 'object' ? (meta as Record<string, unknown>).login : undefined
  return login === 'instagram' ? 'vía Instagram' : 'vía Facebook'
}
```

En `apps/web/src/lib/env.ts`, agrega al esquema:

```ts
  INSTAGRAM_APP_ID: z.string().min(1).optional(),
  INSTAGRAM_APP_SECRET: z.string().min(1).optional(),
```

`apps/web/src/lib/instagram.ts`:

```ts
import 'server-only'
import { createGraphClient, INSTAGRAM_GRAPH_HOST } from '@programador/publishers'
import { serverEnv } from '@/lib/env'

export function instagramLoginEnabled(): boolean {
  const env = serverEnv()
  return Boolean(env.INSTAGRAM_APP_ID && env.INSTAGRAM_APP_SECRET)
}

export function instagramRedirectUri(): string {
  return `${serverEnv().SITE_URL}/api/oauth/instagram/callback`
}

export function instagramClient() {
  return createGraphClient({ version: serverEnv().META_GRAPH_VERSION, host: INSTAGRAM_GRAPH_HOST })
}
```

`apps/web/src/app/api/oauth/instagram/start/route.ts`:

```ts
import { NextResponse, type NextRequest } from 'next/server'
import { buildInstagramAuthorizeUrl } from '@programador/publishers'
import { serverEnv } from '@/lib/env'
import { instagramLoginEnabled, instagramRedirectUri } from '@/lib/instagram'
import { signState } from '@/lib/oauth-state'
import { createClient } from '@/lib/supabase/server'

export async function GET(request: NextRequest) {
  const env = serverEnv()
  if (!instagramLoginEnabled()) return new NextResponse('Falta configurar la app de Instagram.', { status: 503 })
  const brandId = request.nextUrl.searchParams.get('brandId')
  if (!brandId) return new NextResponse('Falta brandId', { status: 400 })

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.redirect(new URL('/login', request.url))
  const { data: brand } = await supabase.from('brands').select('id').eq('id', brandId).maybeSingle()
  if (!brand) return new NextResponse('Marca no encontrada', { status: 404 })

  const { state, nonce } = signState({ brandId, userId: user.id }, env.OAUTH_STATE_SECRET)
  const response = NextResponse.redirect(buildInstagramAuthorizeUrl({ appId: env.INSTAGRAM_APP_ID!, redirectUri: instagramRedirectUri(), state }))
  response.cookies.set('ig_oauth_nonce', nonce, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 600,
    path: '/api/oauth/instagram',
  })
  return response
}
```

`apps/web/src/app/api/oauth/instagram/callback/route.ts`:

```ts
import { NextResponse, type NextRequest } from 'next/server'
import { upsertSocialAccount } from '@programador/db'
import { exchangeInstagramCode, fetchInstagramProfile, INSTAGRAM_SCOPES } from '@programador/publishers'
import { serverEnv } from '@/lib/env'
import { instagramClient, instagramLoginEnabled, instagramRedirectUri } from '@/lib/instagram'
import { verifyState, type OAuthState } from '@/lib/oauth-state'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'

export async function GET(request: NextRequest) {
  const env = serverEnv()
  if (!instagramLoginEnabled()) return new NextResponse('Falta configurar la app de Instagram.', { status: 503 })
  const params = request.nextUrl.searchParams
  const code = params.get('code')
  const rawState = params.get('state')
  if (!code || !rawState) return NextResponse.redirect(new URL('/brands', env.SITE_URL)) // el usuario canceló

  let state: OAuthState
  try {
    state = verifyState(rawState, env.OAUTH_STATE_SECRET)
  } catch {
    return new NextResponse('El enlace de conexión no es válido o venció. Vuelve a intentarlo.', { status: 400 })
  }
  if (request.cookies.get('ig_oauth_nonce')?.value !== state.nonce) {
    return new NextResponse('La conexión no se inició desde este navegador.', { status: 400 })
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.id !== state.userId) return new NextResponse('Sesión distinta a la que inició la conexión.', { status: 403 })
  // RLS: la marca debe seguir visible para este usuario.
  const { data: brand } = await supabase.from('brands').select('id').eq('id', state.brandId).maybeSingle()
  if (!brand) return new NextResponse('Marca no encontrada', { status: 404 })

  try {
    // Instagram a veces agrega "#_" al código; se quita.
    const token = await exchangeInstagramCode({
      appId: env.INSTAGRAM_APP_ID!, appSecret: env.INSTAGRAM_APP_SECRET!, redirectUri: instagramRedirectUri(), code: code.replace(/#_$/, ''),
    })
    const profile = await fetchInstagramProfile(instagramClient(), token.accessToken)
    const service = createService()
    const accountId = await upsertSocialAccount(service, {
      brandId: state.brandId,
      network: 'instagram',
      externalId: profile.userId,
      displayName: `@${profile.username}`,
      avatarUrl: profile.pictureUrl,
      accessToken: token.accessToken,
      tokenExpiresAt: token.expiresAt,
      scopes: [...INSTAGRAM_SCOPES],
      meta: { login: 'instagram' },
    })
    const { error: resumeError } = await service.rpc('resume_account_targets', { p_account_id: accountId })
    if (resumeError) console.error(`[oauth/instagram] no se pudieron reanudar los destinos de ${accountId}: ${resumeError.message}`)

    const response = NextResponse.redirect(new URL(`/brands/${state.brandId}?connected=1`, env.SITE_URL))
    response.cookies.delete({ name: 'ig_oauth_nonce', path: '/api/oauth/instagram' })
    return response
  } catch (err) {
    console.error('instagram oauth callback', err)
    return NextResponse.redirect(new URL(`/brands/${state.brandId}?error=instagram`, env.SITE_URL))
  }
}
```

En `apps/web/src/app/(app)/brands/[id]/page.tsx`:
- El select de `social_accounts` agrega `meta`.
- Importa `connectedVia` de `@/lib/accounts`, `instagramLoginEnabled` de `@/lib/instagram` y `AtSign` de `lucide-react`.
- Junto a `connectMeta` define:

```tsx
  const connectInstagram = instagramLoginEnabled() ? (
    // Enlace normal (no Link): inicia el OAuth y no debe precargarse.
    <a href={`/api/oauth/instagram/start?brandId=${id}`} className={buttonClass('secondary')}>
      <AtSign aria-hidden />Conectar solo Instagram
    </a>
  ) : null
```

- Donde hoy se muestra `connectMeta` en "Cuentas conectadas" (encabezado y estado vacío), muestra ambos: `<div className="flex flex-wrap gap-2">{connectMeta}{connectInstagram}</div>`.
- En el `meta` de cada `ListRow` de cuentas: `` [NETWORK_LABEL[a.network], connectedVia(a.network, a.meta)].filter(Boolean).join(' · ') ``.
- Agrega el aviso de error junto al de Meta:

```tsx
      {error === 'instagram' && <Notice>No se pudo conectar con Instagram. Revisa que la cuenta sea profesional (Empresa o Creador) y vuelve a intentarlo.</Notice>}
```

- [ ] **Step 4: Verificar**

Run: `pnpm --filter @programador/web test && pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: todas pasan (+1); typecheck limpio; lint sin errores. Sin `INSTAGRAM_APP_ID` en `.env.local`, el botón no aparece y la página se ve igual que antes.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): conectar solo Instagram con Business Login for Instagram"
```

---

### Task 4: Configuración real, prueba y revisión (controlador con el usuario)

- [ ] **Step 1: Pruebas completas**

Run: `pnpm test && pnpm typecheck && pnpm --filter @programador/web lint`
Expected: todo pasa.

- [ ] **Step 2: App de Meta (guiado, lo hace el usuario)**

En developers.facebook.com, en la app:
1. Agregar producto → **Instagram** → "API con inicio de sesión de Instagram".
2. En "Configurar el inicio de sesión para empresas de Instagram", registrar la URL de redirección `http://localhost:3000/api/oauth/instagram/callback`. Si no la acepta, crear un túnel `https` (por ejemplo `cloudflared tunnel --url http://localhost:3000`), poner `SITE_URL` con esa dirección y registrar `https://<túnel>/api/oauth/instagram/callback`.
3. Copiar el **ID de la app de Instagram** y el **secreto de la app de Instagram**, y guardarlos con un script de la carpeta temporal (como `configurar-meta.sh`) en `apps/web/.env.local` como `INSTAGRAM_APP_ID` / `INSTAGRAM_APP_SECRET`, nunca en el chat.
4. En "Roles", agregar la cuenta de Instagram de prueba como tester si la app está en desarrollo, y aceptar la invitación desde Instagram.

- [ ] **Step 3: Prueba real (con permiso del usuario)**

1. Reinicia el panel (lee el `.env` nuevo) y el worker.
2. En Freeby, "Conectar solo Instagram" → entrar con la cuenta de Instagram de Freeby → vuelve con "Se conectó 1 cuenta" y la cuenta "vía Instagram".
3. Confirma en la base que `external_id` es el id de 17 dígitos y que `meta.login = instagram`.
4. Prueba sin publicar: crear solo el contenedor por `graph.instagram.com` con una imagen 3:4 de la biblioteca (script temporal como el de 3:4; se borra al terminar). Debe responder `FINISHED`.
5. Publicar de verdad solo si el usuario lo pide y elige qué.

- [ ] **Step 4: Revisión final y commit**

Revisión del diff con el modelo más capaz; corrige lo importante y haz commit:

```bash
git add apps packages
git commit -m "fix: ajustes de la prueba real de Instagram directo"
```
