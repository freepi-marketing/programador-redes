# Etapa 0b: consultas, borradores y registro de Claude — plan de implementación

> **Para agentes:** SUB-SKILL REQUERIDA: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para ejecutar este plan tarea por tarea. Los pasos usan casillas (`- [ ]`).

**Objetivo:** Claude, conectado al Planner, puede consultar pendientes, pautas, biblioteca y campañas; crear, editar y mover borradores; traer archivos desde un enlace; y todo lo que cambia algo queda en "Actividad de Claude". También se cierran los pendientes de 0a.

**Diseño:** `docs/specs/2026-11-18-mcp-planner.md` (etapa 0b y "Resultado de 0a").

**Arquitectura:** Se sigue el patrón de 0a: herramientas en `apps/web/src/lib/mcp/server.ts`, consultas con el cliente del token en `read.ts`, textos en `format.ts`. Nuevo: (1) el token debe venir de un cliente OAuth; (2) validación y guardado de borradores en `apps/web/src/lib/posts/operations.ts`, que usa también el panel; (3) dos RPC nuevas y la tabla `claude_actions`; (4) importación de archivos por enlace en `apps/web/src/lib/media/import-url.ts`, inyectada en el servidor MCP para que las pruebas no dependan de R2.

**Stack:** Next.js 15, `@modelcontextprotocol/sdk` 1.32.2, supabase-js 2.118, zod 4, vitest, `@aws-sdk/client-s3` (paquete `@programador/storage`).

**Reglas del repo:**
- Nunca `supabase db reset`. Migraciones en local: `supabase migration up` y luego `pnpm db:types`. En la nube las sube la persona con `supabase db push`, siempre antes de desplegar el código que las usa.
- Nunca `next build` en la Mac. Desplegar solo cuando la persona diga "Despliega".
- Trabajar en la rama `mcp-0b`. `git push` después de cada commit. Mensajes en español que terminan con una línea en blanco y `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Textos que ve la persona o Claude: en español.

**Fuera de esta etapa:** programar, publicar, aprobar y desprogramar (0c); papelera y eliminación (0d); que el link de acceso por correo conserve `next` (poco valor: el dueño entra con contraseña).

---

## Archivos

| Archivo | Responsabilidad |
| --- | --- |
| `apps/web/src/lib/mcp/auth.ts` | + `tokenClientId`; `authenticate` exige token de cliente OAuth |
| `apps/web/src/lib/mcp/int-helpers.ts` (nuevo) | Ayudas de las pruebas de integración: usuarios, token OAuth real, llamadas al MCP |
| `apps/web/src/lib/mcp/format.ts` | "—" cuando falta un dato; textos de pendientes, pautas, biblioteca, campañas y borradores |
| `apps/web/src/lib/mcp/read.ts` | Números de Facebook por enlace; consultas nuevas |
| `supabase/migrations/20261123000001_claude_drafts.sql` (nuevo) | Tabla `claude_actions`, RPC `save_claude_draft` y `move_draft` |
| `packages/db/tests/claude-drafts.test.ts` (nuevo) | Pruebas de base de lo anterior |
| `apps/web/src/lib/posts/data.ts` (nuevo) | Lecturas con un cliente dado: marca, redes de las cuentas, metadatos de archivos |
| `apps/web/src/lib/posts/operations.ts` (nuevo) | `checkDraft` y `saveClaudeDraft`, compartidos por panel y MCP |
| `apps/web/src/lib/posts/queries.ts`, `apps/web/src/app/(app)/posts/actions.ts` | El panel usa `data.ts` y `checkDraft` |
| `apps/web/src/lib/posts/errors.ts` | Mensaje para `not_a_draft` |
| `apps/web/src/lib/mcp/audit.ts` (nuevo) | Registro en `claude_actions` |
| `apps/web/src/lib/mcp/server.ts`, `handler.ts`, `apps/web/src/app/api/mcp/route.ts` | Herramientas nuevas, contexto de la persona y dependencias |
| `packages/storage/src/r2.ts` | + `uploadPart` |
| `apps/web/src/lib/media/import-url.ts` (nuevo) | Descarga segura desde un enlace público y subida a R2 |
| `apps/web/src/lib/claude-activity.ts` (nuevo), `apps/web/src/app/(app)/equipo/page.tsx` | Sección "Actividad de Claude" |

---

### Tarea 1: el token debe venir de un cliente OAuth

Hoy `/api/mcp` acepta cualquier token válido del proyecto, incluido el de la sesión del navegador. Los tokens que emite el servidor OAuth de Supabase llevan el claim `client_id` (comprobado en local en 0a); los de sesión, no.

**Archivos:**
- Modificar: `apps/web/src/lib/mcp/auth.ts`
- Crear: `apps/web/src/lib/mcp/auth.test.ts`
- Crear: `apps/web/src/lib/mcp/int-helpers.ts`
- Modificar: `apps/web/src/lib/mcp/handler.int.test.ts`

- [ ] **Paso 1: Prueba que falla**

`apps/web/src/lib/mcp/auth.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { tokenClientId } from './auth'

const jwt = (claims: Record<string, unknown>) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`

describe('tokenClientId', () => {
  it('lee client_id de un token emitido a un cliente OAuth', () => {
    expect(tokenClientId(jwt({ sub: 'u1', client_id: 'c1' }))).toBe('c1')
  })
  it('devuelve null en tokens de sesión o mal formados', () => {
    expect(tokenClientId(jwt({ sub: 'u1' }))).toBeNull()
    expect(tokenClientId(jwt({ client_id: '' }))).toBeNull()
    expect(tokenClientId(jwt({ client_id: 42 }))).toBeNull()
    expect(tokenClientId('no-es-jwt')).toBeNull()
    expect(tokenClientId('a.%%%.b')).toBeNull()
  })
})
```

Run: `pnpm --filter @programador/web exec vitest run src/lib/mcp/auth.test.ts`
Esperado: FAIL (`tokenClientId` no existe).

- [ ] **Paso 2: Implementar**

`apps/web/src/lib/mcp/auth.ts` queda así:

```ts
import { createClient } from '@supabase/supabase-js'
import type { Database, Db } from '@programador/db'
import { bearerToken, type McpEnv } from './http'

export interface McpAuth {
  db: Db
  userId: string
  clientId: string
}

/**
 * client_id del JWT. Supabase lo pone en los tokens que emite a clientes OAuth (Claude);
 * los de la sesión del navegador no lo traen. La firma ya la validó getUser: aquí solo se lee.
 */
export function tokenClientId(token: string): string | null {
  const payload = token.split('.')[1]
  if (!payload) return null
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { client_id?: unknown }
    return typeof claims.client_id === 'string' && claims.client_id ? claims.client_id : null
  } catch {
    return null
  }
}

/** Cliente de Supabase con el token de la persona: RLS aplica igual que en el panel. Null si el token no sirve aquí. */
export async function authenticate(req: Request, env: McpEnv): Promise<McpAuth | null> {
  const token = bearerToken(req.headers.get('authorization'))
  if (!token) return null
  const clientId = tokenClientId(token)
  if (!clientId) return null
  const db = createClient<Database>(env.supabaseUrl, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { data, error } = await db.auth.getUser(token)
  if (error || !data.user) return null
  return { db, userId: data.user.id, clientId }
}
```

Run: `pnpm --filter @programador/web exec vitest run src/lib/mcp/auth.test.ts`
Esperado: PASS.

- [ ] **Paso 3: Ayudas de integración con un token OAuth real**

Crear `apps/web/src/lib/mcp/int-helpers.ts`. Lo usan solo los archivos `*.int.test.ts`; no lo importa la app.

