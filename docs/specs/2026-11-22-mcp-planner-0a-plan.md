# Etapa 0a: conexión de Claude al Planner — plan de implementación

> **Para agentes:** SUB-SKILL REQUERIDA: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para ejecutar este plan tarea por tarea. Los pasos usan casillas (`- [ ]`).

**Objetivo:** Claude (app del celular, de escritorio y Claude Code) se conecta al Planner con el login de siempre y responde con datos reales a "¿qué marcas hay?", "¿qué sale hoy?" y "¿cómo va tal publicación?".

**Arquitectura:** Ruta `/api/mcp` en `apps/web` con el transporte HTTP estándar del SDK de MCP en modo sin sesión: cada petición crea un servidor nuevo con un cliente de Supabase que lleva el token de la persona, así que RLS aplica igual que en el panel. Supabase emite los tokens como servidor OAuth 2.1. El Planner publica los metadatos del recurso y una pantalla de autorización en `/oauth/consent`.

**Diseño:** `docs/specs/2026-11-18-mcp-planner.md` (etapa 0a).

**Stack:** Next.js 15 (App Router), `@modelcontextprotocol/sdk` 1.32.2 (`WebStandardStreamableHTTPServerTransport`, `McpServer.registerTool`), `@supabase/supabase-js` 2.118 (`auth.oauth.getAuthorizationDetails` / `approveAuthorization` / `denyAuthorization`), zod 4, vitest.

**Reglas del repo que aplican:**
- Nunca `supabase db reset` (borra las cuentas conectadas). Para reiniciar Supabase local: `supabase stop` y `supabase start`.
- Nunca `next build` en la Mac. Se compila en el servidor con `scripts/deploy.sh`, y solo cuando la persona diga "Despliega".
- Hacer `git push` después de cada commit.
- Los textos que ve la persona van en español.

---

## Archivos

| Archivo | Responsabilidad |
| --- | --- |
| `apps/web/src/lib/mcp/http.ts` (nuevo) | Funciones puras: leer el token, URLs y metadatos OAuth, respuesta 401 |
| `apps/web/src/lib/mcp/format.ts` (nuevo) | Funciones puras: rango de fechas y textos que ve Claude |
| `apps/web/src/lib/mcp/read.ts` (nuevo) | Consultas a Supabase con el cliente del token |
| `apps/web/src/lib/mcp/auth.ts` (nuevo) | Valida el token y crea el cliente de Supabase |
| `apps/web/src/lib/mcp/server.ts` (nuevo) | Registra las herramientas MCP |
| `apps/web/src/lib/mcp/handler.ts` (nuevo) | Une auth, servidor y transporte para una petición |
| `apps/web/src/app/api/mcp/route.ts` (nuevo) | Ruta de Next que llama a `handleMcp` |
| `apps/web/src/app/.well-known/oauth-protected-resource/[[...path]]/route.ts` (nuevo) | Metadatos del recurso (RFC 9728) |
| `apps/web/src/app/.well-known/oauth-authorization-server/[[...path]]/route.ts` (nuevo) | Copia de los metadatos del servidor de Supabase, para clientes que los buscan en este dominio |
| `apps/web/src/app/oauth/consent/page.tsx`, `actions.ts` (nuevos) | Pantalla "Permitir / Rechazar" |
| `apps/web/src/lib/safe-next.ts` (nuevo) | Valida a dónde regresar después del login |
| `apps/web/src/lib/supabase/middleware.ts` | Rutas públicas nuevas y `?next=` al mandar al login |
| `apps/web/src/app/login/page.tsx`, `login-form.tsx`, `actions.ts` | Respetar `next` después de entrar con contraseña |
| `apps/web/vitest.config.ts`, `apps/web/vitest.integration.config.ts` (nuevo), `apps/web/package.json`, `package.json` | Pruebas de integración contra Supabase local |
| `apps/web/src/lib/mcp/handler.int.test.ts` (nuevo) | Prueba de punta a punta del MCP |
| `supabase/config.toml` | Activar el servidor OAuth en local |

---

### Tarea 1: dependencia y servidor OAuth local

**Archivos:**
- Modificar: `apps/web/package.json`
- Modificar: `supabase/config.toml` (bloque `[auth.oauth_server]`)

- [ ] **Paso 1: Instalar el SDK de MCP**

```bash
cd ~/Documents/Claude/Projects/programador-redes
pnpm --filter @programador/web add @modelcontextprotocol/sdk@1.32.2
```

Esperado: `apps/web/package.json` incluye `"@modelcontextprotocol/sdk": "1.32.2"` (o `^1.32.2`).

- [ ] **Paso 2: Activar el servidor OAuth en Supabase local**

En `supabase/config.toml`, el bloque queda así:

```toml
# OAuth server configuration
[auth.oauth_server]
# Enable OAuth server functionality
enabled = true
# Path for OAuth consent flow UI
authorization_url_path = "/oauth/consent"
# Allow dynamic client registration
allow_dynamic_registration = true
```

- [ ] **Paso 3: Reiniciar Supabase local sin borrar datos**

```bash
supabase stop && supabase start
curl -s http://127.0.0.1:54321/.well-known/oauth-authorization-server/auth/v1 | head -c 400
```

Esperado: un JSON con `issuer`, `authorization_endpoint`, `token_endpoint` y `registration_endpoint`. Si la ruta responde 404, probar con `curl -s http://127.0.0.1:54321/auth/v1/.well-known/oauth-authorization-server` y anotar cuál funciona. La Tarea 7 usa la URL que funcione.

- [ ] **Paso 4: Commit**

```bash
git add apps/web/package.json pnpm-lock.yaml supabase/config.toml
git commit -m "chore(web): SDK de MCP y servidor OAuth de Supabase en local

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 2: utilidades HTTP del MCP

**Archivos:**
- Crear: `apps/web/src/lib/mcp/http.ts`
- Prueba: `apps/web/src/lib/mcp/http.test.ts`

- [ ] **Paso 1: Escribir la prueba que falla**

```ts
import { describe, expect, it } from 'vitest'
import { authorizationServerMetadataUrl, bearerToken, mcpResourceUrl, protectedResourceMetadata, resourceMetadataUrl, unauthorized } from './http'

describe('bearerToken', () => {
  it('lee el token del encabezado Authorization', () => {
    expect(bearerToken('Bearer abc.def')).toBe('abc.def')
    expect(bearerToken('bearer abc')).toBe('abc')
  })
  it('devuelve null sin encabezado o con otro esquema', () => {
    expect(bearerToken(null)).toBeNull()
    expect(bearerToken('Basic abc')).toBeNull()
    expect(bearerToken('Bearer ')).toBeNull()
    expect(bearerToken('Bearer a b')).toBeNull()
  })
})

describe('URLs', () => {
  it('quita la diagonal final del sitio', () => {
    expect(mcpResourceUrl('https://planner.test/')).toBe('https://planner.test/api/mcp')
    expect(resourceMetadataUrl('https://planner.test')).toBe('https://planner.test/.well-known/oauth-protected-resource/api/mcp')
    expect(authorizationServerMetadataUrl('https://x.supabase.co/')).toBe('https://x.supabase.co/auth/v1/.well-known/oauth-authorization-server')
  })
})