```ts
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { createServiceClient } from '@programador/db'
import { handleMcp, type McpDeps } from './handler'

export const url = process.env.API_URL!
export const anonKey = process.env.ANON_KEY!
const serviceKey = process.env.SERVICE_ROLE_KEY!
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url ?? '')) {
  throw new Error(`Las pruebas del MCP solo corren contra Supabase local (API_URL=${url}).`)
}
export const admin = createServiceClient(url, serviceKey)
export const env = { siteUrl: 'http://localhost:3000', supabaseUrl: url, anonKey }

const createdUsers: string[] = []
const createdEmails: string[] = []
const REDIRECT = 'http://localhost:3000/oauth-test-callback'

export interface TestUser { email: string; password: string; sessionToken: string }

export async function createTestUser(allowed: boolean): Promise<TestUser> {
  const email = `mcp-${randomUUID()}@example.com`
  const password = 'test-password-123'
  if (allowed) {
    const { error } = await admin.from('allowed_emails').insert({ email })
    if (error) throw error
    createdEmails.push(email)
  }
  const { data: created, error: createErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (createErr) throw createErr
  createdUsers.push(created.user.id)
  const client = createClient(url, anonKey, { auth: { persistSession: false } })
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error || !data.session) throw error ?? new Error('sin sesión')
  return { email, password, sessionToken: data.session.access_token }
}

/** Token como el que recibe Claude: registro dinámico, autorización con PKCE, aprobación y canje del código. */
export async function oauthToken(user: TestUser): Promise<string> {
  const reg = await fetch(`${url}/auth/v1/oauth/clients/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Prueba MCP',
      redirect_uris: [REDIRECT],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }),
  })
  if (!reg.ok) throw new Error(`registro OAuth ${reg.status}: ${await reg.text()}`)
  const { client_id: clientId } = (await reg.json()) as { client_id: string }

  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const authorize = new URL(`${url}/auth/v1/oauth/authorize`)
  for (const [k, v] of Object.entries({
    response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, code_challenge: challenge,
    code_challenge_method: 'S256', state: 'prueba', scope: 'openid email',
  })) authorize.searchParams.set(k, v)
  const step = await fetch(authorize, { redirect: 'manual' })
  const location = step.headers.get('location')
  const authorizationId = location ? new URL(location, 'http://x').searchParams.get('authorization_id') : null
  if (!authorizationId) throw new Error(`authorize no devolvió authorization_id (status ${step.status}, location ${location})`)

  const client = createClient(url, anonKey, { auth: { persistSession: false } })
  const { error: signErr } = await client.auth.signInWithPassword({ email: user.email, password: user.password })
  if (signErr) throw signErr
  // Leer los detalles liga la solicitud a la persona antes de aprobar (lo mismo que hace /oauth/consent).
  const { error: detailsErr } = await client.auth.oauth.getAuthorizationDetails(authorizationId)
  if (detailsErr) throw detailsErr
  const { data: approved, error: approveErr } = await client.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
  if (approveErr || !approved?.redirect_url) throw approveErr ?? new Error('sin redirect_url')
  const code = new URL(approved.redirect_url).searchParams.get('code')
  if (!code) throw new Error('sin código')

  const tok = await fetch(`${url}/auth/v1/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier }),
  })
  if (!tok.ok) throw new Error(`token OAuth ${tok.status}: ${await tok.text()}`)
  return ((await tok.json()) as { access_token: string }).access_token
}

export async function cleanupUsers() {
  for (const id of createdUsers.splice(0)) await admin.auth.admin.deleteUser(id)
  const emails = createdEmails.splice(0)
  if (emails.length) await admin.from('allowed_emails').delete().in('email', emails)
}

let nextId = 1
export function call(token: string | null, method: string, params: Record<string, unknown> = {}, deps: McpDeps = {}) {
  return handleMcp(
    new Request('http://localhost:3000/api/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2025-06-18',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
    }),
    env,
    deps,
  )
}

export async function toolText(token: string, name: string, args: Record<string, unknown> = {}, deps: McpDeps = {}): Promise<string> {
  const res = await call(token, 'tools/call', { name, arguments: args }, deps)
  if (res.status !== 200) throw new Error(`tools/call ${name} → ${res.status}`)
  const body = (await res.json()) as { result: { content: { text: string }[] } }
  return body.result.content[0].text
}
```

`McpDeps` todavía no existe en `handler.ts`: en este paso agregar a `handler.ts` solo el tipo y el parámetro (se usa en la Tarea 9):

```ts
import type { ImportResult } from '@/lib/media/import-url'

/** Dependencias que dependen del servidor (R2, service role). La ruta las da; las pruebas pueden omitirlas. */
export interface McpDeps {
  importMedia?: (input: { brandId: string; url: string }) => Promise<ImportResult>
}

export async function handleMcp(req: Request, env: McpEnv, deps: McpDeps = {}): Promise<Response> {
```

Como `import-url.ts` aún no existe, en esta tarea definir el tipo localmente en `handler.ts` y cambiarlo por el import en la Tarea 9:

```ts
export type ImportResult =
  | { ok: true; assetId: string; name: string; kind: 'image' | 'video'; sizeBytes: number }
  | { ok: false; error: string }
```

Y en `handleMcp` pasar `deps` a `buildServer` todavía no: `buildServer` cambia en la Tarea 7. Por ahora `deps` solo se acepta.

- [ ] **Paso 4: Pasar la prueba de integración a tokens OAuth**

En `apps/web/src/lib/mcp/handler.int.test.ts`:
- Quitar las definiciones locales de `url`, `anonKey`, `serviceKey`, `admin`, `env`, `createdUsers`, `createdEmails`, `tokenFor`, `nextId`, `call` y `toolText`, e importar de `./int-helpers`: `admin, call, cleanupUsers, createTestUser, oauthToken, toolText`.
- En `beforeAll`: `const memberUser = await createTestUser(true); member = await oauthToken(memberUser); memberSession = memberUser.sessionToken; outsider = await oauthToken(await createTestUser(false))` (declarar `let memberSession: string`).
- En `afterAll`: reemplazar el borrado de usuarios y correos por `await cleanupUsers()`.
- Agregar la prueba:

```ts
  it('rechaza el token de la sesión del navegador', async () => {
    const res = await call(memberSession, 'tools/list')
    expect(res.status).toBe(401)
  })
```

- [ ] **Paso 5: Correr**

Run: `pnpm test:web-int`
Esperado: todas pasan (14). Si `oauthToken` falla en `authorize` (sin `authorization_id`), imprimir `status` y `location` y ajustar: Supabase local redirige a `site_url` + `authorization_url_path` (`http://localhost:3000/oauth/consent?authorization_id=…`). Si `approveAuthorization` exige otro paso, revisar `node_modules/@supabase/auth-js/dist/module/GoTrueClient.js` (`_approveAuthorization`).

Run: `pnpm --filter @programador/web typecheck && pnpm --filter @programador/web test`
Esperado: sin errores.

- [ ] **Paso 6: Commit**

```bash
git add apps/web/src/lib/mcp
git commit -m "feat(web): el MCP solo acepta tokens emitidos a clientes OAuth

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 2: "—" cuando la red no da un dato

**Archivos:** `apps/web/src/lib/mcp/format.ts`, `apps/web/src/lib/mcp/format.test.ts`

- [ ] **Paso 1: Prueba que falla**

Agregar en el `describe('formatPost', …)` de `format.test.ts`:

```ts
  it('muestra — cuando la red no da el dato', () => {
    const tiktok = { ...detail, targets: [{ ...detail.targets[0], network: 'tiktok', stats: { views: 355, reach: null, likes: 12, comments: 0, shares: 0, saves: null } }] }
    expect(formatPost(tiktok)).toContain('vistas 355 · alcance — · me gusta 12 · comentarios 0 · compartidos 0 · guardados —')
  })
```

Run: `pnpm --filter @programador/web exec vitest run src/lib/mcp/format.test.ts` → FAIL (sale `alcance 0`).

- [ ] **Paso 2: Implementar**

En `format.ts` cambiar `n`:

```ts
/** Sin dato (la red no lo da o no ha llegado) es "—", no 0. */
const n = (value: number | null) => (value === null ? '—' : value.toLocaleString('en-US'))
```

Run: la misma prueba → PASS (todas).

- [ ] **Paso 3: Commit**

```bash
git add apps/web/src/lib/mcp/format.ts apps/web/src/lib/mcp/format.test.ts
git commit -m "fix(web): el MCP muestra — cuando la red no da un dato

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 3: números de Facebook en reels

**Causa (leída en el código):** al publicar un reel, `packages/publishers/src/facebook/publisher.ts` guarda como `external_id` el **id del video**. Las estadísticas (`packages/publishers/src/stats/facebook.ts`) leen `{page}/published_posts`, cuyo id es el **de la publicación** (`{pageId}_{postId}`). No coinciden, así que `readPost` no encuentra los números. Ambas guardan el enlace: se empareja por enlace cuando el id no coincide.

**Archivos:** `apps/web/src/lib/mcp/read.ts`, `apps/web/src/lib/mcp/read.test.ts` (nuevo)

- [ ] **Paso 1: Comprobación en producción (la persona)**

Pedir a la persona que corra esta consulta de solo lectura (Claude no tiene permiso para consultar producción):

```bash
cat > /tmp/fbdiag.mjs <<'EOF'
import { createClient } from '@supabase/supabase-js'
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const { data: t } = await db.from('post_targets').select('external_id, permalink, social_account_id').eq('post_id', '632feaa5-2a46-4696-9291-efea19b4d257').like('permalink', '%facebook%')
console.log('destino', JSON.stringify(t))
const { data: s } = await db.from('post_stats').select('external_post_id, permalink, views').eq('social_account_id', t[0].social_account_id).gte('published_at', '2026-11-20').lt('published_at', '2026-11-21')
console.log('estadisticas', JSON.stringify(s))
EOF
ssh deploy@77.42.14.27 'docker exec -i programador-worker-1 node --input-type=module' < /tmp/fbdiag.mjs
```

Anotar si el `permalink` de la estadística es igual al del destino (con o sin `/` final). Si no coincide de ninguna forma, saltar los pasos 2–4, anotarlo en el diseño como pendiente del worker (guardar el `post_id` del reel al publicar) y seguir con la Tarea 4.

- [ ] **Paso 2: Prueba que falla**

`apps/web/src/lib/mcp/read.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { permalinkKey } from './read'

describe('permalinkKey', () => {
  it('normaliza el enlace para emparejar destino y estadística', () => {
    expect(permalinkKey('https://www.facebook.com/reel/3905393409614638/')).toBe('www.facebook.com/reel/3905393409614638')
    expect(permalinkKey('https://facebook.com/reel/3905393409614638?s=1#x')).toBe('facebook.com/reel/3905393409614638')
    expect(permalinkKey(null)).toBeNull()
    expect(permalinkKey('no es url')).toBeNull()
  })
})
```

Run: `pnpm --filter @programador/web exec vitest run src/lib/mcp/read.test.ts` → FAIL.

- [ ] **Paso 3: Implementar**

En `read.ts` agregar y exportar:

```ts
/** Enlace sin protocolo, query, ancla ni "/" final: así se empareja un reel de Facebook con su estadística. */
export function permalinkKey(link: string | null): string | null {
  if (!link) return null
  try {
    const u = new URL(link)
    return `${u.host}${u.pathname.replace(/\/+$/, '')}`
  } catch {
    return null
  }
}
```

En `readPost`, después de llenar `stats` por id, agregar el respaldo por enlace (antes de `const base = toTargets(row)`):

```ts
  // Respaldo: en reels de Facebook el destino guarda el id del video y la estadística el de la publicación.
  const unmatched = published.filter((t) => !stats.has(`${t.social_account_id}:${t.external_id}`))
  const byLink = new Map<string, PostStatsLite>()
  if (unmatched.length) {
    const { data: rows, error: linkError } = await db
      .from('post_stats')
      .select('social_account_id, permalink, views, reach, likes, comments, shares, saves')
      .in('social_account_id', unmatched.map((t) => t.social_account_id))
      .gte('published_at', new Date(Date.parse(row.scheduled_at ?? '1970-01-01') - 2 * 86_400_000).toISOString())
      .not('permalink', 'is', null)
      .limit(200)
    if (linkError) throw new Error(linkError.message)
    for (const s of rows ?? []) {
      const key = permalinkKey(s.permalink)
      if (key) byLink.set(`${s.social_account_id}:${key}`, s)
    }
  }
```

Y al armar cada destino, usar el respaldo:

```ts
      stats: t.external_id
        ? stats.get(`${t.social_account_id}:${t.external_id}`) ?? byLink.get(`${t.social_account_id}:${permalinkKey(t.permalink) ?? ''}`) ?? null
        : null,
```

(Si `PostRow` no trae `permalink` en `post_targets`, ya lo trae: está en `POST_SELECT`.)

Run: `pnpm --filter @programador/web exec vitest run src/lib/mcp` → PASS. `typecheck` sin errores.

- [ ] **Paso 4: Prueba de integración**

En `handler.int.test.ts`, en `beforeAll`, agregar una cuenta de Facebook con un destino publicado cuyo `external_id` es `video-9` y `permalink` `https://www.facebook.com/reel/9/`, y una fila de `post_stats` con `external_post_id` `pagina_9`, `permalink` `https://www.facebook.com/reel/9` y `views` 77, en la misma publicación `postId`. Prueba:

```ts
  it('get_post empareja la estadística del reel de Facebook por enlace', async () => {
    expect(await toolText(member, 'get_post', { post_id: postId })).toContain('vistas 77')
  })
```

Run: `pnpm test:web-int` → PASS.

- [ ] **Paso 5: Commit**

```bash
git add apps/web/src/lib/mcp
git commit -m "fix(web): números de reels de Facebook en el MCP, emparejados por enlace

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 4: migración — registro de Claude y RPC de borradores

**Archivos:**
- Crear: `supabase/migrations/20261123000001_claude_drafts.sql`
- Crear: `packages/db/tests/claude-drafts.test.ts`
- Modificar: `packages/db/src/types.ts` (generado)
- Modificar: `apps/web/src/lib/posts/errors.ts`

- [ ] **Paso 1: Escribir las pruebas de base que fallan**

`packages/db/tests/claude-drafts.test.ts` (usa `helpers.ts`; `setup.ts` limpia marcas `Prueba %` y usuarios `test-%`):

```ts
import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { Db } from '../src/client'
import { admin, signedInClient } from './helpers'

let member: Db
let outsider: Db
let brandId: string
let accountId: string

beforeAll(async () => {
  member = await signedInClient({ allowed: true })
  outsider = await signedInClient({ allowed: false })
  const { data: brand, error } = await admin.from('brands').insert({ name: `Prueba claude ${randomUUID().slice(0, 6)}` }).select('id').single()
  if (error) throw error
  brandId = brand.id
  const { data: account, error: accErr } = await admin
    .from('social_accounts')
    .insert({ brand_id: brandId, network: 'instagram', external_id: randomUUID(), display_name: '@prueba' })
    .select('id')
    .single()
  if (accErr) throw accErr
  accountId = account.id
})

const targets = () => [{ social_account_id: accountId, format: 'post', caption_override: '', options: {}, media_ids: [] }]

describe('save_claude_draft', () => {
  it('crea un borrador marcado como de Claude, con título', async () => {
    const { data: postId, error } = await member.rpc('save_claude_draft', { p_brand_id: brandId, p_base_caption: 'Hola', p_targets: targets(), p_title: 'Idea' })
    expect(error).toBeNull()
    const { data: post } = await admin.from('posts').select('source, title, base_caption').eq('id', postId!).single()
    expect(post).toEqual({ source: 'claude', title: 'Idea', base_caption: 'Hola' })
  })

  it('edita un borrador del panel y lo marca como de Claude', async () => {
    const { data: postId } = await member.rpc('save_post_draft', { p_brand_id: brandId, p_base_caption: 'Del panel', p_targets: targets() })
    const { error } = await member.rpc('save_claude_draft', { p_brand_id: brandId, p_base_caption: 'Editado', p_targets: targets(), p_post_id: postId! })
    expect(error).toBeNull()
    const { data: post } = await admin.from('posts').select('source, base_caption').eq('id', postId!).single()
    expect(post).toEqual({ source: 'claude', base_caption: 'Editado' })
  })

  it('no edita algo que ya no es borrador', async () => {
    const { data: postId } = await member.rpc('save_post_draft', { p_brand_id: brandId, p_base_caption: 'x', p_targets: targets() })
    await admin.from('post_targets').update({ status: 'scheduled' } as never).eq('post_id', postId!)
    const { error } = await member.rpc('save_claude_draft', { p_brand_id: brandId, p_base_caption: 'y', p_targets: targets(), p_post_id: postId! })
    expect(error?.message).toContain('not_a_draft')
  })

  it('alguien fuera del equipo no puede', async () => {
    const { error } = await outsider.rpc('save_claude_draft', { p_brand_id: brandId, p_base_caption: 'x', p_targets: targets() })
    expect(error).not.toBeNull()
  })
})

describe('move_draft', () => {
  it('cambia la fecha de un borrador', async () => {
    const { data: postId } = await member.rpc('save_post_draft', { p_brand_id: brandId, p_base_caption: 'x', p_targets: targets() })
    const { error } = await member.rpc('move_draft', { p_post_id: postId!, p_scheduled_at: '2030-05-01T16:00:00Z' })
    expect(error).toBeNull()
    const { data: post } = await admin.from('posts').select('scheduled_at').eq('id', postId!).single()
    expect(new Date(post!.scheduled_at!).toISOString()).toBe('2030-05-01T16:00:00.000Z')
  })

  it('no mueve algo programado', async () => {
    const { data: postId } = await member.rpc('save_post_draft', { p_brand_id: brandId, p_base_caption: 'x', p_targets: targets() })
    await admin.from('post_targets').update({ status: 'scheduled' } as never).eq('post_id', postId!)
    const { error } = await member.rpc('move_draft', { p_post_id: postId!, p_scheduled_at: '2030-05-01T16:00:00Z' })
    expect(error?.message).toContain('not_a_draft')
  })
})

describe('claude_actions', () => {
  it('cada quien registra sus acciones y el equipo las lee', async () => {
    const { error } = await member.from('claude_actions').insert({ tool: 'create_draft', brand_id: brandId, result: 'ok', args: { a: 1 } })
    expect(error).toBeNull()
    const { data } = await member.from('claude_actions').select('tool, user_email, result').eq('brand_id', brandId)
    expect(data?.[0]).toMatchObject({ tool: 'create_draft', result: 'ok' })
    expect(data?.[0].user_email).toMatch(/@example\.com$/)
  })

  it('no se puede registrar a nombre de otra persona ni lo lee alguien fuera del equipo', async () => {
    const { error } = await member.from('claude_actions').insert({ tool: 'x', result: 'ok', user_id: randomUUID() } as never)
    expect(error).not.toBeNull()
    const { data } = await outsider.from('claude_actions').select('id')
    expect(data ?? []).toEqual([])
  })
})
```

Run: `pnpm test:db` → FAIL (no existen la tabla ni las funciones).

- [ ] **Paso 2: Migración**

`supabase/migrations/20261123000001_claude_drafts.sql`:

```sql
-- Registro de lo que cambia Claude por el MCP. Sin llave hacia publicaciones: sobrevive a la papelera.
create table public.claude_actions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  user_email text not null default coalesce(auth.jwt() ->> 'email', ''),
  client_id text,
  tool text not null check (char_length(tool) between 1 and 80),
  brand_id uuid references public.brands (id) on delete set null,
  entity text check (char_length(entity) <= 200),
  args jsonb not null default '{}'::jsonb,
  result text not null check (result in ('ok', 'error', 'rejected')),
  error text check (char_length(error) <= 1000),
  created_at timestamptz not null default now()
);
create index claude_actions_created_idx on public.claude_actions (created_at desc);
alter table public.claude_actions enable row level security;
create policy claude_actions_team_read on public.claude_actions for select to authenticated using (public.is_team_member());
create policy claude_actions_own_insert on public.claude_actions for insert to authenticated
  with check (public.is_team_member() and user_id = auth.uid());