describe('protectedResourceMetadata', () => {
  it('apunta al servidor de autorización de Supabase', () => {
    expect(protectedResourceMetadata({ siteUrl: 'https://planner.test', supabaseUrl: 'https://x.supabase.co' })).toEqual({
      resource: 'https://planner.test/api/mcp',
      authorization_servers: ['https://x.supabase.co/auth/v1'],
      bearer_methods_supported: ['header'],
      resource_name: 'Planner',
    })
  })
})

describe('unauthorized', () => {
  it('responde 401 con la URL de los metadatos', async () => {
    const res = unauthorized('https://planner.test')
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toBe('Bearer resource_metadata="https://planner.test/.well-known/oauth-protected-resource/api/mcp"')
    expect(await res.json()).toEqual({ error: 'unauthorized', error_description: 'Conecta tu cuenta del Planner.' })
  })
})
```

- [ ] **Paso 2: Correr la prueba y verla fallar**

Run: `pnpm --filter @programador/web exec vitest run src/lib/mcp/http.test.ts`
Esperado: FAIL, no encuentra `./http`.

- [ ] **Paso 3: Implementar**

```ts
/** Lo que necesita el MCP del entorno. Se arma en la ruta con serverEnv(); en pruebas, a mano. */
export interface McpEnv {
  siteUrl: string
  supabaseUrl: string
  anonKey: string
}

const trim = (url: string) => url.replace(/\/+$/, '')

export function bearerToken(header: string | null): string | null {
  const match = header?.match(/^Bearer\s+(\S+)$/i)
  return match ? match[1] : null
}

export function mcpResourceUrl(siteUrl: string): string {
  return `${trim(siteUrl)}/api/mcp`
}

export function resourceMetadataUrl(siteUrl: string): string {
  return `${trim(siteUrl)}/.well-known/oauth-protected-resource/api/mcp`
}

/** Dónde publica Supabase los metadatos de su servidor OAuth (comprobado en local: la forma /auth/v1/.well-known/…; la forma RFC 8414 con la ruta insertada da 404). */
export function authorizationServerMetadataUrl(supabaseUrl: string): string {
  return `${trim(supabaseUrl)}/auth/v1/.well-known/oauth-authorization-server`
}

/** Metadatos del recurso protegido (RFC 9728): le dicen a Claude dónde pedir el token. */
export function protectedResourceMetadata(env: Pick<McpEnv, 'siteUrl' | 'supabaseUrl'>) {
  return {
    resource: mcpResourceUrl(env.siteUrl),
    authorization_servers: [`${trim(env.supabaseUrl)}/auth/v1`],
    bearer_methods_supported: ['header'],
    resource_name: 'Planner',
  }
}

export function unauthorized(siteUrl: string): Response {
  return new Response(JSON.stringify({ error: 'unauthorized', error_description: 'Conecta tu cuenta del Planner.' }), {
    status: 401,
    headers: {
      'content-type': 'application/json',
      'www-authenticate': `Bearer resource_metadata="${resourceMetadataUrl(siteUrl)}"`,
    },
  })
}
```

- [ ] **Paso 4: Correr la prueba y verla pasar**

Run: `pnpm --filter @programador/web exec vitest run src/lib/mcp/http.test.ts`
Esperado: PASS (6 pruebas).

- [ ] **Paso 5: Commit**

```bash
git add apps/web/src/lib/mcp/http.ts apps/web/src/lib/mcp/http.test.ts
git commit -m "feat(web): utilidades HTTP y metadatos OAuth del MCP

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 3: regresar a donde ibas después del login

La pantalla de autorización exige sesión. Hoy el middleware manda a `/login` y el login siempre lleva a `/hoy`, así que se perdería la autorización a la mitad.

**Archivos:**
- Crear: `apps/web/src/lib/safe-next.ts`
- Prueba: `apps/web/src/lib/safe-next.test.ts`
- Modificar: `apps/web/src/lib/supabase/middleware.ts`
- Modificar: `apps/web/src/app/login/page.tsx`, `apps/web/src/app/login/login-form.tsx`, `apps/web/src/app/login/actions.ts`

- [ ] **Paso 1: Escribir la prueba que falla**

```ts
import { describe, expect, it } from 'vitest'
import { safeNext } from './safe-next'

describe('safeNext', () => {
  it('acepta rutas internas con query', () => {
    expect(safeNext('/oauth/consent?authorization_id=abc')).toBe('/oauth/consent?authorization_id=abc')
    expect(safeNext('/hoy')).toBe('/hoy')
  })
  it('rechaza lo que podría salir del sitio', () => {
    expect(safeNext('https://malo.test')).toBeNull()
    expect(safeNext('//malo.test')).toBeNull()
    expect(safeNext('/\\malo.test')).toBeNull()
    expect(safeNext('')).toBeNull()
    expect(safeNext(null)).toBeNull()
    expect(safeNext(42)).toBeNull()
  })
})
```

- [ ] **Paso 2: Correr la prueba y verla fallar**

Run: `pnpm --filter @programador/web exec vitest run src/lib/safe-next.test.ts`
Esperado: FAIL, no encuentra `./safe-next`.

- [ ] **Paso 3: Implementar `safeNext`**

```ts
/** Ruta interna a la que se puede regresar después del login; null si podría llevar fuera del sitio. */
export function safeNext(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/')) return null
  if (value.startsWith('//') || value.startsWith('/\\')) return null
  return value
}
```

- [ ] **Paso 4: Correr la prueba y verla pasar**

Run: `pnpm --filter @programador/web exec vitest run src/lib/safe-next.test.ts`
Esperado: PASS.

- [ ] **Paso 5: Middleware: rutas públicas del MCP y `?next=`**

En `apps/web/src/lib/supabase/middleware.ts`, cambiar la lista y la redirección:

```ts
// El regreso de Instagram puede llegar por el túnel (sin sesión en ese dominio): la ruta rebota al panel y ahí
// valida sesión, state firmado y nonce por su cuenta.
// /api/mcp y /.well-known usan el token de Claude, no la cookie: validan por su cuenta.
const PUBLIC_PATHS = ['/login', '/auth', '/api/oauth/instagram/callback', '/api/mcp', '/.well-known']
```

```ts
  if (!user && !isPublic) {
    // En el servidor, la URL interna es http://0.0.0.0:3000: se redirige con la dirección pública.
    const login = new URL('/login', process.env.SITE_URL ?? request.url)
    const next = request.nextUrl.pathname + request.nextUrl.search
    if (next !== '/') login.searchParams.set('next', next)
    return NextResponse.redirect(login)
  }
```

- [ ] **Paso 6: Login: pasar `next` al formulario**

`apps/web/src/app/login/page.tsx`:

```tsx
import { Notice, Wordmark } from '@/components/ui'
import { safeNext } from '@/lib/safe-next'
import { LoginForm } from './login-form'

const ERRORS: Record<string, string> = {
  'no-autorizado': 'Tu correo no está en la lista del equipo.',
  link: 'El link no es válido o ya venció. Pide uno nuevo.',
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-6 rounded-float border border-line bg-surface p-6 shadow-pop">
        <Wordmark />
        <div className="space-y-1">
          <h1 className="text-title text-fg">Entra a Planner</h1>
          <p className="text-subtitle text-muted">Con tu correo del equipo y tu contraseña.</p>
        </div>
        {error && ERRORS[error] && <Notice>{ERRORS[error]}</Notice>}
        <LoginForm next={safeNext(next)} />
      </div>
    </main>
  )
}
```

`apps/web/src/app/login/login-form.tsx`: la firma y el inicio del formulario quedan así (el resto no cambia):

```tsx
export function LoginForm({ next }: { next: string | null }) {
  const [signIn, signInAction, signingIn] = useActionState<LoginState, FormData>(signInWithPassword, idle)
  const [link, linkAction, sending] = useActionState<LoginState, FormData>(requestPasswordLink, idle)
  const pending = signingIn || sending
  const email = link.email ?? signIn.email

  return (
    <form action={signInAction} className="space-y-4">
      {next && <input type="hidden" name="next" value={next} />}
```

`apps/web/src/app/login/actions.ts`: agregar el import y cambiar la última línea de `signInWithPassword`:

```ts
import { safeNext } from '@/lib/safe-next'
```

```ts
  redirect(safeNext(formData.get('next')) ?? '/hoy')
```

- [ ] **Paso 7: Revisar tipos y pruebas**

Run: `pnpm --filter @programador/web typecheck && pnpm --filter @programador/web test`
Esperado: sin errores; todas las pruebas pasan.

- [ ] **Paso 8: Commit**

```bash
git add apps/web/src/lib/safe-next.ts apps/web/src/lib/safe-next.test.ts apps/web/src/lib/supabase/middleware.ts apps/web/src/app/login
git commit -m "feat(web): el login regresa a la página que lo pidió

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 4: textos que ve Claude

Funciones puras: aquí se decide cómo se lee la respuesta. Todo en la zona de cada marca.

**Archivos:**
- Crear: `apps/web/src/lib/mcp/format.ts`
- Prueba: `apps/web/src/lib/mcp/format.test.ts`

- [ ] **Paso 1: Escribir la prueba que falla**

```ts
import { describe, expect, it } from 'vitest'
import { agendaRange, formatAgenda, formatBrands, formatPost, type AgendaPost, type PostDetail } from './format'

const TZ = 'America/Mexico_City'

describe('agendaRange', () => {
  it('convierte días locales de la marca a UTC', () => {
    expect(agendaRange('2026-11-22', 1, TZ)).toEqual({
      fromIso: '2026-11-22T06:00:00.000Z',
      toIso: '2026-11-23T06:00:00.000Z',
      label: '2026-11-22',
    })
    expect(agendaRange('2026-11-22', 7, TZ).label).toBe('2026-11-22 al 2026-11-28')
  })
})

describe('formatBrands', () => {
  it('lista marcas con id, zona y cuentas', () => {
    const text = formatBrands([
      { id: 'b1', name: 'Freeby', timezone: TZ, accounts: [
        { network: 'instagram', display_name: '@freeby', status: 'active' },
        { network: 'facebook', display_name: 'Freeby', status: 'needs_reconnect' },
      ] },
      { id: 'b2', name: 'SEAL', timezone: TZ, accounts: [] },
    ])
    expect(text).toBe([
      'Freeby (id b1, zona America/Mexico_City)',
      '  · instagram @freeby: conectada',
      '  · facebook Freeby: por reconectar',
      'SEAL (id b2, zona America/Mexico_City)',
      '  · sin cuentas conectadas',
    ].join('\n'))
  })
  it('avisa si no hay marcas', () => {
    expect(formatBrands([])).toBe('No hay marcas visibles para tu cuenta.')
  })
})

const post: AgendaPost = {
  id: 'p1',
  brand: 'Freeby',
  timezone: TZ,
  title: null,
  caption: 'Nuevo drop de la colección de invierno, disponible desde hoy en todas las tiendas y en línea',
  scheduled_at: '2026-11-22T18:30:00.000Z',
  source: 'claude',
  targets: [
    { network: 'instagram', account: '@freeby', status: 'scheduled', format: 'reel', permalink: null, last_error: null },
    { network: 'tiktok', account: '@freeby', status: 'failed', format: 'video', permalink: null, last_error: 'Token vencido' },
  ],
}

describe('formatAgenda', () => {
  it('agrupa por día con hora local y estado por red', () => {
    expect(formatAgenda([post], '2026-11-22')).toBe([
      'Agenda 2026-11-22 (1 publicación)',
      '',
      '2026-11-22',
      '  12:30 · Freeby · Nuevo drop de la colección de invierno, disponible desde hoy en todas las tienda… · instagram: Programada, tiktok: Falló (Token vencido) · creada por Claude · id p1',
    ].join('\n'))
  })
  it('usa el título si existe', () => {
    expect(formatAgenda([{ ...post, title: 'Drop invierno', source: 'panel' }], '2026-11-22')).toContain('12:30 · Freeby · Drop invierno · instagram')
  })
  it('avisa si no hay nada', () => {
    expect(formatAgenda([], '2026-11-22 al 2026-11-28')).toBe('No hay publicaciones con fecha en 2026-11-22 al 2026-11-28.')
  })
})

describe('formatPost', () => {
  const detail: PostDetail = {
    id: 'p1', brand: 'Freeby', timezone: TZ, title: 'Drop invierno', caption: 'Texto completo', scheduled_at: '2026-11-22T18:30:00.000Z', source: 'panel',
    targets: [
      { network: 'instagram', account: '@freeby', status: 'published', format: 'reel', permalink: 'https://instagram.com/p/x', last_error: null, published_at: '2026-11-22T18:31:00.000Z',
        stats: { views: 12345, reach: 9000, likes: 410, comments: 12, shares: 30, saves: 55 } },
      { network: 'facebook', account: 'Freeby', status: 'published', format: 'reel', permalink: null, last_error: null, published_at: '2026-11-22T18:31:00.000Z', stats: null },
    ],
  }
  it('muestra datos, texto y números por red', () => {
    expect(formatPost(detail)).toBe([
      'Drop invierno · Freeby · id p1',
      'Fecha: 2026-11-22 12:30 (America/Mexico_City)',
      'Creada desde el panel',
      '',
      'Texto:',
      'Texto completo',
      '',
      'Redes:',
      '  · instagram @freeby (reel): Publicada el 2026-11-22 12:31 · https://instagram.com/p/x',
      '    vistas 12,345 · alcance 9,000 · me gusta 410 · comentarios 12 · compartidos 30 · guardados 55',
      '  · facebook Freeby (reel): Publicada el 2026-11-22 12:31',
      '    sin números todavía',
    ].join('\n'))
  })
  it('borrador sin fecha', () => {
    expect(formatPost({ ...detail, scheduled_at: null, targets: [] })).toContain('Fecha: sin fecha (borrador)')
  })
})
```

- [ ] **Paso 2: Correr la prueba y verla fallar**

Run: `pnpm --filter @programador/web exec vitest run src/lib/mcp/format.test.ts`
Esperado: FAIL, no encuentra `./format`.

- [ ] **Paso 3: Implementar**

```ts
import { STATUS_LABEL, type TargetStatus } from '@/lib/posts/status'
import { brandLocalToUtc, dayKeyInTz, shiftDay, timeInTz } from '@/lib/time'