grant select on public.claude_actions to authenticated;
grant insert (client_id, tool, brand_id, entity, args, result, error) on public.claude_actions to authenticated;
grant all on public.claude_actions to service_role;

-- Borrador hecho o editado por Claude: el mismo guardado del panel, marcado como de Claude.
-- Al programarse quedará "por aprobar" salvo que la marca auto-apruebe.
create function public.save_claude_draft(
  p_brand_id uuid,
  p_base_caption text,
  p_targets jsonb,
  p_scheduled_at timestamptz default null,
  p_post_id uuid default null,
  p_title text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_post_id uuid;
begin
  perform public.require_team_member();
  if p_post_id is not null and exists (select 1 from public.post_targets where post_id = p_post_id and status <> 'draft') then
    raise exception 'not_a_draft' using errcode = 'P0001';
  end if;
  v_post_id := public.save_post_draft(p_brand_id, p_base_caption, p_targets, p_scheduled_at, p_post_id);
  update public.posts
    set source = 'claude', title = coalesce(nullif(trim(p_title), ''), title)
    where id = v_post_id;
  return v_post_id;
end $$;
revoke all on function public.save_claude_draft(uuid, text, jsonb, timestamptz, uuid, text) from public, anon;
grant execute on function public.save_claude_draft(uuid, text, jsonb, timestamptz, uuid, text) to authenticated, service_role;

-- Cambiar la fecha de un borrador (nada programado ni publicado).
create function public.move_draft(p_post_id uuid, p_scheduled_at timestamptz) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_team_member();
  perform 1 from public.posts where id = p_post_id for update;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.post_targets where post_id = p_post_id and status <> 'draft') then
    raise exception 'not_a_draft' using errcode = 'P0001';
  end if;
  update public.posts set scheduled_at = p_scheduled_at where id = p_post_id;
end $$;
revoke all on function public.move_draft(uuid, timestamptz) from public, anon;
grant execute on function public.move_draft(uuid, timestamptz) to authenticated, service_role;
```

- [ ] **Paso 3: Aplicar y generar tipos**

```bash
supabase migration up
pnpm db:types
pnpm test:db
```

Esperado: las pruebas nuevas pasan y las demás siguen pasando. Si `auth.jwt()` no existe en esta versión, usar `current_setting('request.jwt.claims', true)::jsonb ->> 'email'`.

- [ ] **Paso 4: Mensaje del error**

En `apps/web/src/lib/posts/errors.ts`, agregar a `MESSAGES`:

```ts
  not_a_draft: 'Solo se pueden cambiar borradores. Esta publicación ya está programada o publicada.',
```

- [ ] **Paso 5: Commit**

```bash
git add supabase/migrations/20261123000001_claude_drafts.sql packages/db/tests/claude-drafts.test.ts packages/db/src/types.ts apps/web/src/lib/posts/errors.ts
git commit -m "feat(db): registro de acciones de Claude y borradores marcados como de Claude

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 5: validación de borradores compartida entre panel y MCP

Hoy `checkSchedule` (en `apps/web/src/app/(app)/posts/actions.ts`) carga cuentas y biblioteca con el cliente de cookies y firma miniaturas que la validación no usa. Se extrae a funciones que reciben el cliente.

**Archivos:**
- Crear: `apps/web/src/lib/posts/data.ts`, `apps/web/src/lib/posts/operations.ts`, `apps/web/src/lib/posts/operations.test.ts`
- Modificar: `apps/web/src/lib/posts/queries.ts` (usa `toMediaMeta`), `apps/web/src/app/(app)/posts/actions.ts` (`checkSchedule` usa `checkDraft`)

- [ ] **Paso 1: `data.ts`**

```ts
import type { Db } from '@programador/db'
import type { Network } from '@programador/publishers/rules'
import type { EditorMediaMeta } from './validate'

export const MEDIA_META_COLUMNS =
  'id, kind, width, height, duration_sec, publish_mime, publish_size_bytes, video_codec, probed_at, probe_error, purged_at'

export interface MediaMetaRow {
  id: string
  kind: 'image' | 'video'
  width: number | null
  height: number | null
  duration_sec: number | string | null
  publish_mime: string | null
  publish_size_bytes: number | null
  video_codec: string | null
  probed_at: string | null
  probe_error: string | null
  purged_at: string | null
}

export type MediaMeta = EditorMediaMeta & { failed: boolean }

export function toMediaMeta(r: MediaMetaRow): MediaMeta {
  return {
    id: r.id,
    ready: Boolean(r.probed_at && r.publish_mime && !r.probe_error && !r.purged_at),
    purged: Boolean(r.purged_at),
    failed: Boolean(r.probe_error),
    kind: r.kind,
    mime: r.publish_mime ?? '',
    width: r.width ?? 0,
    height: r.height ?? 0,
    durationSec: r.duration_sec === null ? null : Number(r.duration_sec),
    sizeBytes: r.publish_size_bytes ?? 0,
    videoCodec: r.video_codec,
  }
}

export interface BrandRow { id: string; name: string; color: string; timezone: string; auto_approve_claude: boolean }

export async function brandWith(db: Db, brandId: string): Promise<BrandRow | null> {
  const { data, error } = await db.from('brands').select('id, name, color, timezone, auto_approve_claude').eq('id', brandId).maybeSingle()
  if (error) throw new Error(error.message)
  return data
}

/** id de cuenta → red, solo de la marca. */
export async function accountNetworks(db: Db, brandId: string): Promise<Map<string, Network>> {
  const { data, error } = await db.from('social_accounts').select('id, network').eq('brand_id', brandId)
  if (error) throw new Error(error.message)
  return new Map((data ?? []).map((a) => [a.id, a.network as Network]))
}

/** Metadatos de los archivos pedidos, solo de la marca y ya subidos, en el orden pedido; los que no existen se omiten. */
export async function mediaMetaWith(db: Db, brandId: string, ids: string[]): Promise<MediaMeta[]> {
  if (!ids.length) return []
  const { data, error } = await db.from('media_assets').select(MEDIA_META_COLUMNS).eq('brand_id', brandId).in('id', ids).not('uploaded_at', 'is', null)
  if (error) throw new Error(error.message)
  const byId = new Map((data as MediaMetaRow[] | null ?? []).map((r) => [r.id, toMediaMeta(r)]))
  return ids.map((id) => byId.get(id)).filter((m): m is MediaMeta => m !== undefined)
}
```

Si `EditorMediaMeta` (de `validate.ts`, que extiende `MediaMeta` de `@programador/publishers/rules`) tiene otros campos, copiar exactamente lo que arma hoy `toLibraryItems` en `queries.ts` (sin `name` ni `thumbUrl`).

- [ ] **Paso 2: `queries.ts` usa `toMediaMeta`**

En `apps/web/src/lib/posts/queries.ts`:
- `const MEDIA_COLUMNS = `${MEDIA_META_COLUMNS}, thumbnail_path, storage_path`` (import de `./data`).
- `interface MediaRow extends MediaMetaRow { thumbnail_path: string | null; storage_path: string }`.
- `toLibraryItems` devuelve `{ ...toMediaMeta(r), name: r.storage_path.split('/').pop() ?? r.id, thumbUrl: … }` (igual que hoy para `thumbUrl`).

Run: `pnpm --filter @programador/web typecheck && pnpm --filter @programador/web test` → sin cambios de comportamiento.

- [ ] **Paso 3: Prueba que falla de `checkDraft`**

`apps/web/src/lib/posts/operations.test.ts` — usa un `Db` falso que responde por tabla:

```ts
import { describe, expect, it } from 'vitest'
import type { Db } from '@programador/db'
import { checkDraft } from './operations'

function fakeDb(tables: Record<string, unknown[]>): Db {
  const query = (rows: unknown[]) => {
    const q = {
      select: () => q, eq: () => q, in: () => q, not: () => q,
      then: (resolve: (v: { data: unknown[]; error: null }) => void) => resolve({ data: rows, error: null }),
    }
    return q
  }
  return { from: (t: string) => query(tables[t] ?? []) } as unknown as Db
}

const image = { id: 'm1', kind: 'image', width: 1080, height: 1350, duration_sec: null, publish_mime: 'image/jpeg', publish_size_bytes: 1000, video_codec: null, probed_at: '2026-01-01', probe_error: null, purged_at: null }

describe('checkDraft', () => {
  it('pone el formato sugerido y devuelve los avisos por cuenta', async () => {
    const db = fakeDb({ social_accounts: [{ id: 'a1', network: 'instagram' }], media_assets: [image] })
    const result = await checkDraft(db, { brandId: 'b1', caption: 'Hola', mediaIds: ['m1'], targets: [{ accountId: 'a1' }] })
    expect(result).toMatchObject({ ok: true, targets: [{ accountId: 'a1', network: 'instagram', format: 'post', captionOverride: '' }] })
    if (result.ok) expect(Object.keys(result.issues)).toEqual(['a1'])
  })

  it('rechaza cuentas de otra marca, archivos que no existen y formatos que la red no acepta', async () => {
    const db = fakeDb({ social_accounts: [{ id: 'a1', network: 'instagram' }], media_assets: [image] })
    expect(await checkDraft(db, { brandId: 'b1', caption: '', mediaIds: [], targets: [{ accountId: 'otra' }] })).toEqual({ ok: false, error: 'Alguna cuenta no es de esta marca.' })
    expect(await checkDraft(db, { brandId: 'b1', caption: '', mediaIds: ['m9'], targets: [{ accountId: 'a1' }] })).toEqual({ ok: false, error: 'Algún archivo ya no existe en la biblioteca de la marca.' })
    expect(await checkDraft(db, { brandId: 'b1', caption: '', mediaIds: [], targets: [{ accountId: 'a1', format: 'short' }] })).toEqual({ ok: false, error: 'instagram no acepta el formato short.' })
  })
})
```

Run: `pnpm --filter @programador/web exec vitest run src/lib/posts/operations.test.ts` → FAIL.

- [ ] **Paso 4: `operations.ts`**

```ts
import type { Db, Json } from '@programador/db'
import { DEFAULT_TIKTOK_OPTIONS, FORMATS_BY_NETWORK, type Format, type Issue, type Network } from '@programador/publishers/rules'
import { dbErrorMessage } from './errors'
import { suggestFormat } from './formats'
import { accountNetworks, mediaMetaWith, type MediaMeta } from './data'
import { normalizeOverride, validatePost } from './validate'

export interface DraftTargetInput {
  accountId: string
  format?: Format
  captionOverride?: string
  /** Opciones guardadas del destino (TikTok, colaboradores, portada); al editar se conservan. */
  options?: Record<string, unknown>
}

export interface DraftInput {
  brandId: string
  caption: string
  mediaIds: string[]
  targets: DraftTargetInput[]
}

export interface CheckedTarget {
  accountId: string
  network: Network
  format: Format
  captionOverride: string
  options: Record<string, unknown>
}

export type CheckedDraft =
  | { ok: true; targets: CheckedTarget[]; media: MediaMeta[]; issues: Record<string, Issue[]> }
  | { ok: false; error: string }

/** Lo mismo que revisa el panel antes de programar, sin guardar nada. Los avisos no impiden guardar un borrador. */
export async function checkDraft(db: Db, input: DraftInput): Promise<CheckedDraft> {
  const [networks, media] = await Promise.all([accountNetworks(db, input.brandId), mediaMetaWith(db, input.brandId, input.mediaIds)])
  if (input.targets.some((t) => !networks.has(t.accountId))) return { ok: false, error: 'Alguna cuenta no es de esta marca.' }
  if (media.length !== input.mediaIds.length) return { ok: false, error: 'Algún archivo ya no existe en la biblioteca de la marca.' }
  const targets: CheckedTarget[] = []
  for (const t of input.targets) {
    const network = networks.get(t.accountId)!
    const format = t.format ?? suggestFormat(network, media)
    if (!FORMATS_BY_NETWORK[network].includes(format)) return { ok: false, error: `${network} no acepta el formato ${format}.` }
    targets.push({ accountId: t.accountId, network, format, captionOverride: normalizeOverride(t.captionOverride ?? ''), options: t.options ?? {} })
  }
  const issues = validatePost({ caption: input.caption, media, targets })
  return { ok: true, targets, media, issues }
}

export interface ClaudeDraftInput {
  brandId: string
  postId: string | null
  caption: string
  title: string | null
  scheduledAt: string | null
  mediaIds: string[]
  campaignId: string | null
}

export type SaveResult = { ok: true; postId: string; note: string | null } | { ok: false; error: string }

/** Guarda el borrador como de Claude. La campaña se liga aparte (igual que en el panel). */
export async function saveClaudeDraft(db: Db, input: ClaudeDraftInput, targets: CheckedTarget[]): Promise<SaveResult> {
  const { data: postId, error } = await db.rpc('save_claude_draft', {
    p_brand_id: input.brandId,
    p_base_caption: input.caption,
    p_targets: targets.map((t) => ({
      social_account_id: t.accountId,
      format: t.format,
      caption_override: t.captionOverride,
      options: (Object.keys(t.options).length ? t.options : { tiktok: { ...DEFAULT_TIKTOK_OPTIONS } }) as Json,
      media_ids: input.mediaIds,
    })) as Json,
    p_scheduled_at: input.scheduledAt ?? undefined,
    p_post_id: input.postId ?? undefined,
    p_title: input.title ?? undefined,
  })
  if (error || !postId) return { ok: false, error: dbErrorMessage(error) }
  if (input.campaignId !== null) {
    const { error: campaignError } = await db.rpc('set_post_campaign', { p_post_id: postId, p_campaign_id: input.campaignId || undefined })
    if (campaignError) return { ok: true, postId, note: 'Se guardó, pero no se pudo ligar a la campaña.' }
  }
  return { ok: true, postId, note: null }
}
```