export interface BrandSummary {
  id: string
  name: string
  timezone: string
  accounts: { network: string; display_name: string; status: string }[]
}

export interface AgendaTarget {
  network: string
  account: string
  status: TargetStatus
  format: string
  permalink: string | null
  last_error: string | null
}

export interface AgendaPost {
  id: string
  brand: string
  timezone: string
  title: string | null
  caption: string
  scheduled_at: string
  source: 'panel' | 'claude'
  targets: AgendaTarget[]
}

export interface PostStatsLite {
  views: number | null
  reach: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  saves: number | null
}

export interface PostDetail extends Omit<AgendaPost, 'scheduled_at' | 'targets'> {
  scheduled_at: string | null
  targets: (AgendaTarget & { published_at: string | null; stats: PostStatsLite | null })[]
}

const ACCOUNT_STATUS: Record<string, string> = { active: 'conectada', needs_reconnect: 'por reconectar', disabled: 'desactivada' }

/** Días locales de la marca [from, from + days) en UTC, para filtrar scheduled_at. */
export function agendaRange(from: string, days: number, tz: string) {
  const to = shiftDay(from, days)
  return {
    fromIso: brandLocalToUtc(`${from}T00:00`, tz),
    toIso: brandLocalToUtc(`${to}T00:00`, tz),
    label: days === 1 ? from : `${from} al ${shiftDay(from, days - 1)}`,
  }
}

export function formatBrands(brands: BrandSummary[]): string {
  if (!brands.length) return 'No hay marcas visibles para tu cuenta.'
  return brands
    .flatMap((b) => [
      `${b.name} (id ${b.id}, zona ${b.timezone})`,
      ...(b.accounts.length
        ? b.accounts.map((a) => `  · ${a.network} ${a.display_name}: ${ACCOUNT_STATUS[a.status] ?? a.status}`)
        : ['  · sin cuentas conectadas']),
    ])
    .join('\n')
}

function snippet(post: { title: string | null; caption: string }): string {
  if (post.title?.trim()) return post.title.trim()
  const text = post.caption.replace(/\s+/g, ' ').trim()
  if (!text) return '(sin texto)'
  return text.length > 80 ? `${text.slice(0, 80).trimEnd()}…` : text
}

function targetState(t: AgendaTarget): string {
  const label = STATUS_LABEL[t.status] ?? t.status
  return t.last_error && t.status === 'failed' ? `${label} (${t.last_error})` : label
}

const plural = (n: number) => `${n} ${n === 1 ? 'publicación' : 'publicaciones'}`

export function formatAgenda(posts: AgendaPost[], label: string): string {
  if (!posts.length) return `No hay publicaciones con fecha en ${label}.`
  const lines = [`Agenda ${label} (${plural(posts.length)})`]
  let currentDay = ''
  for (const p of posts) {
    const day = dayKeyInTz(p.scheduled_at, p.timezone)
    if (day !== currentDay) {
      lines.push('', day)
      currentDay = day
    }
    const networks = p.targets.map((t) => `${t.network}: ${targetState(t)}`).join(', ') || 'sin redes'
    const origin = p.source === 'claude' ? ' · creada por Claude' : ''
    lines.push(`  ${timeInTz(p.scheduled_at, p.timezone)} · ${p.brand} · ${snippet(p)} · ${networks}${origin} · id ${p.id}`)
  }
  return lines.join('\n')
}

const n = (value: number | null) => (value ?? 0).toLocaleString('en-US')

function localStamp(iso: string, tz: string): string {
  return `${dayKeyInTz(iso, tz)} ${timeInTz(iso, tz)}`
}

export function formatPost(post: PostDetail): string {
  const lines = [
    `${snippet(post)} · ${post.brand} · id ${post.id}`,
    `Fecha: ${post.scheduled_at ? `${localStamp(post.scheduled_at, post.timezone)} (${post.timezone})` : 'sin fecha (borrador)'}`,
    post.source === 'claude' ? 'Creada por Claude' : 'Creada desde el panel',
    '',
    'Texto:',
    post.caption || '(sin texto)',
    '',
    'Redes:',
  ]
  if (!post.targets.length) lines.push('  · sin redes elegidas')
  for (const t of post.targets) {
    const when = t.status === 'published' && t.published_at ? ` el ${localStamp(t.published_at, post.timezone)}` : ''
    const link = t.permalink ? ` · ${t.permalink}` : ''
    lines.push(`  · ${t.network} ${t.account} (${t.format}): ${targetState(t)}${when}${link}`)
    if (t.status === 'published') {
      lines.push(t.stats
        ? `    vistas ${n(t.stats.views)} · alcance ${n(t.stats.reach)} · me gusta ${n(t.stats.likes)} · comentarios ${n(t.stats.comments)} · compartidos ${n(t.stats.shares)} · guardados ${n(t.stats.saves)}`
        : '    sin números todavía')
    }
  }
  return lines.join('\n')
}
```

Nota: los números usan `en-US` (`12,345`) para que la prueba no dependa de los datos de idioma de Node. El separador es el mismo que en México.

- [ ] **Paso 4: Correr la prueba y verla pasar**

Run: `pnpm --filter @programador/web exec vitest run src/lib/mcp/format.test.ts`
Esperado: PASS. Si `agendaRange` da otra hora, revisar que `brandLocalToUtc` use la zona (en noviembre México está en UTC−6, sin horario de verano).

- [ ] **Paso 5: Commit**

```bash
git add apps/web/src/lib/mcp/format.ts apps/web/src/lib/mcp/format.test.ts
git commit -m "feat(web): textos del MCP para marcas, agenda y publicación

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 5: consultas, autenticación, servidor y manejador

**Archivos:**
- Crear: `apps/web/src/lib/mcp/read.ts`
- Crear: `apps/web/src/lib/mcp/auth.ts`
- Crear: `apps/web/src/lib/mcp/server.ts`
- Crear: `apps/web/src/lib/mcp/handler.ts`

Ninguno importa `server-only` ni `@/lib/supabase/server`: la prueba de integración (Tarea 8) los corre en Node y el cliente viene del token, no de cookies.

- [ ] **Paso 1: Consultas (`read.ts`)**

```ts
import type { Db } from '@programador/db'
import type { TargetStatus } from '@/lib/posts/status'
import type { AgendaPost, BrandSummary, PostDetail, PostStatsLite } from './format'

const POST_SELECT =
  'id, title, base_caption, scheduled_at, source, brands(name, timezone), post_targets(status, format, permalink, last_error, published_at, external_id, social_account_id, social_accounts(network, display_name))'

export async function readBrands(db: Db): Promise<BrandSummary[]> {
  const { data, error } = await db.from('brands').select('id, name, timezone, social_accounts(network, display_name, status)').order('name')
  if (error) throw new Error(error.message)
  return (data ?? []).map((b) => ({
    id: b.id,
    name: b.name,
    timezone: b.timezone,
    accounts: (b.social_accounts ?? []).map((a) => ({ network: a.network, display_name: a.display_name, status: a.status })),
  }))
}

export async function readBrandTimezone(db: Db, brandId: string): Promise<string | null> {
  const { data, error } = await db.from('brands').select('timezone').eq('id', brandId).maybeSingle()
  if (error) throw new Error(error.message)
  return data?.timezone ?? null
}

type PostRow = {
  id: string
  title: string | null
  base_caption: string
  scheduled_at: string | null
  source: 'panel' | 'claude'
  brands: { name: string; timezone: string } | null
  post_targets: {
    status: string
    format: string
    permalink: string | null
    last_error: string | null
    published_at: string | null
    external_id: string | null
    social_account_id: string
    social_accounts: { network: string; display_name: string } | null
  }[]
}

function toTargets(row: PostRow) {
  return row.post_targets.map((t) => ({
    network: t.social_accounts?.network ?? '?',
    account: t.social_accounts?.display_name ?? '?',
    status: t.status as TargetStatus,
    format: t.format,
    permalink: t.permalink,
    last_error: t.last_error,
  }))
}

export async function readAgenda(db: Db, opts: { fromIso: string; toIso: string; brandId?: string }): Promise<AgendaPost[]> {
  let query = db.from('posts').select(POST_SELECT).gte('scheduled_at', opts.fromIso).lt('scheduled_at', opts.toIso).order('scheduled_at')
  if (opts.brandId) query = query.eq('brand_id', opts.brandId)
  const { data, error } = await query.returns<PostRow[]>()
  if (error) throw new Error(error.message)
  return (data ?? []).map((row) => ({
    id: row.id,
    brand: row.brands?.name ?? '?',
    timezone: row.brands?.timezone ?? 'America/Mexico_City',
    title: row.title,
    caption: row.base_caption,
    scheduled_at: row.scheduled_at as string,
    source: row.source,
    targets: toTargets(row),
  }))
}

export async function readPost(db: Db, postId: string): Promise<PostDetail | null> {
  const { data: row, error } = await db.from('posts').select(POST_SELECT).eq('id', postId).returns<PostRow[]>().maybeSingle()
  if (error) throw new Error(error.message)
  if (!row) return null

  const published = row.post_targets.filter((t) => t.external_id)
  const stats = new Map<string, PostStatsLite>()
  if (published.length) {
    const { data: rows, error: statsError } = await db
      .from('post_stats')
      .select('social_account_id, external_post_id, views, reach, likes, comments, shares, saves')
      .in('social_account_id', published.map((t) => t.social_account_id))
      .in('external_post_id', published.map((t) => t.external_id as string))
    if (statsError) throw new Error(statsError.message)
    for (const s of rows ?? []) stats.set(`${s.social_account_id}:${s.external_post_id}`, s)
  }

  const base = toTargets(row)
  return {
    id: row.id,
    brand: row.brands?.name ?? '?',
    timezone: row.brands?.timezone ?? 'America/Mexico_City',
    title: row.title,
    caption: row.base_caption,
    scheduled_at: row.scheduled_at,
    source: row.source,
    targets: row.post_targets.map((t, i) => ({
      ...base[i],
      published_at: t.published_at,
      stats: t.external_id ? stats.get(`${t.social_account_id}:${t.external_id}`) ?? null : null,
    })),
  }
}
```

- [ ] **Paso 2: Autenticación (`auth.ts`)**

```ts
import { createClient } from '@supabase/supabase-js'
import type { Database, Db } from '@programador/db'
import { bearerToken, type McpEnv } from './http'

/** Cliente de Supabase con el token de la persona: RLS aplica igual que en el panel. Null si el token no sirve. */
export async function authenticate(req: Request, env: McpEnv): Promise<{ db: Db; userId: string } | null> {
  const token = bearerToken(req.headers.get('authorization'))
  if (!token) return null
  const db = createClient<Database>(env.supabaseUrl, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { data, error } = await db.auth.getUser(token)
  if (error || !data.user) return null
  return { db, userId: data.user.id }
}
```

- [ ] **Paso 3: Servidor MCP (`server.ts`)**

```ts
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { Db } from '@programador/db'
import { TEAM_TZ, dayKeyInTz } from '@/lib/time'
import { agendaRange, formatAgenda, formatBrands, formatPost } from './format'
import { readAgenda, readBrands, readBrandTimezone, readPost } from './read'

const INSTRUCTIONS = [
  'Planner del equipo de Freepi: marcas, cuentas de redes, calendario y publicaciones.',
  'Las fechas y horas están en la zona de cada marca; sin marca, en America/Mexico_City.',
  'Usa list_brands para conocer los ids de marca y get_agenda para ver qué sale. Los ids de publicación aparecen en la agenda.',
].join(' ')

function text(value: string) {
  return { content: [{ type: 'text' as const, text: value }] }
}

/** Un error de lectura se le devuelve a Claude como texto, sin tirar la petición. */
async function safe(run: () => Promise<string>) {
  try {
    return text(await run())
  } catch (err) {
    return { ...text(`No se pudo leer del Planner: ${err instanceof Error ? err.message : String(err)}`), isError: true }
  }
}

export function buildServer(db: Db): McpServer {
  const server = new McpServer({ name: 'planner', version: '0.1.0' }, { instructions: INSTRUCTIONS })

  server.registerTool(
    'list_brands',
    {
      title: 'Marcas y cuentas',
      description: 'Lista las marcas del Planner con su id, zona horaria y cuentas de redes conectadas (y si alguna está por reconectar).',
      annotations: { readOnlyHint: true },
    },
    () => safe(async () => formatBrands(await readBrands(db))),
  )

  server.registerTool(
    'get_agenda',
    {
      title: 'Agenda',
      description: 'Publicaciones con fecha en un día o rango, con hora local, marca y estado por red (programada, publicada, falló…). Úsala para "¿qué sale hoy?" u "organiza mi día".',
      inputSchema: {
        from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Día inicial YYYY-MM-DD en la zona de la marca. Por defecto, hoy.'),
        days: z.number().int().min(1).max(31).optional().describe('Cuántos días incluir. Por defecto 1.'),
        brand_id: z.uuid().optional().describe('Solo esta marca (id de list_brands). Sin él, todas.'),
      },
      annotations: { readOnlyHint: true },
    },
    ({ from, days, brand_id }) =>
      safe(async () => {
        const tz = brand_id ? await readBrandTimezone(db, brand_id) : TEAM_TZ
        if (!tz) return 'Marca no encontrada.'
        const range = agendaRange(from ?? dayKeyInTz(new Date().toISOString(), tz), days ?? 1, tz)
        return formatAgenda(await readAgenda(db, { ...range, brandId: brand_id }), range.label)
      }),
  )

  server.registerTool(
    'get_post',
    {
      title: 'Detalle de publicación',
      description: 'Texto completo, fecha, estado por red, enlace y números (vistas, alcance, me gusta, comentarios, compartidos, guardados) de una publicación. Úsala para "¿cómo va tal publicación?".',
      inputSchema: { post_id: z.uuid().describe('Id de la publicación (aparece en get_agenda).') },
      annotations: { readOnlyHint: true },
    },
    ({ post_id }) =>
      safe(async () => {
        const post = await readPost(db, post_id)
        return post ? formatPost(post) : 'La publicación no existe o no es visible para tu cuenta.'
      }),
  )

  return server
}
```