Notas:
- `suggestFormat` recibe `{ kind }[]`; `MediaMeta` tiene `kind`.
- Si `DEFAULT_TIKTOK_OPTIONS` no es un objeto plano exportado así, usar `{ ...readTikTokOptions({}) }` como hace el panel.
- `campaignId: null` significa "no tocar"; `''` significa "quitar la campaña".

Run: la prueba del paso 3 → PASS.

- [ ] **Paso 5: El panel usa `checkDraft`**

En `apps/web/src/app/(app)/posts/actions.ts`, dentro de `checkSchedule`, reemplazar desde `const [accounts, library] = …` hasta antes del bloque de la portada por:

```ts
  const supabase = await createClient()
  const checked = await checkDraft(supabase, {
    brandId: brand.id,
    caption: input.caption,
    mediaIds: input.mediaIds,
    targets: input.targets.map((t) => ({ accountId: t.accountId, format: t.format, captionOverride: t.captionOverride })),
  })
  if (!checked.ok) return { ok: false, error: checked.error }
  if (Object.values(checked.issues).some((list) => list.some((i) => i.severity === 'error'))) {
    return { ok: false, error: 'Corrige los avisos en rojo antes de programar.', issues: checked.issues }
  }
```

Y el bloque de la portada usa `mediaMetaWith`:

```ts
  const cover = readCover({ instagram: { cover: input.cover } })
  if (cover?.kind === 'image') {
    const [image] = await mediaMetaWith(supabase, brand.id, [cover.mediaId])
    if (!image || image.kind !== 'image') return { ok: false, error: 'La imagen de portada ya no existe en la biblioteca de la marca.' }
    if (!image.ready) return { ok: false, error: 'La imagen de portada todavía se está procesando. Espera un momento.' }
  }
```

Quitar los imports que queden sin usar (`validatePost`, `loadAccounts`, `loadLibrary`, `Network` si ya no se usan). `mediaMetaWith` exige `uploaded_at`, igual que `loadLibrary` para la biblioteca.

Run: `pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint && pnpm --filter @programador/web test` → sin errores.

- [ ] **Paso 6: Probar el panel a mano (controlador)**

Con `programador-web` en el navegador integrado: abrir una publicación borrador con archivo y cuentas, "Programar" con fecha futura, y comprobar que programa; con un archivo que no cumple (por ejemplo, texto demasiado largo para TikTok) comprobar que muestra "Corrige los avisos en rojo…". Desprogramarla al final.

- [ ] **Paso 7: Commit**

```bash
git add apps/web/src/lib/posts "apps/web/src/app/(app)/posts/actions.ts"
git commit -m "refactor(web): validación de borradores compartida entre panel y MCP

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 6: consultas nuevas — pendientes, pautas, biblioteca y campañas

**Archivos:** `apps/web/src/lib/mcp/read.ts`, `apps/web/src/lib/mcp/format.ts`, `apps/web/src/lib/mcp/format.test.ts`, `apps/web/src/lib/mcp/server.ts`

- [ ] **Paso 1: Pruebas que fallan de los textos**

Agregar a `format.test.ts`:

```ts
import { formatCampaigns, formatMedia, formatPautas, formatPending } from './format'

describe('formatPending', () => {
  it('lista destinos por resolver y cuentas por reconectar', () => {
    expect(formatPending({
      targets: [{ postId: 'p1', brand: 'Freeby', timezone: TZ, title: null, caption: 'Promo', scheduled_at: '2026-11-22T18:30:00.000Z', network: 'tiktok', account: '@freeby', status: 'failed', last_error: 'Token vencido' }],
      accounts: [{ brand: 'SEAL', network: 'instagram', account: '@seal', status: 'needs_reconnect' }],
    })).toBe([
      'Pendientes (1)',
      '  · Freeby · Promo · tiktok @freeby: Falló (Token vencido) · 2026-11-22 12:30 · id p1',
      '',
      'Cuentas por reconectar (1)',
      '  · SEAL · instagram @seal',
    ].join('\n'))
  })
  it('sin pendientes', () => {
    expect(formatPending({ targets: [], accounts: [] })).toBe('No hay pendientes ni cuentas por reconectar.')
  })
})

describe('formatPautas', () => {
  it('muestra estado, fechas, gasto y campañas de Meta', () => {
    expect(formatPautas([{
      id: 'pa1', brand: 'Freeleads', name: 'Buen Fin', platform: 'meta', startsOn: '2026-11-13', endsOn: '2026-11-30', budget: 5000,
      cost: 1234.5, currency: 'MXN', running: true,
      campaigns: [{ name: 'BF Leads', status: 'ACTIVE', running: true }],
    }], [])).toBe([
      'Pautas (1)',
      '  · Freeleads · Buen Fin (meta) · 2026-11-13 al 2026-11-30 · activa · gasto 1,234.50 MXN de 5,000.00 · id pa1',
      '    campaña "BF Leads": activa (ACTIVE)',
    ].join('\n'))
  })
  it('incluye campañas de Meta sueltas cuando se buscó por nombre', () => {
    expect(formatPautas([], [{ name: 'Retargeting', status: 'PAUSED', running: false }])).toBe([
      'No hay pautas que coincidan.',
      '',
      'Campañas de Meta que coinciden (1)',
      '  · "Retargeting": pausada (PAUSED)',
    ].join('\n'))
  })
})

describe('formatMedia', () => {
  it('lista archivos con id, tipo, tamaño y si están listos', () => {
    expect(formatMedia('Freeby', [
      { id: 'm1', name: 'drop.mp4', kind: 'video', ready: true, failed: false, width: 1080, height: 1920, durationSec: 12.4, sizeBytes: 12_400_000, createdAt: '2026-11-20T18:00:00.000Z' },
      { id: 'm2', name: 'foto.jpg', kind: 'image', ready: false, failed: false, width: 0, height: 0, durationSec: null, sizeBytes: 0, createdAt: '2026-11-21T18:00:00.000Z' },
    ])).toBe([
      'Biblioteca de Freeby (2 archivos)',
      '  · drop.mp4 · video 1080×1920, 12 s · 12.4 MB · id m1',
      '  · foto.jpg · imagen · procesando · id m2',
    ].join('\n'))
  })
})

describe('formatCampaigns', () => {
  it('lista campañas con fechas y estado', () => {
    expect(formatCampaigns([{ id: 'c1', brand: 'SEAL', name: 'Melbourne', objective: 'Leads', startsOn: '2026-11-01', endsOn: '2026-11-30', status: 'active' }]))
      .toBe('Campañas (1)\n  · SEAL · Melbourne · 2026-11-01 al 2026-11-30 · activa · Leads · id c1')
  })
})
```

Run → FAIL.

- [ ] **Paso 2: Implementar los textos**

Agregar a `format.ts`:

```ts
export interface PendingTarget {
  postId: string
  brand: string
  timezone: string
  title: string | null
  caption: string
  scheduled_at: string | null
  network: string
  account: string
  status: TargetStatus
  last_error: string | null
}
export interface PendingAccount { brand: string; network: string; account: string; status: string }

export function formatPending(input: { targets: PendingTarget[]; accounts: PendingAccount[] }): string {
  if (!input.targets.length && !input.accounts.length) return 'No hay pendientes ni cuentas por reconectar.'
  const lines: string[] = []
  if (input.targets.length) {
    lines.push(`Pendientes (${input.targets.length})`)
    for (const t of input.targets) {
      const when = t.scheduled_at ? ` · ${localStamp(t.scheduled_at, t.timezone)}` : ''
      lines.push(`  · ${t.brand} · ${snippet(t)} · ${t.network} ${t.account}: ${targetState(t)}${when} · id ${t.postId}`)
    }
  }
  if (input.accounts.length) {
    if (lines.length) lines.push('')
    lines.push(`Cuentas por reconectar (${input.accounts.length})`)
    for (const a of input.accounts) lines.push(`  · ${a.brand} · ${a.network} ${a.account}`)
  }
  return lines.join('\n')
}

export interface MetaCampaign { name: string; status: string; running: boolean }
export interface PautaSummary {
  id: string
  brand: string
  name: string
  platform: string
  startsOn: string | null
  endsOn: string | null
  budget: number | null
  cost: number | null
  currency: string
  running: boolean | null
  campaigns: MetaCampaign[]
}

const money = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const running = (r: boolean | null) => (r === null ? 'sin campañas ligadas' : r ? 'activa' : 'pausada')

export function formatPautas(pautas: PautaSummary[], loose: MetaCampaign[]): string {
  const lines: string[] = pautas.length ? [`Pautas (${pautas.length})`] : ['No hay pautas que coincidan.']
  for (const p of pautas) {
    const dates = p.startsOn || p.endsOn ? ` · ${p.startsOn ?? '¿?'} al ${p.endsOn ?? '¿?'}` : ''
    const spend = p.cost === null ? '' : ` · gasto ${money(p.cost)} ${p.currency}${p.budget === null ? '' : ` de ${money(p.budget)}`}`
    lines.push(`  · ${p.brand} · ${p.name} (${p.platform})${dates} · ${running(p.running)}${spend} · id ${p.id}`)
    for (const c of p.campaigns) lines.push(`    campaña "${c.name}": ${running(c.running)} (${c.status})`)
  }
  if (loose.length) {
    lines.push('', `Campañas de Meta que coinciden (${loose.length})`)
    for (const c of loose) lines.push(`  · "${c.name}": ${running(c.running)} (${c.status})`)
  }
  return lines.join('\n')
}

export interface MediaSummary {
  id: string
  name: string
  kind: 'image' | 'video'
  ready: boolean
  failed: boolean
  width: number
  height: number
  durationSec: number | null
  sizeBytes: number
  createdAt: string
}

export function formatMedia(brand: string, items: MediaSummary[]): string {
  if (!items.length) return `No hay archivos que coincidan en la biblioteca de ${brand}.`
  const lines = [`Biblioteca de ${brand} (${items.length} ${items.length === 1 ? 'archivo' : 'archivos'})`]
  for (const m of items) {
    const kind = m.kind === 'video' ? 'video' : 'imagen'
    if (!m.ready) {
      lines.push(`  · ${m.name} · ${kind} · ${m.failed ? 'no se pudo procesar' : 'procesando'} · id ${m.id}`)
      continue
    }
    const size = `${(m.sizeBytes / 1_000_000).toFixed(1)} MB`
    const dims = `${m.width}×${m.height}${m.durationSec === null ? '' : `, ${Math.round(m.durationSec)} s`}`
    lines.push(`  · ${m.name} · ${kind} ${dims} · ${size} · id ${m.id}`)
  }
  return lines.join('\n')
}

const CAMPAIGN_STATUS: Record<string, string> = { planned: 'planeada', active: 'activa', finished: 'terminada' }
export interface CampaignSummary { id: string; brand: string; name: string; objective: string; startsOn: string; endsOn: string; status: string }

export function formatCampaigns(items: CampaignSummary[]): string {
  if (!items.length) return 'No hay campañas de contenido.'
  return [
    `Campañas (${items.length})`,
    ...items.map((c) => `  · ${c.brand} · ${c.name} · ${c.startsOn} al ${c.endsOn} · ${CAMPAIGN_STATUS[c.status] ?? c.status}${c.objective ? ` · ${c.objective}` : ''} · id ${c.id}`),
  ].join('\n')
}
```

Run → PASS.

- [ ] **Paso 3: Consultas**

Agregar a `read.ts` (import de `TEAM_TZ` ya existe; agregar `MEDIA_META_COLUMNS`, `toMediaMeta`, `MediaMetaRow` de `@/lib/posts/data` y los tipos nuevos de `./format`):

```ts
const ATTENTION = ['pending_approval', 'failed', 'needs_review', 'expired', 'paused'] as const

export async function readPending(db: Db): Promise<{ targets: PendingTarget[]; accounts: PendingAccount[] }> {
  type Row = {
    status: string
    last_error: string | null
    social_accounts: { network: string; display_name: string } | null
    posts: { id: string; title: string | null; base_caption: string; scheduled_at: string | null; brands: { name: string; timezone: string } | null } | null
  }
  const [{ data: targets, error }, { data: accounts, error: accError }] = await Promise.all([
    db.from('post_targets')
      .select('status, last_error, social_accounts(network, display_name), posts(id, title, base_caption, scheduled_at, brands(name, timezone))')
      .in('status', [...ATTENTION])
      .limit(100)
      .returns<Row[]>(),
    db.from('social_accounts').select('network, display_name, status, brands(name)').neq('status', 'active'),
  ])
  if (error) throw new Error(error.message)
  if (accError) throw new Error(accError.message)
  return {
    targets: (targets ?? [])
      .filter((t) => t.posts)
      .map((t) => ({
        postId: t.posts!.id,
        brand: t.posts!.brands?.name ?? '?',
        timezone: t.posts!.brands?.timezone ?? TEAM_TZ,
        title: t.posts!.title,
        caption: t.posts!.base_caption,
        scheduled_at: t.posts!.scheduled_at,
        network: t.social_accounts?.network ?? '?',
        account: t.social_accounts?.display_name ?? '?',
        status: t.status as TargetStatus,
        last_error: t.last_error,
      }))
      .sort((a, b) => (a.scheduled_at ?? '').localeCompare(b.scheduled_at ?? '')),
    accounts: (accounts ?? []).map((a) => ({
      brand: (a.brands as { name: string } | null)?.name ?? '?',
      network: a.network,
      account: a.display_name,
      status: a.status,
    })),
  }
}