- [ ] **Paso 4: Manejador (`handler.ts`)**

```ts
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { authenticate } from './auth'
import { unauthorized, type McpEnv } from './http'
import { buildServer } from './server'

/**
 * Sin sesión: cada petición trae su token y arma su propio servidor.
 * Así no hay estado en memoria que se pierda entre despliegues ni se mezcle entre personas.
 */
export async function handleMcp(req: Request, env: McpEnv): Promise<Response> {
  const auth = await authenticate(req, env)
  if (!auth) return unauthorized(env.siteUrl)
  const server = buildServer(auth.db)
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  // Con enableJsonResponse la respuesta sale completa; el servidor de esta petición no guarda nada más.
  return transport.handleRequest(req)
}
```

- [ ] **Paso 5: Revisar tipos**

Run: `pnpm --filter @programador/web typecheck`
Esperado: sin errores. Si `.returns<PostRow[]>()` choca con el tipo que infiere supabase-js para el `select` embebido, quitar `.returns` y convertir con `as unknown as PostRow[]` en una sola línea con un comentario. Si `z.uuid()` no existe en la versión de zod instalada, usar `z.string().uuid()`.

- [ ] **Paso 6: Commit**

```bash
git add apps/web/src/lib/mcp
git commit -m "feat(web): servidor MCP con list_brands, get_agenda y get_post

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 6: rutas de Next

**Archivos:**
- Crear: `apps/web/src/app/api/mcp/route.ts`
- Crear: `apps/web/src/app/.well-known/oauth-protected-resource/[[...path]]/route.ts`
- Crear: `apps/web/src/app/.well-known/oauth-authorization-server/[[...path]]/route.ts`

- [ ] **Paso 1: Ruta del MCP**

```ts
import { serverEnv } from '@/lib/env'
import { handleMcp } from '@/lib/mcp/handler'

export const dynamic = 'force-dynamic'

function env() {
  const e = serverEnv()
  return { siteUrl: e.SITE_URL, supabaseUrl: e.NEXT_PUBLIC_SUPABASE_URL, anonKey: e.NEXT_PUBLIC_SUPABASE_ANON_KEY }
}

export async function POST(req: Request) {
  return handleMcp(req, env())
}

export async function GET(req: Request) {
  return handleMcp(req, env())
}

export async function DELETE(req: Request) {
  return handleMcp(req, env())
}
```

- [ ] **Paso 2: Metadatos del recurso**

`apps/web/src/app/.well-known/oauth-protected-resource/[[...path]]/route.ts` (responde en `/.well-known/oauth-protected-resource` y en `/.well-known/oauth-protected-resource/api/mcp`):

```ts
import { serverEnv } from '@/lib/env'
import { protectedResourceMetadata } from '@/lib/mcp/http'

export const dynamic = 'force-dynamic'

export async function GET() {
  const e = serverEnv()
  return Response.json(protectedResourceMetadata({ siteUrl: e.SITE_URL, supabaseUrl: e.NEXT_PUBLIC_SUPABASE_URL }), {
    headers: { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' },
  })
}
```

- [ ] **Paso 3: Copia de los metadatos del servidor de autorización**

Algunos clientes buscan `/.well-known/oauth-authorization-server` en el dominio del recurso. Se responde con lo que publica Supabase. Si en la Tarea 1, paso 3, funcionó la otra URL, usar esa en `authorizationServerMetadataUrl`.

`apps/web/src/app/.well-known/oauth-authorization-server/[[...path]]/route.ts`:

```ts
import { serverEnv } from '@/lib/env'
import { authorizationServerMetadataUrl } from '@/lib/mcp/http'

export const dynamic = 'force-dynamic'

export async function GET() {
  const res = await fetch(authorizationServerMetadataUrl(serverEnv().NEXT_PUBLIC_SUPABASE_URL), { cache: 'no-store' })
  if (!res.ok) return Response.json({ error: 'No se pudieron leer los metadatos de Supabase.' }, { status: 502 })
  return Response.json(await res.json(), {
    headers: { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' },
  })
}
```

- [ ] **Paso 4: Probar en local**

Con Supabase local arriba y `.env.local` del panel cargado:

```bash
pnpm dev:web
```

En otra terminal:

```bash
curl -si -X POST http://localhost:3000/api/mcp -H 'content-type: application/json' -d '{}' | head -5
curl -s http://localhost:3000/.well-known/oauth-protected-resource/api/mcp
curl -s http://localhost:3000/.well-known/oauth-authorization-server | head -c 300
```

Esperado:
1. `HTTP/1.1 401` con `www-authenticate: Bearer resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/api/mcp"` (no una redirección 307 a `/login`).
2. JSON con `"authorization_servers":["http://127.0.0.1:54321/auth/v1"]`.
3. JSON de Supabase con `registration_endpoint`.

- [ ] **Paso 5: Commit**

```bash
git add apps/web/src/app/api/mcp apps/web/src/app/.well-known
git commit -m "feat(web): ruta /api/mcp y metadatos OAuth en .well-known

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 7: pantalla de autorización

**Archivos:**
- Crear: `apps/web/src/app/oauth/consent/page.tsx`
- Crear: `apps/web/src/app/oauth/consent/actions.ts`

Queda fuera del grupo `(app)`, así que no carga el menú del panel. El middleware la protege: sin sesión manda a `/login?next=/oauth/consent?authorization_id=…`.

- [ ] **Paso 1: Acciones**

```ts
'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

async function decide(formData: FormData, approve: boolean) {
  const id = String(formData.get('authorization_id') ?? '')
  const back = `/oauth/consent?authorization_id=${encodeURIComponent(id)}&error=1`
  if (!id) redirect(back)
  const supabase = await createClient()
  const { data: member } = await supabase.rpc('is_team_member')
  if (!member) redirect(back)
  const { data, error } = approve
    ? await supabase.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true })
    : await supabase.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true })
  if (error || !data?.redirect_url) redirect(back)
  redirect(data.redirect_url)
}

export async function approveConsent(formData: FormData) {
  await decide(formData, true)
}

export async function denyConsent(formData: FormData) {
  await decide(formData, false)
}
```

- [ ] **Paso 2: Página**

```tsx
import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { Button, Notice, Wordmark } from '@/components/ui'
import { createClient } from '@/lib/supabase/server'
import { approveConsent, denyConsent } from './actions'

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-6 rounded-float border border-line bg-surface p-6 shadow-pop">
        <Wordmark />
        {children}
      </div>
    </main>
  )
}

const RETRY = 'Vuelve a conectar el Planner desde Claude.'

export default async function ConsentPage({ searchParams }: { searchParams: Promise<{ authorization_id?: string; error?: string }> }) {
  const { authorization_id: id, error: failed } = await searchParams
  if (!id) return <Shell><Notice tone="danger">Falta el identificador de la autorización. {RETRY}</Notice></Shell>

  const supabase = await createClient()
  const { data: member } = await supabase.rpc('is_team_member')
  if (!member) return <Shell><Notice tone="danger">Tu correo no está en la lista del equipo.</Notice></Shell>

  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id)
  if (error || !data) return <Shell><Notice tone="danger">La solicitud no es válida o ya venció. {RETRY}</Notice></Shell>
  if (!('authorization_id' in data)) redirect(data.redirect_url)

  return (
    <Shell>
      <div className="space-y-2">
        <h1 className="text-title text-fg">Conectar {data.client.name || 'Claude'}</h1>
        <p className="text-subtitle text-muted">
          Quiere acceder al Planner con tu cuenta ({data.user.email}). Podrá ver marcas, calendario y publicaciones, y preparar borradores.
          Para publicar o eliminar siempre te pedirá confirmación.
        </p>
      </div>
      {failed && <Notice tone="danger">No se pudo completar. Intenta de nuevo o {RETRY.toLowerCase()}</Notice>}
      <form className="space-y-2">
        <input type="hidden" name="authorization_id" value={id} />
        <Button type="submit" variant="primary" size="lg" formAction={approveConsent} className="w-full">Permitir</Button>
        <Button type="submit" variant="ghost" formAction={denyConsent} className="w-full">Rechazar</Button>
      </form>
    </Shell>
  )
}
```

- [ ] **Paso 3: Revisar tipos y lint**

Run: `pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Esperado: sin errores. Si `denyAuthorization` no acepta `{ skipBrowserRedirect }` en esta versión, revisar su firma en `node_modules/@supabase/auth-js/dist/module/lib/types.d.ts` y ajustar la llamada.

- [ ] **Paso 4: Commit**

```bash
git add apps/web/src/app/oauth
git commit -m "feat(web): pantalla para autorizar a Claude

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 8: prueba de integración del MCP

Corre el manejador real contra Supabase local con un token de sesión (mismo tipo de JWT que emite el servidor OAuth). No pasa por el flujo OAuth del navegador, que se prueba a mano en la Tarea 9.

**Archivos:**
- Modificar: `apps/web/vitest.config.ts`
- Crear: `apps/web/vitest.integration.config.ts`
- Modificar: `apps/web/package.json`, `package.json` (raíz)
- Crear: `apps/web/src/lib/mcp/handler.int.test.ts`

- [ ] **Paso 1: Configuración**

`apps/web/vitest.config.ts`: las pruebas normales ignoran las de integración.

```ts
import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { passWithNoTests: true, environment: 'node', include: ['src/**/*.test.ts'], exclude: ['src/**/*.int.test.ts', 'node_modules/**'] },
})
```

`apps/web/vitest.integration.config.ts`:

```ts
import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { environment: 'node', include: ['src/**/*.int.test.ts'], testTimeout: 20000, fileParallelism: false },
})
```

`apps/web/package.json`, en `scripts`:

```json
"test:integration": "vitest run -c vitest.integration.config.ts"
```

`package.json` (raíz), en `scripts`:

```json
"test:web-int": "scripts/with-supabase-env.sh pnpm --filter @programador/web test:integration"
```

- [ ] **Paso 2: Escribir la prueba**

```ts
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { createServiceClient } from '@programador/db'
import { handleMcp } from './handler'

const url = process.env.API_URL!
const anonKey = process.env.ANON_KEY!
const serviceKey = process.env.SERVICE_ROLE_KEY!
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url ?? '')) {
  throw new Error(`La prueba del MCP solo corre contra Supabase local (API_URL=${url}).`)
}
const admin = createServiceClient(url, serviceKey)
const env = { siteUrl: 'http://localhost:3000', supabaseUrl: url, anonKey }

async function tokenFor(allowed: boolean): Promise<string> {
  const email = `mcp-${randomUUID()}@example.com`
  const password = 'test-password-123'
  if (allowed) {
    const { error } = await admin.from('allowed_emails').insert({ email })
    if (error) throw error
  }
  const { error: createErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (createErr) throw createErr
  const client = createClient(url, anonKey, { auth: { persistSession: false } })
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error || !data.session) throw error ?? new Error('sin sesión')
  return data.session.access_token
}

let nextId = 1
async function call(token: string | null, method: string, params: Record<string, unknown> = {}) {
  const res = await handleMcp(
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
  )
  return res
}

async function toolText(token: string, name: string, args: Record<string, unknown> = {}): Promise<string> {
  const res = await call(token, 'tools/call', { name, arguments: args })
  expect(res.status).toBe(200)
  const body = await res.json()
  return body.result.content[0].text as string
}

let member: string
let outsider: string
let brandId: string
const brandName = `MCP prueba ${randomUUID().slice(0, 8)}`

beforeAll(async () => {
  member = await tokenFor(true)
  outsider = await tokenFor(false)
  const { data, error } = await admin.from('brands').insert({ name: brandName }).select('id').single()
  if (error) throw error
  brandId = data.id
})

afterAll(async () => {
  if (brandId) await admin.from('brands').delete().eq('id', brandId)
})