export async function readPautas(db: Db, opts: { brandId?: string; search?: string }): Promise<{ pautas: PautaSummary[]; loose: MetaCampaign[] }> {
  let query = db.from('pautas').select('id, name, platform, starts_on, ends_on, budget, brands(name)').eq('cancelled', false)
    .order('starts_on', { ascending: false, nullsFirst: false }).limit(50)
  if (opts.brandId) query = query.eq('brand_id', opts.brandId)
  const { data: rows, error } = await query
  if (error) throw new Error(error.message)
  const ids = (rows ?? []).map((r) => r.id)
  const [{ data: costs, error: costError }, { data: links, error: linkError }] = await Promise.all([
    ids.length ? db.from('pauta_costs').select('pauta_id, cost, currency, running').in('pauta_id', ids) : Promise.resolve({ data: [], error: null }),
    ids.length ? db.from('pauta_campaigns').select('pauta_id, ad_account_external_id, campaign_id').in('pauta_id', ids) : Promise.resolve({ data: [], error: null }),
  ])
  if (costError) throw new Error(costError.message)
  if (linkError) throw new Error(linkError.message)
  const campaignIds = [...new Set((links ?? []).map((l) => l.campaign_id))]
  const { data: states, error: stateError } = campaignIds.length
    ? await db.from('ad_campaign_state').select('ad_account_external_id, campaign_id, name, effective_status, running').in('campaign_id', campaignIds)
    : { data: [], error: null }
  if (stateError) throw new Error(stateError.message)
  const stateOf = new Map((states ?? []).map((s) => [`${s.ad_account_external_id}:${s.campaign_id}`, s]))
  const costOf = new Map((costs ?? []).map((c) => [c.pauta_id, c]))
  const term = opts.search?.trim().toLowerCase() ?? ''

  const pautas: PautaSummary[] = (rows ?? []).map((r) => {
    const c = costOf.get(r.id)
    const campaigns = (links ?? [])
      .filter((l) => l.pauta_id === r.id)
      .map((l) => stateOf.get(`${l.ad_account_external_id}:${l.campaign_id}`))
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .map((s) => ({ name: s.name || s.campaign_id, status: s.effective_status, running: s.running }))
    return {
      id: r.id,
      brand: (r.brands as { name: string } | null)?.name ?? '',
      name: r.name,
      platform: r.platform,
      startsOn: r.starts_on,
      endsOn: r.ends_on,
      budget: r.budget === null ? null : Number(r.budget),
      cost: c?.cost === null || c?.cost === undefined ? null : Number(c.cost),
      currency: c?.currency ?? 'MXN',
      running: c?.running ?? null,
      campaigns,
    }
  }).filter((p) => !term || p.name.toLowerCase().includes(term) || p.campaigns.some((c) => c.name.toLowerCase().includes(term)))

  let loose: MetaCampaign[] = []
  if (term) {
    const linked = new Set((links ?? []).map((l) => `${l.ad_account_external_id}:${l.campaign_id}`))
    const { data: found, error: foundError } = await db.from('ad_campaign_state')
      .select('ad_account_external_id, campaign_id, name, effective_status, running').ilike('name', `%${term}%`).limit(20)
    if (foundError) throw new Error(foundError.message)
    loose = (found ?? [])
      .filter((s) => !linked.has(`${s.ad_account_external_id}:${s.campaign_id}`))
      .map((s) => ({ name: s.name || s.campaign_id, status: s.effective_status, running: s.running }))
  }
  return { pautas, loose }
}

export async function readMedia(db: Db, opts: { brandId: string; search?: string }): Promise<MediaSummary[]> {
  let query = db.from('media_assets').select(`${MEDIA_META_COLUMNS}, storage_path, created_at`)
    .eq('brand_id', opts.brandId).not('uploaded_at', 'is', null).is('purged_at', null)
    .order('created_at', { ascending: false }).limit(30)
  if (opts.search?.trim()) query = query.ilike('storage_path', `%${opts.search.trim().toLowerCase().replace(/[%_]/g, '')}%`)
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return ((data ?? []) as (MediaMetaRow & { storage_path: string; created_at: string })[]).map((r) => {
    const m = toMediaMeta(r)
    return {
      id: r.id, name: r.storage_path.split('/').pop() ?? r.id, kind: m.kind, ready: m.ready, failed: m.failed,
      width: m.width, height: m.height, durationSec: m.durationSec, sizeBytes: m.sizeBytes, createdAt: r.created_at,
    }
  })
}

export async function readCampaigns(db: Db, brandId?: string): Promise<CampaignSummary[]> {
  let query = db.from('campaigns').select('id, name, objective, starts_on, ends_on, status, brands(name)').order('starts_on', { ascending: false }).limit(50)
  if (brandId) query = query.eq('brand_id', brandId)
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return (data ?? []).map((c) => ({
    id: c.id, brand: (c.brands as { name: string } | null)?.name ?? '', name: c.name, objective: c.objective,
    startsOn: c.starts_on, endsOn: c.ends_on, status: c.status,
  }))
}
```

Notas: si el tipo inferido de un embebido choca, usar `.returns<…>()` como en `readAgenda`. `ilike` con el texto de la persona: se quitan `%` y `_` para que no actúen como comodines. En `readPautas` también conviene limpiar `term` igual antes del `ilike`.

- [ ] **Paso 4: Registrar las herramientas**

En `server.ts`, dentro de `buildServer`, después de `get_post`:

```ts
  server.registerTool(
    'list_pending',
    {
      title: 'Pendientes',
      description: 'Lo que necesita atención: publicaciones por aprobar, fallidas, por revisar, vencidas o pausadas, y cuentas por reconectar.',
      annotations: { readOnlyHint: true },
    },
    () => safe(async () => formatPending(await readPending(db))),
  )

  server.registerTool(
    'get_pautas',
    {
      title: 'Pautas y anuncios',
      description: 'Pautas con fechas, gasto y si sus campañas de Meta están activas o pausadas. Con "search" busca por nombre de pauta o de campaña (también campañas de Meta sin pauta). Úsala para "¿ya está activa tal campaña?".',
      inputSchema: {
        brand_id: z.uuid().optional().describe('Solo esta marca.'),
        search: z.string().max(80).optional().describe('Texto del nombre de la pauta o de la campaña.'),
      },
      annotations: { readOnlyHint: true },
    },
    ({ brand_id, search }) => safe(async () => {
      const { pautas, loose } = await readPautas(db, { brandId: brand_id, search })
      return formatPautas(pautas, loose)
    }),
  )

  server.registerTool(
    'search_media',
    {
      title: 'Biblioteca de archivos',
      description: 'Archivos de la biblioteca de una marca (lo más reciente primero), con id para usarlos en un borrador, tipo, medidas y si ya están listos.',
      inputSchema: {
        brand_id: z.uuid().describe('Marca (id de list_brands).'),
        search: z.string().max(80).optional().describe('Parte del nombre del archivo.'),
      },
      annotations: { readOnlyHint: true },
    },
    ({ brand_id, search }) => safe(async () => {
      const brand = await brandWith(db, brand_id)
      if (!brand) return 'Marca no encontrada.'
      return formatMedia(brand.name, await readMedia(db, { brandId: brand_id, search }))
    }),
  )

  server.registerTool(
    'list_campaigns',
    {
      title: 'Campañas de contenido',
      description: 'Campañas de contenido del Planner (no son anuncios) con fechas, estado y objetivo; su id sirve para ligar un borrador.',
      inputSchema: { brand_id: z.uuid().optional().describe('Solo esta marca.') },
      annotations: { readOnlyHint: true },
    },
    ({ brand_id }) => safe(async () => formatCampaigns(await readCampaigns(db, brand_id))),
  )
```

Imports: `brandWith` de `@/lib/posts/data`; los `format*` y `read*` nuevos.

- [ ] **Paso 5: Correr y commit**

Run: `pnpm --filter @programador/web typecheck && pnpm --filter @programador/web test` → sin errores.

```bash
git add apps/web/src/lib/mcp
git commit -m "feat(web): MCP con pendientes, pautas, biblioteca y campañas

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 7: borradores desde Claude y registro de actividad

**Archivos:**
- Crear: `apps/web/src/lib/mcp/audit.ts`, `apps/web/src/lib/mcp/audit.test.ts`
- Modificar: `apps/web/src/lib/mcp/server.ts`, `apps/web/src/lib/mcp/handler.ts`, `apps/web/src/lib/mcp/format.ts` (+ test), `apps/web/src/lib/mcp/read.ts`

- [ ] **Paso 1: Prueba que falla de `sanitizeArgs` y `formatIssues`**

`apps/web/src/lib/mcp/audit.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { sanitizeArgs } from './audit'

describe('sanitizeArgs', () => {
  it('deja los enlaces sin query y recorta textos largos', () => {
    expect(sanitizeArgs({ url: 'https://drive.google.com/file/d/abc/view?usp=sharing&token=x', caption: 'a'.repeat(600), n: 1 })).toEqual({
      url: 'https://drive.google.com/file/d/abc/view',
      caption: `${'a'.repeat(500)}…`,
      n: 1,
    })
  })
})
```

En `format.test.ts`:

```ts
import { formatIssues } from './format'

describe('formatIssues', () => {
  it('agrupa avisos por cuenta y separa los que impiden programar', () => {
    expect(formatIssues({ a1: [{ severity: 'error', code: 'x', message: 'Falta archivo' }, { severity: 'warning', code: 'y', message: 'Texto largo' }] }, new Map([['a1', 'instagram @freeby']])))
      .toBe('Avisos:\n  · instagram @freeby: ✗ Falta archivo; ⚠ Texto largo\nLos marcados con ✗ hay que corregirlos antes de programar.')
    expect(formatIssues({ a1: [] }, new Map())).toBe('Sin avisos: listo para programar cuando quieras.')
  })
})
```

Run → FAIL. (Si `Issue.severity` usa otros valores que `'error' | 'warning'`, ajustar la prueba a los reales en `packages/publishers/src/rules.ts`.)

- [ ] **Paso 2: `audit.ts`**

```ts
import type { Db, Json } from '@programador/db'

export type ActionResult = 'ok' | 'error' | 'rejected'

/** Lo que se guarda de los argumentos: enlaces sin query (pueden traer llaves) y textos recortados. */
export function sanitizeArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(args)) {
    if (typeof v === 'string' && /^https?:\/\//.test(v)) {
      try {
        const u = new URL(v)
        out[k] = `${u.origin}${u.pathname}`
      } catch {
        out[k] = '(enlace inválido)'
      }
    } else if (typeof v === 'string' && v.length > 500) {
      out[k] = `${v.slice(0, 500)}…`
    } else {
      out[k] = v
    }
  }
  return out
}

/** Registra una acción de Claude. Si el registro falla no se tumba la acción: solo se deja en el log del servidor. */
export async function logAction(
  db: Db,
  entry: { clientId: string; tool: string; brandId?: string | null; entity?: string | null; args: Record<string, unknown>; result: ActionResult; error?: string | null },
): Promise<void> {
  const { error } = await db.from('claude_actions').insert({
    client_id: entry.clientId,
    tool: entry.tool,
    brand_id: entry.brandId ?? null,
    entity: entry.entity ?? null,
    args: sanitizeArgs(entry.args) as Json,
    result: entry.result,
    error: entry.error ? entry.error.slice(0, 1000) : null,
  })
  if (error) console.error('[mcp] no se registró la acción', entry.tool, error.message)
}
```

- [ ] **Paso 3: Textos de avisos y del resultado**

En `format.ts` (import `type Issue` de `@programador/publishers/rules`):

```ts
export function formatIssues(issues: Record<string, Issue[]>, labels: Map<string, string>): string {
  const withIssues = Object.entries(issues).filter(([, list]) => list.length)
  if (!withIssues.length) return 'Sin avisos: listo para programar cuando quieras.'
  const lines = ['Avisos:']
  for (const [accountId, list] of withIssues) {
    lines.push(`  · ${labels.get(accountId) ?? accountId}: ${list.map((i) => `${i.severity === 'error' ? '✗' : '⚠'} ${i.message}`).join('; ')}`)
  }
  if (withIssues.some(([, list]) => list.some((i) => i.severity === 'error'))) lines.push('Los marcados con ✗ hay que corregirlos antes de programar.')
  return lines.join('\n')
}
```

Run las dos pruebas del paso 1 → PASS.

- [ ] **Paso 4: Lectura de un borrador existente para editarlo**

En `read.ts`:

```ts
export interface DraftState {
  brandId: string
  caption: string
  title: string | null
  scheduledAt: string | null
  campaignId: string | null
  editable: boolean
  mediaIds: string[]
  targets: { accountId: string; format: Format; captionOverride: string; options: Record<string, unknown> }[]
}

export async function readDraftState(db: Db, postId: string): Promise<DraftState | null> {
  type Row = {
    brand_id: string; base_caption: string; title: string | null; scheduled_at: string | null; campaign_id: string | null
    post_targets: { social_account_id: string; format: Format; caption_override: string | null; options: Record<string, unknown> | null; status: string
      post_target_media: { media_asset_id: string; position: number }[] }[]
  }
  const { data, error } = await db.from('posts')
    .select('brand_id, base_caption, title, scheduled_at, campaign_id, post_targets(social_account_id, format, caption_override, options, status, post_target_media(media_asset_id, position))')
    .eq('id', postId).returns<Row[]>().maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  const first = data.post_targets[0]
  return {
    brandId: data.brand_id,
    caption: data.base_caption,
    title: data.title,
    scheduledAt: data.scheduled_at,
    campaignId: data.campaign_id,
    editable: data.post_targets.every((t) => t.status === 'draft'),
    // El panel usa los mismos archivos en todos los destinos.
    mediaIds: first ? [...first.post_target_media].sort((a, b) => a.position - b.position).map((m) => m.media_asset_id) : [],
    targets: data.post_targets.map((t) => ({ accountId: t.social_account_id, format: t.format, captionOverride: t.caption_override ?? '', options: t.options ?? {} })),
  }
}
```

(`Format` de `@programador/publishers/rules`. Si `posts.campaign_id` no existe con ese nombre, revisar `set_post_campaign` en las migraciones y usar la columna real.)

- [ ] **Paso 5: Contexto en el servidor y herramientas de borrador**

`buildServer` cambia de firma. En `server.ts`:

```ts
import type { McpAuth } from './auth'
import type { McpDeps } from './handler'

export function buildServer(auth: McpAuth, deps: McpDeps = {}): McpServer {
  const { db } = auth
  // …herramientas existentes sin cambios…
```

Y en `handler.ts`: `const server = buildServer(auth, deps)`.

Agregar al final de `buildServer` (antes de `return server`). Imports: `brandWith`, `accountNetworks` de `@/lib/posts/data`; `checkDraft`, `saveClaudeDraft` de `@/lib/posts/operations`; `logAction` de `./audit`; `formatIssues` de `./format`; `readDraftState` de `./read`; `brandLocalToUtc`, `utcToBrandLocal` de `@/lib/time`; `FORMATS_BY_NETWORK` no hace falta (lo revisa `checkDraft`).

```ts
  const FORMAT = z.enum(['post', 'carousel', 'reel', 'story', 'video', 'short', 'photo_carousel'])
  const LOCAL_DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Usa YYYY-MM-DDTHH:mm en la hora de la marca.')
  const TARGETS = z.array(z.object({
    account_id: z.uuid().describe('Cuenta (de list_brands).'),
    format: FORMAT.optional().describe('Formato; si falta, se elige según los archivos.'),
    caption_override: z.string().max(5000).optional().describe('Texto propio para esta red; vacío usa el texto base.'),
  })).min(1).max(10)

  /** Ejecuta una acción que cambia algo y la registra (ok, rechazada o error). */
  async function act(tool: string, args: Record<string, unknown>, run: () => Promise<{ text: string; brandId?: string | null; entity?: string | null; rejected?: string }>) {
    try {
      const r = await run()
      await logAction(db, { clientId: auth.clientId, tool, brandId: r.brandId, entity: r.entity, args, result: r.rejected ? 'rejected' : 'ok', error: r.rejected ?? null })
      return text(r.text)
    } catch (err) {
      console.error('[mcp]', tool, err)
      await logAction(db, { clientId: auth.clientId, tool, args, result: 'error', error: err instanceof Error ? err.message : String(err) })
      return { ...text('No se pudo completar en el Planner. Intenta de nuevo en un momento.'), isError: true }
    }
  }

  async function accountLabels(brandId: string): Promise<Map<string, string>> {
    const { data } = await db.from('social_accounts').select('id, network, display_name').eq('brand_id', brandId)
    return new Map((data ?? []).map((a) => [a.id, `${a.network} ${a.display_name}`]))
  }

  server.registerTool(
    'create_draft',
    {
      title: 'Crear borrador',
      description: 'Crea un borrador (no se publica ni se programa). Devuelve su id y los avisos de cada red. Los archivos deben estar ya en la biblioteca (search_media o import_media_from_url).',
      inputSchema: {
        brand_id: z.uuid(),
        caption: z.string().max(5000).describe('Texto base.'),
        title: z.string().max(200).optional().describe('Nombre corto para reconocerlo en el calendario.'),
        targets: TARGETS,
        media_ids: z.array(z.uuid()).max(20).optional().describe('Archivos en orden (ids de search_media).'),
        date: LOCAL_DATE.optional().describe('Fecha y hora tentativas, en la zona de la marca.'),
        campaign_id: z.uuid().optional().describe('Campaña de contenido (list_campaigns).'),
      },
    },
    (args) => act('create_draft', args, async () => {
      const brand = await brandWith(db, args.brand_id)
      if (!brand) return { text: 'Marca no encontrada.', rejected: 'brand_not_found' }
      const mediaIds = args.media_ids ?? []
      const checked = await checkDraft(db, {
        brandId: brand.id, caption: args.caption, mediaIds,
        targets: args.targets.map((t) => ({ accountId: t.account_id, format: t.format, captionOverride: t.caption_override })),
      })
      if (!checked.ok) return { text: checked.error, brandId: brand.id, rejected: checked.error }
      const saved = await saveClaudeDraft(db, {
        brandId: brand.id, postId: null, caption: args.caption, title: args.title ?? null,
        scheduledAt: args.date ? brandLocalToUtc(args.date, brand.timezone) : null, mediaIds, campaignId: args.campaign_id ?? null,
      }, checked.targets)
      if (!saved.ok) return { text: saved.error, brandId: brand.id, rejected: saved.error }
      const labels = await accountLabels(brand.id)
      const formats = checked.targets.map((t) => `${labels.get(t.accountId) ?? t.network} (${t.format})`).join(', ')
      return {
        brandId: brand.id,
        entity: saved.postId,
        text: [
          `Borrador creado en ${brand.name} · id ${saved.postId}`,
          `Redes: ${formats}`,
          args.date ? `Fecha tentativa: ${args.date} (${brand.timezone})` : 'Sin fecha.',
          formatIssues(checked.issues, labels),
          saved.note ?? '',
          'Para que salga hay que programarlo desde el panel (todavía no se puede desde Claude).',
        ].filter(Boolean).join('\n'),
      }
    }),
  )

  server.registerTool(
    'update_draft',
    {
      title: 'Editar borrador',
      description: 'Cambia un borrador. Solo se mandan los campos a cambiar; lo demás se conserva (incluidas opciones de cada red). No sirve para algo programado o publicado.',
      inputSchema: {
        post_id: z.uuid(),
        caption: z.string().max(5000).optional(),
        title: z.string().max(200).optional(),
        targets: TARGETS.optional().describe('Reemplaza las redes; las que se mantienen conservan sus opciones.'),
        media_ids: z.array(z.uuid()).max(20).optional(),
        date: LOCAL_DATE.nullable().optional().describe('Nueva fecha tentativa; null la quita.'),
        campaign_id: z.uuid().nullable().optional().describe('null quita la campaña.'),
      },
    },
    (args) => act('update_draft', args, async () => {
      const state = await readDraftState(db, args.post_id)
      if (!state) return { text: 'La publicación no existe o no es visible para tu cuenta.', rejected: 'post_not_found' }
      if (!state.editable) return { text: 'Solo se pueden cambiar borradores. Esta publicación ya está programada o publicada.', brandId: state.brandId, entity: args.post_id, rejected: 'not_a_draft' }
      const brand = await brandWith(db, state.brandId)
      if (!brand) return { text: 'Marca no encontrada.', rejected: 'brand_not_found' }
      const previous = new Map(state.targets.map((t) => [t.accountId, t]))
      const targets = args.targets
        ? args.targets.map((t) => ({ accountId: t.account_id, format: t.format ?? previous.get(t.account_id)?.format, captionOverride: t.caption_override ?? previous.get(t.account_id)?.captionOverride, options: previous.get(t.account_id)?.options }))
        : state.targets
      const caption = args.caption ?? state.caption
      const mediaIds = args.media_ids ?? state.mediaIds
      const checked = await checkDraft(db, { brandId: brand.id, caption, mediaIds, targets })
      if (!checked.ok) return { text: checked.error, brandId: brand.id, entity: args.post_id, rejected: checked.error }
      const scheduledAt = args.date === undefined ? state.scheduledAt : args.date === null ? null : brandLocalToUtc(args.date, brand.timezone)
      const saved = await saveClaudeDraft(db, {
        brandId: brand.id, postId: args.post_id, caption, title: args.title ?? null, scheduledAt, mediaIds,
        campaignId: args.campaign_id === undefined ? null : (args.campaign_id ?? ''),
      }, checked.targets)
      if (!saved.ok) return { text: saved.error, brandId: brand.id, entity: args.post_id, rejected: saved.error }
      return {
        brandId: brand.id,
        entity: args.post_id,
        text: [`Borrador actualizado · id ${args.post_id}`, formatIssues(checked.issues, await accountLabels(brand.id)), saved.note ?? ''].filter(Boolean).join('\n'),
      }
    }),
  )

  server.registerTool(
    'move_draft',
    {
      title: 'Mover borrador',
      description: 'Cambia la fecha tentativa de un borrador (hora de la marca). No sirve para algo programado.',
      inputSchema: { post_id: z.uuid(), date: LOCAL_DATE.nullable().describe('Nueva fecha; null la quita.') },
    },
    (args) => act('move_draft', args, async () => {
      const state = await readDraftState(db, args.post_id)
      if (!state) return { text: 'La publicación no existe o no es visible para tu cuenta.', rejected: 'post_not_found' }
      const brand = await brandWith(db, state.brandId)
      if (!brand) return { text: 'Marca no encontrada.', rejected: 'brand_not_found' }
      const scheduledAt = args.date === null ? null : brandLocalToUtc(args.date, brand.timezone)
      if (scheduledAt && Date.parse(scheduledAt) <= Date.now()) return { text: 'La fecha ya pasó.', brandId: brand.id, entity: args.post_id, rejected: 'past' }
      const { error } = await db.rpc('move_draft', { p_post_id: args.post_id, p_scheduled_at: scheduledAt as string })
      if (error) return { text: dbErrorMessage(error), brandId: brand.id, entity: args.post_id, rejected: dbErrorMessage(error) }
      return { brandId: brand.id, entity: args.post_id, text: scheduledAt ? `Borrador movido al ${utcToBrandLocal(scheduledAt, brand.timezone).replace('T', ' ')} (${brand.timezone}).` : 'Se quitó la fecha del borrador.' }
    }),
  )
```

Notas:
- `campaign_id` en `update_draft`: `undefined` → `campaignId: null` (no tocar); `null` → `''` (quitar); un id → ligarlo. Coincide con `saveClaudeDraft`.
- `title` en `update_draft`: si no viene, `save_claude_draft` conserva el título (`coalesce`).
- Si `move_draft` no acepta `null` en `p_scheduled_at` en los tipos generados, ajustar el tipo con `as unknown as string` y una nota.
- `dbErrorMessage` de `@/lib/posts/errors`.

- [ ] **Paso 6: Correr y commit**

Run: `pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint && pnpm --filter @programador/web test` → sin errores.

```bash
git add apps/web/src/lib/mcp
git commit -m "feat(web): Claude crea, edita y mueve borradores; queda registro de cada acción

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 8: traer archivos desde un enlace

Desde el celular Claude no puede mandar archivos al Planner, pero sí un enlace (Drive compartido, Dropbox, una URL pública). El servidor lo descarga y lo sube a R2 por partes, sin pasar todo por memoria.

**Archivos:**
- Modificar: `packages/storage/src/r2.ts`, `packages/storage/tests/r2.test.ts`
- Crear: `apps/web/src/lib/media/import-url.ts`, `apps/web/src/lib/media/import-url.test.ts`

- [ ] **Paso 1: `uploadPart` en el almacenamiento (prueba primero)**

En `packages/storage/tests/r2.test.ts` (importar `UploadPartCommand`):

```ts
  it('sube una parte y devuelve su ETag', async () => {
    s3.on(UploadPartCommand).resolves({ ETag: '"e1"' })
    await expect(storage.uploadPart('b/a/v.mp4', 'UP1', 1, new Uint8Array([1, 2]))).resolves.toEqual({ partNumber: 1, etag: '"e1"' })
    expect(s3.commandCalls(UploadPartCommand)[0].args[0].input).toMatchObject({ Bucket: 'medios', Key: 'b/a/v.mp4', UploadId: 'UP1', PartNumber: 1 })
  })
```

Run: `pnpm --filter @programador/storage test` → FAIL.

En `packages/storage/src/r2.ts`, dentro del objeto que devuelve `createStorage`:

```ts
    /** Sube una parte desde el servidor (para importar por enlace). */
    async uploadPart(key: string, uploadId: string, partNumber: number, body: Uint8Array): Promise<UploadedPart> {
      const res = await client.send(new UploadPartCommand({ Bucket, Key: key, UploadId: uploadId, PartNumber: partNumber, Body: body }))
      if (!res.ETag) throw new Error('R2 no devolvió ETag')
      return { partNumber, etag: res.ETag }
    },
```

Run → PASS.

- [ ] **Paso 2: Pruebas que fallan de la importación**

`apps/web/src/lib/media/import-url.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import { importMediaFromUrl, isPrivateAddress, shareToDirectUrl } from './import-url'

describe('shareToDirectUrl', () => {
  it('convierte enlaces de Drive y Dropbox a descarga directa', () => {
    expect(shareToDirectUrl('https://drive.google.com/file/d/ABC123/view?usp=sharing')).toBe('https://drive.usercontent.google.com/download?id=ABC123&export=download&confirm=t')
    expect(shareToDirectUrl('https://drive.google.com/open?id=ABC123')).toBe('https://drive.usercontent.google.com/download?id=ABC123&export=download&confirm=t')
    expect(shareToDirectUrl('https://www.dropbox.com/s/xyz/video.mp4?dl=0')).toBe('https://www.dropbox.com/s/xyz/video.mp4?dl=1')
    expect(shareToDirectUrl('https://cdn.example.com/a.jpg')).toBe('https://cdn.example.com/a.jpg')
  })
})

describe('isPrivateAddress', () => {
  it('detecta direcciones internas', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1']) {
      expect(isPrivateAddress(ip), ip).toBe(true)
    }
    for (const ip of ['8.8.8.8', '142.250.72.14', '2607:f8b0:4005:80b::200e']) expect(isPrivateAddress(ip), ip).toBe(false)
  })
})