describe('handleMcp', () => {
  it('sin token responde 401 con la URL de los metadatos', async () => {
    const res = await call(null, 'tools/list')
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toContain('resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/api/mcp"')
  })

  it('con token inválido responde 401', async () => {
    const res = await call('no-es-un-token', 'tools/list')
    expect(res.status).toBe(401)
  })

  it('initialize devuelve el servidor planner', async () => {
    const res = await call(member, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'prueba', version: '0' },
    })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.result.serverInfo.name).toBe('planner')
  })

  it('lista las tres herramientas de solo lectura', async () => {
    const res = await call(member, 'tools/list')
    const body = await res.json()
    const tools = body.result.tools as { name: string; annotations?: { readOnlyHint?: boolean } }[]
    expect(tools.map((t) => t.name).sort()).toEqual(['get_agenda', 'get_post', 'list_brands'])
    expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true)
  })

  it('list_brands muestra la marca a quien es del equipo', async () => {
    expect(await toolText(member, 'list_brands')).toContain(`${brandName} (id ${brandId}`)
  })

  it('list_brands no muestra nada a quien no es del equipo', async () => {
    expect(await toolText(outsider, 'list_brands')).not.toContain(brandName)
  })

  it('get_agenda de una marca sin publicaciones', async () => {
    expect(await toolText(member, 'get_agenda', { brand_id: brandId, from: '2030-01-01', days: 2 })).toBe(
      'No hay publicaciones con fecha en 2030-01-01 al 2030-01-02.',
    )
  })

  it('get_agenda con una marca que no existe', async () => {
    expect(await toolText(member, 'get_agenda', { brand_id: randomUUID() })).toBe('Marca no encontrada.')
  })

  it('get_post de un id que no existe', async () => {
    expect(await toolText(member, 'get_post', { post_id: randomUUID() })).toBe('La publicación no existe o no es visible para tu cuenta.')
  })
})
```

- [ ] **Paso 3: Correr las pruebas**

Run: `pnpm test:web-int`
Esperado: PASS (9 pruebas). Si `brands` exige más columnas al insertar, revisar `packages/db/src/types.ts` y agregarlas. Si `allowed_emails` choca por un trigger, copiar la forma de `packages/db/tests/helpers.ts`.

Run: `pnpm --filter @programador/web test`
Esperado: las pruebas normales siguen pasando y no corren las `.int.test.ts`.

- [ ] **Paso 4: Commit**

```bash
git add apps/web/vitest.config.ts apps/web/vitest.integration.config.ts apps/web/package.json package.json apps/web/src/lib/mcp/handler.int.test.ts
git commit -m "test(web): prueba de integración del MCP contra Supabase local

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

---

### Tarea 9: flujo OAuth completo en local

Prueba a mano: esto es lo que hará la app de Claude.

- [ ] **Paso 1: Levantar el panel**

`pnpm dev:web` con Supabase local arriba.

- [ ] **Paso 2: Conectar con MCP Inspector**

```bash
npx @modelcontextprotocol/inspector
```

En el Inspector: transporte "Streamable HTTP", URL `http://localhost:3000/api/mcp`, "Open Auth Settings" → "Quick OAuth Flow".

Esperado, en orden:
1. El Inspector registra un cliente en Supabase (registro dinámico) sin error.
2. Abre `http://localhost:3000/login?next=/oauth/consent?authorization_id=…`. Entrar con `equipo@example.com` (si no tiene contraseña: "Primera vez u olvidé mi contraseña" y abrir el correo en Mailpit, http://127.0.0.1:54324).
3. Después del login, regresa a la pantalla "Conectar …" con Permitir y Rechazar.
4. "Permitir" regresa al Inspector con el token.
5. "List Tools" muestra las tres. `list_brands` responde con las marcas locales.

- [ ] **Paso 3: Probar Rechazar**

Repetir la conexión y elegir "Rechazar". Esperado: el Inspector muestra `access_denied` y no obtiene token.

- [ ] **Paso 4: Probar con Claude Code en local**

```bash
claude mcp add --transport http planner-local http://localhost:3000/api/mcp
```

En una sesión de Claude Code: `/mcp` → autenticar `planner-local` → pedir "¿qué marcas hay en el Planner?". Esperado: responde con las marcas locales. Al terminar: `claude mcp remove planner-local`.

- [ ] **Paso 5: Anotar lo que se encontró**

Si algo no se comportó como el plan supone (ruta de metadatos de Supabase, `next` del login, firma de las funciones OAuth), corregirlo en el código, repetir el paso y anotarlo en la sección "Resultado de 0a" del diseño (Tarea 10, paso 6).

---

### Tarea 10: producción y prueba desde las apps de Claude

Requiere que la persona diga "Despliega". No hay migraciones en esta etapa.

- [ ] **Paso 1: La persona configura Supabase (nube)**

En el panel de Supabase del proyecto `uakhgvrxjucjfzybkqch`:
1. Authentication → URL Configuration: confirmar que **Site URL** es `https://77-42-14-27.sslip.io`.
2. Authentication → OAuth Server: activar **OAuth Server**, poner **Authorization Path** `/oauth/consent` y activar **Allow Dynamic OAuth Apps**.

Verificación (desde la Mac):

```bash
curl -s https://uakhgvrxjucjfzybkqch.supabase.co/.well-known/oauth-authorization-server/auth/v1 | head -c 300
```

Esperado: JSON con `registration_endpoint`.

- [ ] **Paso 2: Desplegar (solo con "Despliega")**

```bash
scripts/deploy.sh 77.42.14.27
```

- [ ] **Paso 3: Verificar en producción**

```bash
curl -si -X POST https://77-42-14-27.sslip.io/api/mcp -H 'content-type: application/json' -d '{}' | head -5
curl -s https://77-42-14-27.sslip.io/.well-known/oauth-protected-resource/api/mcp
```

Esperado: 401 con `www-authenticate` que apunta a `https://77-42-14-27.sslip.io/.well-known/oauth-protected-resource/api/mcp`, y metadatos con `authorization_servers` = `https://uakhgvrxjucjfzybkqch.supabase.co/auth/v1`.

- [ ] **Paso 4: Conectar desde claude.ai y el celular**

La persona, en claude.ai (navegador): Ajustes → Conectores → Agregar conector personalizado → nombre "Planner", URL `https://77-42-14-27.sslip.io/api/mcp` → Conectar → login del Planner → Permitir.

Luego, en la app del celular y en la de escritorio, en un chat nuevo con el conector activo:
- "¿Qué marcas hay en el Planner?" → lista real con cuentas.
- "¿Qué sale hoy?" → agenda de hoy.
- "¿Cómo va [publicación de la agenda]?" → detalle con números.

Si el registro dinámico falla en claude.ai (plan B del diseño): en Supabase → Authentication → OAuth Apps, crear un cliente con la URL de regreso que indique la pantalla del conector, y poner Client ID y Secret en "Ajustes avanzados" del conector.

- [ ] **Paso 5: Conectar desde Claude Code**

```bash
claude mcp add --transport http --scope user planner https://77-42-14-27.sslip.io/api/mcp
```

`/mcp` → autenticar → "¿qué sale hoy en el Planner?".

- [ ] **Paso 6: Anotar el resultado en el diseño**

Agregar al final de `docs/specs/2026-11-18-mcp-planner.md`:

```markdown
## Resultado de 0a (AAAA-MM-DD)

- claude.ai web: funciona / falla (detalle)
- App del celular: funciona / falla (detalle)
- App de escritorio: funciona / falla (detalle)
- Claude Code: funciona / falla (detalle)
- Registro de cliente: dinámico / manual (plan B)
- Ajustes respecto al plan: …
```

Con las fechas y resultados reales, sin dejar las opciones sin elegir.

```bash
git add docs/specs/2026-11-18-mcp-planner.md
git commit -m "docs: resultado de la etapa 0a del MCP

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

Con 0a funcionando desde el celular, se escribe el plan de 0b (código compartido, consultas restantes, borradores y registro de actividad).