function fakeStorage() {
  return {
    startMultipart: vi.fn(async () => 'UP1'),
    uploadPart: vi.fn(async (_k: string, _u: string, partNumber: number) => ({ partNumber, etag: `e${partNumber}` })),
    completeMultipart: vi.fn(async () => undefined),
    abortMultipart: vi.fn(async () => undefined),
    head: vi.fn(async () => ({ size: 5, contentType: 'image/jpeg' })),
    remove: vi.fn(async () => undefined),
  }
}
const fakeService = (error: unknown = null) => {
  const insert = vi.fn(async () => ({ error }))
  return { db: { from: () => ({ insert }) } as unknown as Db, insert }
}
const publicDns = async () => [{ address: '93.184.216.34', family: 4 }]
const bodyOf = (bytes: number[]) => new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new Uint8Array(bytes)); c.close() } })

describe('importMediaFromUrl', () => {
  it('descarga, sube y registra el archivo', async () => {
    const storage = fakeStorage()
    const service = fakeService()
    const fetchImpl = vi.fn(async () => new Response(bodyOf([1, 2, 3, 4, 5]), { status: 200, headers: { 'content-type': 'image/jpeg', 'content-disposition': 'attachment; filename="Foto Drop.JPG"' } }))
    const result = await importMediaFromUrl(
      { storage, service: service.db, fetchImpl, resolve: publicDns },
      { brandId: 'b1', url: 'https://cdn.example.com/x' },
    )
    expect(result).toMatchObject({ ok: true, kind: 'image', name: 'foto-drop.jpg', sizeBytes: 5 })
    expect(storage.completeMultipart).toHaveBeenCalledOnce()
    expect(service.insert).toHaveBeenCalledWith(expect.objectContaining({ brand_id: 'b1', kind: 'image', mime: 'image/jpeg', size_bytes: 5 }))
  })

  it('rechaza http, direcciones internas y redirecciones hacia ellas', async () => {
    const deps = { storage: fakeStorage(), service: fakeService().db, resolve: async () => [{ address: '10.0.0.5', family: 4 }], fetchImpl: vi.fn() }
    expect(await importMediaFromUrl(deps, { brandId: 'b1', url: 'http://cdn.example.com/a.jpg' })).toEqual({ ok: false, error: 'El enlace debe empezar con https://.' })
    expect(await importMediaFromUrl(deps, { brandId: 'b1', url: 'https://interno.example.com/a.jpg' })).toEqual({ ok: false, error: 'Ese enlace apunta a una dirección interna; no se puede usar.' })
    expect(deps.fetchImpl).not.toHaveBeenCalled()

    const redirecting = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://169.254.169.254/latest' } }))
    expect(await importMediaFromUrl({ ...deps, resolve: publicDns, fetchImpl: redirecting }, { brandId: 'b1', url: 'https://cdn.example.com/a.jpg' }))
      .toEqual({ ok: false, error: 'Ese enlace apunta a una dirección interna; no se puede usar.' })
  })

  it('explica cuando Drive devuelve una página en lugar del archivo', async () => {
    const fetchImpl = vi.fn(async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } }))
    expect(await importMediaFromUrl({ storage: fakeStorage(), service: fakeService().db, fetchImpl, resolve: publicDns }, { brandId: 'b1', url: 'https://drive.google.com/file/d/A/view' }))
      .toEqual({ ok: false, error: 'El enlace no lleva directo al archivo. Si es de Drive, compártelo como "Cualquier persona con el enlace".' })
  })

  it('aborta si el archivo es demasiado grande', async () => {
    const storage = fakeStorage()
    const fetchImpl = vi.fn(async () => new Response(bodyOf([1, 2, 3]), { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': String(400 * 1024 ** 2) } }))
    expect(await importMediaFromUrl({ storage, service: fakeService().db, fetchImpl, resolve: publicDns }, { brandId: 'b1', url: 'https://cdn.example.com/v.mp4' }))
      .toEqual({ ok: false, error: 'El archivo pesa más de 300 MB; súbelo desde el panel.' })
    expect(storage.startMultipart).not.toHaveBeenCalled()
  })
})
```

Run: `pnpm --filter @programador/web exec vitest run src/lib/media/import-url.test.ts` → FAIL.

- [ ] **Paso 3: Implementar `import-url.ts`**

```ts
import { randomUUID } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import type { Db } from '@programador/db'
import { PART_SIZE } from '@programador/storage/parts'
import type { Storage } from '@programador/storage'
import { safeFileName, validateUploadRequest } from './rules'

/** Tope de importación por enlace: más grande se sube desde el panel (la petición de Claude no debe tardar minutos). */
export const MAX_IMPORT_BYTES = 300 * 1024 ** 2
const MAX_REDIRECTS = 5
const TIMEOUT_MS = 5 * 60_000

export type ImportResult =
  | { ok: true; assetId: string; name: string; kind: 'image' | 'video'; sizeBytes: number }
  | { ok: false; error: string }

type Resolve = (host: string, opts: { all: true }) => Promise<{ address: string; family: number }[]>

export interface ImportDeps {
  storage: Pick<Storage, 'startMultipart' | 'uploadPart' | 'completeMultipart' | 'abortMultipart' | 'head' | 'remove'>
  /** Cliente con service role: la marca ya se revisó con el token de la persona. */
  service: Db
  fetchImpl?: typeof fetch
  resolve?: Resolve
}

class ImportError extends Error {}

export function shareToDirectUrl(raw: string): string {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return raw
  }
  if (u.hostname === 'drive.google.com') {
    const id = u.pathname.match(/\/file\/d\/([^/]+)/)?.[1] ?? u.searchParams.get('id')
    if (id) return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`
  }
  if (u.hostname.endsWith('dropbox.com')) {
    u.searchParams.set('dl', '1')
    return u.toString()
  }
  return raw
}

export function isPrivateAddress(ip: string): boolean {
  const v4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip
  if (isIP(v4) === 4) {
    const [a, b] = v4.split('.').map(Number)
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
  }
  const v6 = ip.toLowerCase()
  return v6 === '::' || v6 === '::1' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe8') || v6.startsWith('fe9') ||
    v6.startsWith('fea') || v6.startsWith('feb')
}

async function assertPublic(u: URL, resolve: Resolve) {
  if (u.protocol !== 'https:') throw new ImportError('El enlace debe empezar con https://.')
  if (u.username || u.password) throw new ImportError('El enlace no puede llevar usuario ni contraseña.')
  const host = u.hostname.replace(/^\[|\]$/g, '')
  const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await resolve(host, { all: true }).catch(() => [])
  if (!addresses.length) throw new ImportError('No se encontró el servidor de ese enlace.')
  if (addresses.some((a) => isPrivateAddress(a.address))) throw new ImportError('Ese enlace apunta a una dirección interna; no se puede usar.')
}

/** fetch que revisa cada salto: nada de redirecciones hacia la red interna. */
async function fetchPublic(raw: string, fetchImpl: typeof fetch, resolve: Resolve, signal: AbortSignal): Promise<Response> {
  let current = new URL(raw)
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublic(current, resolve)
    const res = await fetchImpl(current, { redirect: 'manual', signal })
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = new URL(res.headers.get('location')!, current)
      continue
    }
    return res
  }
  throw new ImportError('El enlace redirige demasiadas veces.')
}

const EXT_MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4', mov: 'video/quicktime' }

function fileNameOf(res: Response, url: URL): string {
  const disposition = res.headers.get('content-disposition') ?? ''
  const star = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
  const plain = disposition.match(/filename="?([^";]+)"?/i)?.[1]
  const raw = star ? decodeURIComponent(star) : plain ?? decodeURIComponent(url.pathname.split('/').pop() || 'archivo')
  return safeFileName(raw)
}

export async function importMediaFromUrl(deps: ImportDeps, input: { brandId: string; url: string }): Promise<ImportResult> {
  const fetchImpl = deps.fetchImpl ?? fetch
  const resolve = deps.resolve ?? (lookup as unknown as Resolve)
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  let key: string | null = null
  let uploadId: string | null = null
  try {
    let source: URL
    try {
      source = new URL(shareToDirectUrl(input.url))
    } catch {
      return { ok: false, error: 'Ese enlace no es válido.' }
    }
    const res = await fetchPublic(source.toString(), fetchImpl, resolve, signal)
    if (!res.ok || !res.body) return { ok: false, error: `El enlace respondió ${res.status}; revisa que sea público.` }

    const name = fileNameOf(res, source)
    let mime = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (mime === 'text/html') {
      return { ok: false, error: 'El enlace no lleva directo al archivo. Si es de Drive, compártelo como "Cualquier persona con el enlace".' }
    }
    if (!EXT_MIME[name.split('.').pop() ?? ''] && !Object.values(EXT_MIME).includes(mime)) {
      return { ok: false, error: 'Formato no soportado. Usa JPG, PNG, MP4 o MOV.' }
    }
    if (!Object.values(EXT_MIME).includes(mime)) mime = EXT_MIME[name.split('.').pop() ?? '']
    const declared = Number(res.headers.get('content-length') ?? '0')
    if (declared > MAX_IMPORT_BYTES) return { ok: false, error: 'El archivo pesa más de 300 MB; súbelo desde el panel.' }
    const check = validateUploadRequest(mime, declared || 1)
    if (!check.ok) return { ok: false, error: check.error }

    const assetId = randomUUID()
    key = `${input.brandId}/${assetId}/${name}`
    uploadId = await deps.storage.startMultipart(key, mime)
    const parts = []
    let buffer = new Uint8Array(0)
    let total = 0
    const reader = res.body.getReader()
    const flush = async () => {
      if (!buffer.length) return
      parts.push(await deps.storage.uploadPart(key!, uploadId!, parts.length + 1, buffer))
      buffer = new Uint8Array(0)
    }
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.length
      if (total > MAX_IMPORT_BYTES) throw new ImportError('El archivo pesa más de 300 MB; súbelo desde el panel.')
      const next = new Uint8Array(buffer.length + value.length)
      next.set(buffer)
      next.set(value, buffer.length)
      buffer = next
      if (buffer.length >= PART_SIZE) await flush()
    }
    await flush()
    if (!total) throw new ImportError('El archivo está vacío.')
    await deps.storage.completeMultipart(key, uploadId, parts)
    uploadId = null

    const head = await deps.storage.head(key)
    const size = head?.size ?? total
    const { error } = await deps.service.from('media_assets').insert({
      id: assetId, brand_id: input.brandId, storage_path: key, kind: check.kind, mime, size_bytes: size, uploaded_at: new Date().toISOString(),
    })
    if (error) throw new ImportError('No se pudo registrar el archivo.')
    return { ok: true, assetId, name, kind: check.kind, sizeBytes: size }
  } catch (err) {
    if (key && uploadId) await deps.storage.abortMultipart(key, uploadId).catch(() => undefined)
    else if (key) await deps.storage.remove(key).catch(() => undefined)
    if (err instanceof ImportError) return { ok: false, error: err.message }
    if ((err as Error)?.name === 'TimeoutError') return { ok: false, error: 'La descarga tardó demasiado; súbelo desde el panel.' }
    console.error('[import-url]', err)
    return { ok: false, error: 'No se pudo traer el archivo. Intenta de nuevo o súbelo desde el panel.' }
  }
}
```

Notas:
- La revisión de DNS no evita un cambio de DNS entre la revisión y la conexión (DNS rebinding). Se acepta: solo el equipo usa el MCP y el servidor no tiene servicios internos expuestos fuera de Docker. Queda escrito aquí.
- Si en la primera prueba el nombre sale distinto (`safeFileName` de `Foto Drop.JPG`), ajustar la expectativa a lo que devuelve `safeFileName` (la regla ya existe y no se cambia).

Run: la prueba del paso 2 → PASS. `pnpm --filter @programador/web typecheck` → sin errores.

- [ ] **Paso 4: Commit**

```bash
git add packages/storage apps/web/src/lib/media/import-url.ts apps/web/src/lib/media/import-url.test.ts
git commit -m "feat(web): importar archivos a la biblioteca desde un enlace público

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 9: herramienta `import_media_from_url`

**Archivos:** `apps/web/src/lib/mcp/handler.ts`, `apps/web/src/lib/mcp/server.ts`, `apps/web/src/app/api/mcp/route.ts`

- [ ] **Paso 1: Tipo compartido**

En `handler.ts`, borrar la definición local de `ImportResult` de la Tarea 1 e importar `type ImportResult` de `@/lib/media/import-url`.

- [ ] **Paso 2: La ruta da la dependencia real**

`apps/web/src/app/api/mcp/route.ts`:

```ts
import { serverEnv } from '@/lib/env'
import { importMediaFromUrl } from '@/lib/media/import-url'
import { handleMcp } from '@/lib/mcp/handler'
import { methodNotAllowed } from '@/lib/mcp/http'
import { mediaStorage } from '@/lib/storage'
import { createService } from '@/lib/supabase/service'

export const dynamic = 'force-dynamic'
// La importación por enlace puede tardar: Next no debe cortar la respuesta antes.
export const maxDuration = 300

function env() {
  const e = serverEnv()
  return { siteUrl: e.SITE_URL, supabaseUrl: e.NEXT_PUBLIC_SUPABASE_URL, anonKey: e.NEXT_PUBLIC_SUPABASE_ANON_KEY }
}

const deps = {
  importMedia: (input: { brandId: string; url: string }) => importMediaFromUrl({ storage: mediaStorage(), service: createService() }, input),
}

export async function POST(req: Request) {
  return handleMcp(req, env(), deps)
}

// Modo sin sesión: GET abriría un flujo SSE que nunca termina y DELETE no tiene sesión que cerrar.
export function GET() {
  return methodNotAllowed()
}

export function DELETE() {
  return methodNotAllowed()
}
```

- [ ] **Paso 3: Herramienta**

En `server.ts`, después de `move_draft`:

```ts
  server.registerTool(
    'import_media_from_url',
    {
      title: 'Traer archivo desde un enlace',
      description: 'Agrega a la biblioteca de una marca un archivo desde un enlace público https (Drive compartido con "cualquier persona con el enlace", Dropbox o URL directa). JPG, PNG, MP4 o MOV, hasta 300 MB. Tarda unos minutos en procesarse antes de poder programarse.',
      inputSchema: { brand_id: z.uuid(), url: z.string().url().max(2000) },
    },
    (args) => act('import_media_from_url', args, async () => {
      if (!deps.importMedia) return { text: 'La importación no está disponible en este servidor.', rejected: 'unavailable' }
      const brand = await brandWith(db, args.brand_id)
      if (!brand) return { text: 'Marca no encontrada.', rejected: 'brand_not_found' }
      const result = await deps.importMedia({ brandId: brand.id, url: args.url })
      if (!result.ok) return { text: result.error, brandId: brand.id, rejected: result.error }
      return {
        brandId: brand.id,
        entity: result.assetId,
        text: `Archivo agregado a la biblioteca de ${brand.name}: ${result.name} (${result.kind === 'video' ? 'video' : 'imagen'}, ${(result.sizeBytes / 1_000_000).toFixed(1)} MB) · id ${result.assetId}. Se está procesando; en uno o dos minutos ya se puede usar en un borrador.`,
      }
    }),
  )
```

- [ ] **Paso 4: Correr y commit**

Run: `pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint && pnpm --filter @programador/web test` → sin errores.

```bash
git add apps/web/src/lib/mcp apps/web/src/app/api/mcp/route.ts
git commit -m "feat(web): Claude trae archivos a la biblioteca desde un enlace

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 10: "Actividad de Claude" en Equipo

Se pone en Equipo (es del equipo, no de una persona). El diseño decía "Cuenta"; no hay página de Cuenta, solo la de contraseña.

**Archivos:** `apps/web/src/lib/claude-activity.ts` (nuevo), `apps/web/src/lib/claude-activity.test.ts` (nuevo), `apps/web/src/app/(app)/equipo/page.tsx`

- [ ] **Paso 1: Prueba que falla de la etiqueta**

```ts
import { describe, expect, it } from 'vitest'
import { activityLine } from './claude-activity'

describe('activityLine', () => {
  it('describe la acción en una línea', () => {
    expect(activityLine({ tool: 'create_draft', result: 'ok', brand: 'Freeby', error: null })).toBe('Creó un borrador · Freeby')
    expect(activityLine({ tool: 'update_draft', result: 'rejected', brand: null, error: 'Solo se pueden cambiar borradores.' })).toBe('Editar un borrador (rechazado: Solo se pueden cambiar borradores.)')
    expect(activityLine({ tool: 'otra_cosa', result: 'error', brand: 'SEAL', error: 'x' })).toBe('otra_cosa · SEAL (error)')
  })
})
```

Run → FAIL.

- [ ] **Paso 2: Implementar**

`apps/web/src/lib/claude-activity.ts`:

```ts
import 'server-only'
import { createClient } from '@/lib/supabase/server'

const DONE: Record<string, string> = {
  create_draft: 'Creó un borrador',
  update_draft: 'Editó un borrador',
  move_draft: 'Movió un borrador',
  import_media_from_url: 'Trajo un archivo desde un enlace',
}
const TRIED: Record<string, string> = {
  create_draft: 'Crear un borrador',
  update_draft: 'Editar un borrador',
  move_draft: 'Mover un borrador',
  import_media_from_url: 'Traer un archivo',
}

export function activityLine(a: { tool: string; result: string; brand: string | null; error: string | null }): string {
  const brand = a.brand ? ` · ${a.brand}` : ''
  if (a.result === 'ok') return `${DONE[a.tool] ?? a.tool}${brand}`
  if (a.result === 'rejected') return `${TRIED[a.tool] ?? a.tool}${brand} (rechazado${a.error ? `: ${a.error}` : ''})`
  return `${TRIED[a.tool] ?? a.tool}${brand} (error)`
}

export interface ClaudeActivity { id: number; line: string; who: string; at: string; result: string }

export async function loadClaudeActivity(): Promise<ClaudeActivity[]> {
  const supabase = await createClient()
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const { data } = await supabase
    .from('claude_actions')
    .select('id, tool, result, error, user_email, created_at, brands(name)')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(50)
  return (data ?? []).map((a) => ({
    id: a.id,
    line: activityLine({ tool: a.tool, result: a.result, brand: (a.brands as { name: string } | null)?.name ?? null, error: a.error }),
    who: a.user_email,
    at: a.created_at,
    result: a.result,
  }))
}
```

Como la prueba importa `activityLine` y el archivo tiene `server-only`, mover `activityLine` (y `DONE`/`TRIED`) a `apps/web/src/lib/claude-activity-line.ts` sin `server-only`, probar ese archivo, y que `claude-activity.ts` lo importe. Cambiar el import de la prueba a `./claude-activity-line`.

Run → PASS.

- [ ] **Paso 3: Sección en Equipo**

En `apps/web/src/app/(app)/equipo/page.tsx`:
- `const [team, activity] = await Promise.all([loadTeam(), loadClaudeActivity()])`.
- Mapa de nombres: `const nameOf = new Map(team.map((m) => [m.email, m.name]))`.
- Después de la lista del equipo:

```tsx
      <section className="max-w-3xl space-y-3">
        <h2 className="text-group text-fg">Actividad de Claude</h2>
        <p className="text-meta text-muted">Lo que Claude cambió en el Planner en los últimos 30 días.</p>
        {activity.length === 0 ? (
          <p className="text-meta text-muted">Todavía no hay actividad.</p>
        ) : (
          <ul className="space-y-2">
            {activity.map((a) => (
              <li key={a.id}>
                <ListRow
                  thumb={<span className="text-group text-fg">C</span>}
                  title={a.line}
                  meta={`${nameOf.get(a.who) ?? a.who} · ${new Date(a.at).toLocaleString('es-MX', { timeZone: TEAM_TZ, dateStyle: 'medium', timeStyle: 'short' })}`}
                  aside={<Badge tone={a.result === 'ok' ? 'success' : a.result === 'rejected' ? 'neutral' : 'danger'}>{a.result === 'ok' ? 'Hecho' : a.result === 'rejected' ? 'Rechazado' : 'Error'}</Badge>}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
```

Imports: `loadClaudeActivity` de `@/lib/claude-activity`, `TEAM_TZ` de `@/lib/time`. Revisar que `Badge` acepte `tone="danger"`; si no, usar el tono de error que ya usa el panel (buscar `tone=` en `components/ui`).

- [ ] **Paso 4: Revisar a mano (controlador)**

Con `programador-web` en el navegador integrado: abrir `/equipo` y comprobar que la sección aparece (vacía o con la actividad de las pruebas). Captura de pantalla.

- [ ] **Paso 5: Commit**

```bash
git add apps/web/src/lib/claude-activity.ts apps/web/src/lib/claude-activity-line.ts apps/web/src/lib/claude-activity.test.ts "apps/web/src/app/(app)/equipo/page.tsx"
git commit -m "feat(web): Actividad de Claude en Equipo

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 11: pruebas de integración de 0b

**Archivo:** `apps/web/src/lib/mcp/handler.int.test.ts`

- [ ] **Paso 1: Datos y pruebas**

En `beforeAll`, sembrar con `admin` en la marca de prueba:
- un `media_assets` listo: `{ brand_id, storage_path: \`${brandId}/m1/foto.jpg\`, kind: 'image', mime: 'image/jpeg', size_bytes: 1000, uploaded_at: now, probed_at: now, publish_mime: 'image/jpeg', publish_size_bytes: 1000, width: 1080, height: 1350 }` (agregar columnas obligatorias que pida la tabla; revisar `packages/db/src/types.ts`). Guardar su id en `mediaId`.
- un destino `failed` con `last_error: 'Token vencido'` en otra publicación de la marca;
- una pauta `{ brand_id, name: 'Pauta MCP', platform: 'meta', price: 0 }`;
- una campaña `{ brand_id, name: 'Campaña MCP', starts_on: '2030-01-01', ends_on: '2030-01-31' }`.

Pruebas:

```ts
  it('lista las herramientas de 0b', async () => {
    const body = await (await call(member, 'tools/list')).json()
    const names = (body.result.tools as { name: string }[]).map((t) => t.name).sort()
    expect(names).toEqual(['create_draft', 'get_agenda', 'get_pautas', 'get_post', 'import_media_from_url', 'list_brands', 'list_campaigns', 'list_pending', 'move_draft', 'search_media', 'update_draft'])
  })

  it('list_pending muestra el destino fallido', async () => {
    expect(await toolText(member, 'list_pending')).toContain('Falló (Token vencido)')
  })

  it('get_pautas y list_campaigns encuentran lo sembrado', async () => {
    expect(await toolText(member, 'get_pautas', { brand_id: brandId, search: 'mcp' })).toContain('Pauta MCP')
    expect(await toolText(member, 'list_campaigns', { brand_id: brandId })).toContain('Campaña MCP')
  })

  it('search_media da el id del archivo', async () => {
    expect(await toolText(member, 'search_media', { brand_id: brandId, search: 'foto' })).toContain(`id ${mediaId}`)
  })

  it('create_draft, update_draft y move_draft dejan un borrador de Claude y su registro', async () => {
    const created = await toolText(member, 'create_draft', { brand_id: brandId, caption: 'Hecho por Claude', title: 'Prueba', targets: [{ account_id: accountId }], media_ids: [mediaId] })
    const id = created.match(/id ([0-9a-f-]{36})/)![1]
    expect(created).toContain('Borrador creado')
    expect(await toolText(member, 'get_post', { post_id: id })).toContain('Creada por Claude')

    expect(await toolText(member, 'update_draft', { post_id: id, caption: 'Editado' })).toContain('Borrador actualizado')
    expect(await toolText(member, 'move_draft', { post_id: id, date: '2030-03-01T10:00' })).toContain('Borrador movido al 2030-03-01 10:00')

    const { data: log } = await admin.from('claude_actions').select('tool, result').eq('entity', id).order('id')
    expect(log?.map((l) => `${l.tool}:${l.result}`)).toEqual(['create_draft:ok', 'update_draft:ok', 'move_draft:ok'])
  })

  it('update_draft rechaza algo publicado y lo registra como rechazado', async () => {
    expect(await toolText(member, 'update_draft', { post_id: postId, caption: 'x' })).toContain('Solo se pueden cambiar borradores')
    const { data: log } = await admin.from('claude_actions').select('result').eq('entity', postId).eq('tool', 'update_draft')
    expect(log?.[0].result).toBe('rejected')
  })

  it('import_media_from_url usa la dependencia y registra el archivo', async () => {
    const importMedia = async () => ({ ok: true as const, assetId: 'a-1', name: 'video.mp4', kind: 'video' as const, sizeBytes: 2_000_000 })
    expect(await toolText(member, 'import_media_from_url', { brand_id: brandId, url: 'https://cdn.example.com/video.mp4?token=x' }, { importMedia }))
      .toContain('Archivo agregado a la biblioteca')
    const { data: log } = await admin.from('claude_actions').select('args').eq('tool', 'import_media_from_url').order('id', { ascending: false }).limit(1)
    expect(log?.[0].args).toMatchObject({ url: 'https://cdn.example.com/video.mp4' })
  })

  it('alguien fuera del equipo no puede crear borradores', async () => {
    expect(await toolText(outsider, 'create_draft', { brand_id: brandId, caption: 'x', targets: [{ account_id: accountId }] })).toBe('Marca no encontrada.')
  })
```

(`accountId` es la cuenta de Instagram ya sembrada en 0a: guardarla en una variable del archivo.)

`afterAll`: borrar `claude_actions` de la marca (`brand_id`) y las del usuario de prueba antes de borrar la marca (la marca pone `brand_id` en null), y la pauta (tiene `on delete restrict`): `await admin.from('pautas').delete().eq('brand_id', brandId)` antes de borrar la marca.

- [ ] **Paso 2: Correr**

Run: `pnpm test:web-int && pnpm test:db && pnpm --filter @programador/web test && pnpm --filter @programador/web typecheck`
Esperado: todo pasa.

- [ ] **Paso 3: Commit**

```bash
git add apps/web/src/lib/mcp/handler.int.test.ts
git commit -m "test(web): integración de consultas, borradores e importación del MCP

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 12: producción

- [ ] **Paso 1: Migración en la nube (la persona)**

```bash
supabase db push
```

- [ ] **Paso 2: Unir y desplegar (solo con "Despliega")**

```bash
git switch main && git pull && git merge --ff-only mcp-0b && git push
scripts/deploy.sh 77.42.14.27
```

- [ ] **Paso 3: Verificar desde Claude**

Con el conector del Planner (la conexión de 0a sigue sirviendo; si pide reconectar es por el cambio de la Tarea 1 si el token no traía `client_id`):
- `list_pending`, `get_pautas` (con `search`), `search_media` de Freeby, `list_campaigns`.
- `get_post` del reel de sucursales de Freeleads (`632feaa5-…`): Facebook ya con números si la Tarea 3 aplicó.
- Pedir permiso a la persona antes de crear algo real: con su visto bueno, `create_draft` en Freepi con título "Prueba Claude — borrar", `move_draft` y revisar que aparece en el calendario y en Equipo → Actividad de Claude. La persona lo borra desde el panel.

- [ ] **Paso 4: Anotar el resultado**

Agregar al diseño una sección "Resultado de 0b (fecha)" con lo comprobado y lo pendiente (por ejemplo, si Facebook sigue sin números). Commit y push.
