# TikTok vía Zernio: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Programar TikTok desde el editor del panel; el worker publica con la API de Zernio.

**Architecture:** Un adaptador `Publisher` nuevo (`packages/publishers/src/tiktok`) que usa un cliente HTTP mínimo de Zernio y encaja en el motor existente (commit + reintentos idempotentes + sondeo del link). Las cuentas TikTok se ligan a una marca desde una página nueva que lista las cuentas de Zernio. La llave de Zernio se guarda como el token de la cuenta en Vault, así el loader del worker no cambia.

**Tech Stack:** TypeScript, vitest + msw (publishers), Next.js 15 server actions, Supabase, Node fetch.

Spec: `docs/specs/2026-10-29-tiktok-zernio-design.md`.

## Reglas del repo (todas las tareas)

- Todo el texto visible y los comentarios en español, con el estilo del código vecino (comentarios escasos, nombres en inglés).
- **Nunca** `supabase db reset`, **nunca** `next build`/`pnpm build` en la Mac (rompe el servidor de desarrollo del usuario).
- Nunca imprimir ni escribir secretos (la llave de Zernio). No publicar en cuentas reales.
- Comandos: `pnpm --filter @programador/publishers test`, `pnpm --filter @programador/worker test`, `pnpm --filter web test`, `pnpm --filter web typecheck`, `pnpm --filter web lint`.
- Commit al final de cada tarea, mensaje en español terminado en `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Archivos

- Crear `packages/publishers/src/tiktok/rules.ts` — formatos, opciones y validación (sin dependencias de Node, se usa en el navegador).
- Crear `packages/publishers/src/zernio/client.ts` — cliente HTTP de Zernio.
- Crear `packages/publishers/src/tiktok/publisher.ts` — adaptador.
- Modificar `packages/publishers/src/rules.ts`, `src/index.ts` — registrar TikTok.
- Tests: `packages/publishers/tests/tiktok/rules.test.ts`, `tests/tiktok/publisher.test.ts`, `tests/zernio/client.test.ts`.
- Modificar `apps/worker/src/index.ts` — publisher de TikTok.
- Modificar `apps/web/src/lib/posts/content-type.ts` (+ test), `app/(app)/posts/post-editor.tsx`, `app/(app)/posts/actions.ts`, `lib/posts/queries.ts`, `app/(app)/posts/[postId]/page.tsx` — tipos y opciones de TikTok.
- Crear `apps/web/src/lib/zernio.ts`, `app/(app)/brands/[id]/connect/tiktok/{page.tsx,actions.ts}`; modificar `lib/env.ts`, `lib/accounts.ts`, `app/(app)/brands/[id]/page.tsx`.
- Crear `scripts/zernio-key.sh`.

---

### Task 1: Reglas de TikTok

**Files:** Create `packages/publishers/src/tiktok/rules.ts`, `packages/publishers/tests/tiktok/rules.test.ts`; Modify `packages/publishers/src/rules.ts`.

- [ ] **Step 1: Test que falla** — `tests/tiktok/rules.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { readTikTokOptions, validateTikTok } from '../../src/tiktok/rules'
import type { MediaMeta, TargetDraft } from '../../src/types'

const img = (o: Partial<MediaMeta> = {}): MediaMeta => ({ kind: 'image', mime: 'image/jpeg', width: 1080, height: 1920, durationSec: null, sizeBytes: 1000, videoCodec: null, ...o })
const vid = (o: Partial<MediaMeta> = {}): MediaMeta => ({ kind: 'video', mime: 'video/mp4', width: 1080, height: 1920, durationSec: 30, sizeBytes: 1000, videoCodec: 'h264', ...o })
const draft = (format: TargetDraft['format'], media: MediaMeta[], caption = 'Hola'): TargetDraft => ({ format, caption, options: {}, media })
const codes = (d: TargetDraft) => validateTikTok(d).map((i) => `${i.severity}:${i.code}`)

describe('validateTikTok', () => {
  it('video vertical válido no tiene avisos', () => {
    expect(codes(draft('video', [vid()]))).toEqual([])
  })
  it('video: uno solo, 3 s a 10 min, aviso si no es 9:16', () => {
    expect(codes(draft('video', [vid(), vid()]))).toContain('error:media_count')
    expect(codes(draft('video', [vid({ durationSec: 2 })]))).toContain('error:video_duration')
    expect(codes(draft('video', [vid({ durationSec: 601 })]))).toContain('error:video_duration')
    expect(codes(draft('video', [vid({ width: 1080, height: 1080 })]))).toContain('warning:ratio')
    expect(codes(draft('video', [vid({ mime: 'video/x-msvideo' })]))).toContain('error:video_mime')
  })
  it('fotos: 1 a 35 imágenes, sin videos, hasta 20 MB', () => {
    expect(codes(draft('photo_carousel', [img(), img()]))).toEqual([])
    expect(codes(draft('photo_carousel', []))).toContain('error:media_count')
    expect(codes(draft('photo_carousel', Array.from({ length: 36 }, () => img())))).toContain('error:media_count')
    expect(codes(draft('photo_carousel', [img(), vid()]))).toContain('error:media_kind')
    expect(codes(draft('photo_carousel', [img({ sizeBytes: 21 * 1024 * 1024 })]))).toContain('error:image_size')
  })
  it('límite de texto: 2,200 en video y 4,000 en fotos', () => {
    expect(codes(draft('video', [vid()], 'a'.repeat(2201)))).toContain('error:caption_length')
    expect(codes(draft('photo_carousel', [img()], 'a'.repeat(2201)))).toEqual([])
    expect(codes(draft('photo_carousel', [img()], 'a'.repeat(4001)))).toContain('error:caption_length')
  })
  it('formato que TikTok no publica', () => {
    expect(codes(draft('reel', [vid()]))).toEqual(['error:format'])
  })
})

describe('readTikTokOptions', () => {
  it('usa los valores por defecto y descarta lo inválido', () => {
    expect(readTikTokOptions({})).toEqual({ privacy: 'PUBLIC_TO_EVERYONE', allowComment: true, allowDuet: true, allowStitch: true })
    expect(readTikTokOptions({ tiktok: { privacy: 'SELF_ONLY', allowComment: false, allowDuet: 'x' } })).toEqual({ privacy: 'SELF_ONLY', allowComment: false, allowDuet: true, allowStitch: true })
    expect(readTikTokOptions({ tiktok: { privacy: 'OTRA' } }).privacy).toBe('PUBLIC_TO_EVERYONE')
  })
})
```

- [ ] **Step 2:** `pnpm --filter @programador/publishers test tests/tiktok/rules.test.ts` → falla (no existe el módulo).

- [ ] **Step 3: Implementación** — `src/tiktok/rules.ts`:

```ts
import { formatDuration, isNineSixteen, MB } from '../media'
import type { Format, Issue, TargetDraft } from '../types'

export const TIKTOK_FORMATS = ['video', 'photo_carousel'] as const satisfies readonly Format[]

export const TIKTOK_PRIVACY = ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'] as const
export type TikTokPrivacy = (typeof TIKTOK_PRIVACY)[number]

/** Opciones que TikTok exige poder elegir; se guardan en post_targets.options.tiktok. */
export interface TikTokOptions {
  privacy: TikTokPrivacy
  allowComment: boolean
  allowDuet: boolean
  allowStitch: boolean
}

export const DEFAULT_TIKTOK_OPTIONS: TikTokOptions = { privacy: 'PUBLIC_TO_EVERYONE', allowComment: true, allowDuet: true, allowStitch: true }

export function readTikTokOptions(options: Record<string, unknown>): TikTokOptions {
  const raw = (options.tiktok ?? {}) as Record<string, unknown>
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)
  return {
    privacy: (TIKTOK_PRIVACY as readonly unknown[]).includes(raw.privacy) ? (raw.privacy as TikTokPrivacy) : DEFAULT_TIKTOK_OPTIONS.privacy,
    allowComment: bool(raw.allowComment, true),
    allowDuet: bool(raw.allowDuet, true),
    allowStitch: bool(raw.allowStitch, true),
  }
}

const VIDEO_MIMES = ['video/mp4', 'video/quicktime', 'video/webm']
const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp']

/** Requisitos de TikTok según la documentación de Zernio (revisada 2026-10-29). */
export function validateTikTok(t: TargetDraft): Issue[] {
  const issues: Issue[] = []
  const error = (code: string, message: string) => issues.push({ severity: 'error', code, message })
  const warning = (code: string, message: string) => issues.push({ severity: 'warning', code, message })

  if (!(TIKTOK_FORMATS as readonly string[]).includes(t.format)) {
    error('format', `TikTok no publica el formato "${t.format}".`)
    return issues
  }
  const length = [...t.caption].length

  if (t.format === 'video') {
    if (length > 2200) error('caption_length', 'El texto pasa del límite de TikTok (2,200 caracteres).')
    if (t.media.length !== 1 || t.media[0].kind !== 'video') {
      error('media_count', 'Un video de TikTok lleva exactamente un video.')
      return issues
    }
    const m = t.media[0]
    const d = m.durationSec ?? 0
    if (d < 3 || d > 600) error('video_duration', `El video debe durar entre ${formatDuration(3)} y ${formatDuration(600)}.`)
    if (!VIDEO_MIMES.includes(m.mime)) error('video_mime', 'TikTok acepta videos MP4, MOV o WebM.')
    if (m.sizeBytes > 4096 * MB) error('video_size', 'El video pesa más de 4 GB.')
    if (!isNineSixteen(m)) warning('ratio', 'TikTok se ve mejor con video vertical 9:16.')
    return issues
  }

  if (length > 4000) error('caption_length', 'El texto pasa del límite de TikTok para fotos (4,000 caracteres).')
  if (t.media.length < 1 || t.media.length > 35) error('media_count', 'Las fotos de TikTok llevan de 1 a 35 imágenes.')
  if (t.media.some((m) => m.kind !== 'image')) error('media_kind', 'En TikTok no se mezclan fotos y videos; para video usa el tipo Video.')
  const images = t.media.filter((m) => m.kind === 'image')
  if (images.some((m) => !IMAGE_MIMES.includes(m.mime))) error('image_mime', 'TikTok acepta imágenes JPG, PNG o WebP.')
  if (images.some((m) => m.sizeBytes > 20 * MB)) error('image_size', 'Alguna imagen pesa más de 20 MB.')
  if (images.some((m) => !isNineSixteen(m))) warning('ratio', 'TikTok recomienda fotos verticales 9:16.')
  return issues
}
```

En `src/rules.ts`: importar `TIKTOK_FORMATS, validateTikTok` (y reexportar junto con `DEFAULT_TIKTOK_OPTIONS, TIKTOK_PRIVACY, readTikTokOptions` y los tipos `TikTokOptions, TikTokPrivacy`), poner `tiktok: TIKTOK_FORMATS` en `FORMATS_BY_NETWORK` y en `validateDraft` agregar `if (network === 'tiktok') return validateTikTok(draft)`. En `src/index.ts` agregar `export * from './tiktok/rules'`.

- [ ] **Step 4:** Correr el test → pasa. Correr toda la suite de publishers (`tests/rules-entry.test.ts` puede esperar que tiktok no tenga formatos: actualízalo a los nuevos).
- [ ] **Step 5: Commit** `feat(publishers): reglas de TikTok`.

---

### Task 2: Cliente de Zernio

**Files:** Create `packages/publishers/src/zernio/client.ts`, `packages/publishers/tests/zernio/client.test.ts`; Modify `src/index.ts` (`export * from './zernio/client'`).

- [ ] **Step 1: Test que falla:**

```ts
import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { createZernioClient, ZERNIO_API, ZernioError } from '../../src/zernio/client'
import { server, useMsw } from '../msw'

useMsw()
const zernio = createZernioClient('sk_test')

describe('cliente de Zernio', () => {
  it('lista cuentas con la llave en Authorization', async () => {
    server.use(http.get(`${ZERNIO_API}/accounts`, ({ request }) => {
      expect(request.headers.get('authorization')).toBe('Bearer sk_test')
      expect(new URL(request.url).searchParams.get('platform')).toBe('tiktok')
      return HttpResponse.json({ accounts: [{ _id: 'a1', platform: 'tiktok', username: 'freepiio', displayName: 'Freepiio', isActive: true }] })
    }))
    expect(await zernio.listAccounts('tiktok')).toEqual([{ _id: 'a1', platform: 'tiktok', username: 'freepiio', displayName: 'Freepiio', isActive: true }])
  })

  it('crea con Idempotency-Key y devuelve el código (207 = alguna red falló)', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, async ({ request }) => {
      expect(request.headers.get('idempotency-key')).toBe('k1')
      expect(await request.json()).toMatchObject({ publishNow: true })
      return HttpResponse.json({ post: { _id: 'p1', status: 'failed', platforms: [] } }, { status: 207 })
    }))
    expect(await zernio.createPost({ publishNow: true }, 'k1')).toEqual({ status: 207, post: { _id: 'p1', status: 'failed', platforms: [] } })
  })

  it('getPost acepta { post } o el objeto suelto', async () => {
    server.use(http.get(`${ZERNIO_API}/posts/p1`, () => HttpResponse.json({ post: { _id: 'p1', status: 'published', platforms: [] } })))
    expect((await zernio.getPost('p1'))._id).toBe('p1')
    server.use(http.get(`${ZERNIO_API}/posts/p2`, () => HttpResponse.json({ _id: 'p2', status: 'published', platforms: [] })))
    expect((await zernio.getPost('p2'))._id).toBe('p2')
  })

  it('los 4xx/5xx lanzan ZernioError con el código y el mensaje', async () => {
    server.use(http.get(`${ZERNIO_API}/accounts`, () => HttpResponse.json({ error: 'Invalid API key' }, { status: 401 })))
    await expect(zernio.listAccounts('tiktok')).rejects.toMatchObject({ name: 'ZernioError', status: 401, message: 'Invalid API key' })
    expect(new ZernioError('x', 500, null)).toBeInstanceOf(Error)
  })
})
```

- [ ] **Step 2:** Correr → falla.
- [ ] **Step 3: Implementación:**

```ts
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
```

- [ ] **Step 4:** Correr → pasa.
- [ ] **Step 5: Commit** `feat(publishers): cliente de Zernio`.

---

### Task 3: Adaptador de TikTok

**Files:** Create `packages/publishers/src/tiktok/publisher.ts`, `packages/publishers/tests/tiktok/publisher.test.ts`; Modify `src/index.ts` (`export * from './tiktok/publisher'`).

Contrato: `createTikTokPublisher(makeClient = createZernioClient)`. `ctx.accessToken` es la llave de Zernio; `ctx.accountId` es el `_id` de la cuenta en Zernio.

Estados del checkpoint:
- `{ step: 'committing', key }`: el motor lo guarda antes de la llamada; cada intento (con o sin `fresh`) manda `POST /posts` con esa misma `Idempotency-Key`.
- `{ step: 'resolving', postId, externalId, polls }`: ya salió o sigue en proceso; se consulta `GET /posts/{postId}`.

- [ ] **Step 1: Test que falla:**

```ts
import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { createTikTokPublisher } from '../../src/tiktok/publisher'
import { ZERNIO_API } from '../../src/zernio/client'
import type { Checkpoint, MediaInput, PublishResult, TargetInput } from '../../src/types'
import { server, useMsw } from '../msw'

useMsw()
const tt = createTikTokPublisher()
const ctx = { accessToken: 'sk_test', accountId: 'acc1', meta: { via: 'zernio' } }
const vid: MediaInput = { kind: 'video', mime: 'video/mp4', width: 1080, height: 1920, durationSec: 20, sizeBytes: 1, videoCodec: 'h264', url: 'https://r2/v.mp4' }
const img = (n: number): MediaInput => ({ kind: 'image', mime: 'image/jpeg', width: 1080, height: 1920, durationSec: null, sizeBytes: 1, videoCodec: null, url: `https://r2/${n}.jpg` })
const target = (format: TargetInput['format'], media: MediaInput[], caption = 'Hola #viaje', options: Record<string, unknown> = {}): TargetInput => ({ format, caption, options, media })
const cp = (r: PublishResult) => (r.kind === 'pending' ? r.checkpoint : null) as Checkpoint
const entry = (o: Record<string, unknown>) => ({ platform: 'tiktok', ...o })

describe('TikTok vía Zernio', () => {
  it('primero pide el punto sin retorno con una llave de idempotencia', async () => {
    const r = await tt.publish(target('video', [vid]), ctx, null)
    expect(r).toMatchObject({ kind: 'pending', commit: true, retryInSec: 0, checkpoint: { step: 'committing' } })
    expect(typeof (cp(r) as { key: string }).key).toBe('string')
  })

  it('video: manda publishNow con tiktokSettings y termina con el link', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, async ({ request }) => {
      expect(request.headers.get('idempotency-key')).toBe('k1')
      expect(await request.json()).toEqual({
        content: 'Hola #viaje',
        mediaItems: [{ type: 'video', url: 'https://r2/v.mp4' }],
        platforms: [{ platform: 'tiktok', accountId: 'acc1' }],
        tiktokSettings: { privacy_level: 'SELF_ONLY', allow_comment: false, allow_duet: true, allow_stitch: true, content_preview_confirmed: true, express_consent_given: true },
        publishNow: true,
      })
      return HttpResponse.json({ post: { _id: 'p1', status: 'published', platforms: [entry({ status: 'published', platformPostId: '7300', platformPostUrl: 'https://www.tiktok.com/@freepiio/video/7300' })] } }, { status: 201 })
    }))
    const t = target('video', [vid], 'Hola #viaje', { tiktok: { privacy: 'SELF_ONLY', allowComment: false } })
    expect(await tt.publish(t, ctx, { step: 'committing', key: 'k1', fresh: true })).toEqual({ kind: 'done', externalId: '7300', permalink: 'https://www.tiktok.com/@freepiio/video/7300' })
  })

  it('fotos: título corto sin hashtags y el texto completo en description', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, async ({ request }) => {
      const body = (await request.json()) as { content: string; mediaItems: unknown[]; tiktokSettings: Record<string, unknown> }
      expect(body.content).toBe('Fin de semana en la costa')
      expect(body.mediaItems).toEqual([{ type: 'image', url: 'https://r2/1.jpg' }, { type: 'image', url: 'https://r2/2.jpg' }])
      expect(body.tiktokSettings).toEqual({
        privacy_level: 'PUBLIC_TO_EVERYONE', allow_comment: true, media_type: 'photo', photo_cover_index: 0,
        description: 'Fin de semana en la costa #viaje https://x.com\nSegunda línea', auto_add_music: true,
        content_preview_confirmed: true, express_consent_given: true,
      })
      return HttpResponse.json({ post: { _id: 'p2', status: 'published', platforms: [entry({ status: 'published', platformPostId: '7301', platformPostUrl: 'https://www.tiktok.com/@x/photo/7301' })] } }, { status: 201 })
    }))
    const t = target('photo_carousel', [img(1), img(2)], 'Fin de semana en la costa #viaje https://x.com\nSegunda línea')
    expect(await tt.publish(t, ctx, { step: 'committing', key: 'k2', fresh: true })).toMatchObject({ kind: 'done', externalId: '7301' })
  })

  it('publicado sin link todavía: espera y consulta hasta que llega', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, () => HttpResponse.json({ post: { _id: 'p3', status: 'published', platforms: [entry({ status: 'published', platformPostId: null, platformPostUrl: null })] } }, { status: 201 })))
    const r1 = await tt.publish(target('video', [vid]), ctx, { step: 'committing', key: 'k3', fresh: true })
    expect(r1).toEqual({ kind: 'pending', checkpoint: { step: 'resolving', postId: 'p3', externalId: null, polls: 0 }, retryInSec: 60 })
    server.use(http.get(`${ZERNIO_API}/posts/p3`, () => HttpResponse.json({ post: { _id: 'p3', status: 'published', platforms: [entry({ status: 'published', platformPostId: '7302', platformPostUrl: 'https://www.tiktok.com/@x/video/7302' })] } })))
    expect(await tt.publish(target('video', [vid]), ctx, cp(r1))).toEqual({ kind: 'done', externalId: '7302', permalink: 'https://www.tiktok.com/@x/video/7302' })
  })

  it('tras 20 consultas sin link lo da por publicado sin link', async () => {
    server.use(http.get(`${ZERNIO_API}/posts/p4`, () => HttpResponse.json({ post: { _id: 'p4', status: 'published', platforms: [entry({ status: 'published' })] } })))
    expect(await tt.publish(target('video', [vid]), ctx, { step: 'resolving', postId: 'p4', externalId: null, polls: 19 })).toEqual({ kind: 'done', externalId: null, permalink: null })
  })

  it('Zernio dice que falló: deshace el compromiso para reintentar con otra llave', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, () => HttpResponse.json({ post: { _id: 'p5', status: 'failed', platforms: [entry({ status: 'failed', error: 'Video too short', errorCategory: 'user_content' })] } }, { status: 207 })))
    expect(await tt.publish(target('video', [vid]), ctx, { step: 'committing', key: 'k5', fresh: true })).toEqual({
      kind: 'error', category: 'content', message: 'TikTok rechazó la publicación: Video too short', notApplied: true, revertTo: null,
    })
  })

  it('cuenta vencida en Zernio pausa la cuenta', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, () => HttpResponse.json({ post: { _id: 'p6', status: 'failed', platforms: [entry({ status: 'failed', error: 'Token expired', errorCategory: 'auth_expired' })] } }, { status: 207 })))
    expect(await tt.publish(target('video', [vid]), ctx, { step: 'committing', key: 'k6', fresh: true })).toMatchObject({ kind: 'error', category: 'account', notApplied: true })
  })

  it('llave inválida (401) es error de cuenta sin publicar', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, () => HttpResponse.json({ error: 'Invalid API key' }, { status: 401 })))
    expect(await tt.publish(target('video', [vid]), ctx, { step: 'committing', key: 'k7', fresh: true })).toMatchObject({ kind: 'error', category: 'account', notApplied: true, revertTo: null })
  })

  it('400 o 409 es error de contenido sin publicar', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, () => HttpResponse.json({ error: 'Duplicate content' }, { status: 409 })))
    expect(await tt.publish(target('video', [vid]), ctx, { step: 'committing', key: 'k8', fresh: true })).toMatchObject({ kind: 'error', category: 'content', notApplied: true })
  })

  it('5xx o red: transitorio y conserva la llave (el reintento no duplica)', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, () => HttpResponse.json({ error: 'boom' }, { status: 502 })))
    const r = await tt.publish(target('video', [vid]), ctx, { step: 'committing', key: 'k9', fresh: true })
    expect(r).toMatchObject({ kind: 'error', category: 'transient', retryInSec: 60 })
    expect(r).not.toHaveProperty('notApplied')
    server.use(http.post(`${ZERNIO_API}/posts`, () => HttpResponse.error()))
    expect(await tt.publish(target('video', [vid]), ctx, { step: 'committing', key: 'k9' })).toMatchObject({ kind: 'error', category: 'transient' })
  })

  it('sigue en proceso: consulta más tarde', async () => {
    server.use(http.post(`${ZERNIO_API}/posts`, () => HttpResponse.json({ post: { _id: 'p10', status: 'publishing', platforms: [entry({ status: 'processing' })] } }, { status: 201 })))
    expect(await tt.publish(target('video', [vid]), ctx, { step: 'committing', key: 'k10', fresh: true })).toEqual({
      kind: 'pending', checkpoint: { step: 'resolving', postId: 'p10', externalId: null, polls: 0 }, retryInSec: 60,
    })
  })

  it('en proceso por más de 40 consultas: revisión', async () => {
    server.use(http.get(`${ZERNIO_API}/posts/p11`, () => HttpResponse.json({ post: { _id: 'p11', status: 'publishing', platforms: [entry({ status: 'processing' })] } })))
    expect(await tt.publish(target('video', [vid]), ctx, { step: 'resolving', postId: 'p11', externalId: null, polls: 39 })).toMatchObject({ kind: 'error', category: 'uncertain' })
  })
})
```

- [ ] **Step 2:** Correr → falla.
- [ ] **Step 3: Implementación:**

```ts
import { randomUUID } from 'node:crypto'
import { createZernioClient, ZernioError, type ZernioClient, type ZernioPost } from '../zernio/client'
import type { Checkpoint, PublishResult, Publisher, TargetInput } from '../types'
import { readTikTokOptions, TIKTOK_FORMATS, validateTikTok } from './rules'

type State =
  | { step: 'committing'; key: string }
  | { step: 'resolving'; postId: string; externalId: string | null; polls: number }

const POLL_SEC = 60
const LINK_POLLS = 20 // ya publicado: se espera el link hasta 20 minutos
const MAX_POLLS = 40 // sin terminar después de 40 minutos: lo revisa una persona
const NOT_SURE = 'No se pudo confirmar si salió en TikTok; revisa la cuenta antes de reintentar.'

const pending = (state: State, retryInSec: number): PublishResult => ({ kind: 'pending', checkpoint: state as unknown as Checkpoint, retryInSec })

/** TikTok usa `content` como título de las fotos: primera línea, sin hashtags ni links, 90 caracteres. */
function photoTitle(caption: string): string {
  const first = caption.split('\n')[0] ?? ''
  return [...first.replace(/https?:\/\/\S+/g, '').replace(/#\S+/g, '').replace(/\s+/g, ' ').trim()].slice(0, 90).join('')
}

function body(target: TargetInput, accountId: string) {
  const o = readTikTokOptions(target.options)
  const photos = target.format === 'photo_carousel'
  return {
    content: photos ? photoTitle(target.caption) : target.caption,
    mediaItems: target.media.map((m) => ({ type: m.kind, url: m.url })),
    platforms: [{ platform: 'tiktok', accountId }],
    tiktokSettings: {
      privacy_level: o.privacy,
      allow_comment: o.allowComment,
      ...(photos
        ? { media_type: 'photo', photo_cover_index: 0, description: target.caption, auto_add_music: true }
        : { allow_duet: o.allowDuet, allow_stitch: o.allowStitch }),
      content_preview_confirmed: true,
      express_consent_given: true,
    },
    publishNow: true,
  }
}

/** Lee el resultado de TikTok dentro de la publicación de Zernio. */
function outcome(post: ZernioPost, polls: number): PublishResult {
  const e = post.platforms.find((p) => p.platform === 'tiktok')
  const status = e?.status ?? post.status
  const externalId = e?.platformPostId ?? null
  if (status === 'published') {
    if (e?.platformPostUrl) return { kind: 'done', externalId, permalink: e.platformPostUrl }
    if (polls + 1 >= LINK_POLLS) return { kind: 'done', externalId, permalink: null }
    return pending({ step: 'resolving', postId: post._id, externalId, polls: polls + 1 }, POLL_SEC)
  }
  if (status === 'failed' || status === 'cancelled') {
    const reason = e?.error ?? e?.errorMessage ?? 'sin detalle'
    // Zernio confirma que no salió: se deshace el compromiso para que el reintento use una llave nueva.
    return {
      kind: 'error',
      category: e?.errorCategory === 'auth_expired' ? 'account' : e?.errorCategory === 'user_content' ? 'content' : 'transient',
      message: `TikTok rechazó la publicación: ${reason}`,
      notApplied: true,
      revertTo: null,
    }
  }
  if (polls + 1 >= MAX_POLLS) return { kind: 'error', category: 'uncertain', message: NOT_SURE }
  return pending({ step: 'resolving', postId: post._id, externalId, polls: polls + 1 }, POLL_SEC)
}

function requestError(err: unknown): PublishResult {
  if (err instanceof ZernioError) {
    if (err.status === 401 || err.status === 403) {
      return { kind: 'error', category: 'account', message: 'Zernio rechazó la llave de API; revísala en el servidor.', notApplied: true, revertTo: null }
    }
    if (err.status === 400 || err.status === 409 || err.status === 422) {
      return { kind: 'error', category: 'content', message: `Zernio rechazó la publicación: ${err.message}`, notApplied: true, revertTo: null, raw: err.body }
    }
  }
  // 429, 5xx o red: el reintento usa la misma llave de idempotencia y no duplica.
  return { kind: 'error', category: 'transient', message: `No se pudo hablar con Zernio: ${(err as Error).message}`, retryInSec: POLL_SEC }
}

export function createTikTokPublisher(makeClient: (apiKey: string) => ZernioClient = createZernioClient): Publisher {
  return {
    network: 'tiktok',
    formats: TIKTOK_FORMATS,
    validate: validateTikTok,

    async publish(target, ctx, checkpoint) {
      const { fresh: _fresh, ...saved } = checkpoint ?? {}
      const state = checkpoint ? (saved as unknown as State) : null
      if (!state) return { kind: 'pending', checkpoint: { step: 'committing', key: randomUUID() }, retryInSec: 0, commit: true }

      const zernio = makeClient(ctx.accessToken)
      if (state.step === 'committing') {
        try {
          const { post } = await zernio.createPost(body(target, ctx.accountId), state.key)
          return outcome(post, -1)
        } catch (err) {
          return requestError(err)
        }
      }
      try {
        return outcome(await zernio.getPost(state.postId), state.polls)
      } catch (err) {
        if (err instanceof ZernioError && err.status === 404) return { kind: 'error', category: 'uncertain', message: NOT_SURE }
        return { kind: 'error', category: 'transient', message: `No se pudo consultar Zernio: ${(err as Error).message}`, retryInSec: POLL_SEC }
      }
    },
  }
}
```

Nota: `outcome(post, -1)` hace que la primera espera quede con `polls: 0`, como piden los tests.

- [ ] **Step 4:** Correr → pasa. `pnpm --filter @programador/publishers typecheck`.
- [ ] **Step 5: Commit** `feat(publishers): publicar en TikTok vía Zernio`.

---

### Task 4: Worker

**Files:** Modify `apps/worker/src/index.ts`.

- [ ] **Step 1:** Importar `createTikTokPublisher` de `@programador/publishers` y agregar `tiktok: createTikTokPublisher()` al objeto `publishers`. Revisar el tipo de `publishers` en `publish/engine.ts` (`EngineDeps`): si es `Partial<Record<Network, Publisher>>` no hay más cambios.
- [ ] **Step 2:** `pnpm --filter @programador/worker test` y `pnpm --filter @programador/worker typecheck` (si existe el script; si no, `pnpm -r typecheck`).
- [ ] **Step 3: Commit** `feat(worker): publicar TikTok`.

---

### Task 5: Editor: tipos y opciones de TikTok

**Files:** Modify `apps/web/src/lib/posts/content-type.ts`, `lib/posts/content-type.test.ts`, `app/(app)/posts/post-editor.tsx`, `app/(app)/posts/actions.ts`, `lib/posts/queries.ts`, `app/(app)/posts/[postId]/page.tsx` y la página de duplicar si arma `initial.targets`.

- [ ] **Step 1: Test** en `content-type.test.ts`:

```ts
it('TikTok: video y reel son video; imagen y carrusel son fotos', () => {
  expect(formatFor('tiktok', 'video')).toBe('video')
  expect(formatFor('tiktok', 'reel')).toBe('video')
  expect(formatFor('tiktok', 'imagen')).toBe('photo_carousel')
  expect(formatFor('tiktok', 'carrusel')).toBe('photo_carousel')
  expect(formatFor('tiktok', 'story')).toBeNull()
  expect(canPublish('tiktok')).toBe(true)
  expect(typeFromFormats(['photo_carousel'], 1)).toBe('imagen')
  expect(typeFromFormats(['photo_carousel'], 3)).toBe('carrusel')
})
```

- [ ] **Step 2:** Correr → falla. Implementar: en `MAP`, `tiktok: { imagen: 'photo_carousel', carrusel: 'photo_carousel', reel: 'video', video: 'video' }`; en `typeFromFormats`, `case 'photo_carousel': return mediaCount > 1 ? 'carrusel' : 'imagen'`. Correr → pasa.

- [ ] **Step 3: Opciones en el editor.**
  - `SOON` en `post-editor.tsx` pasa a `['youtube']`.
  - `initial` gana `tiktok?: TikTokOptions` (de `@programador/publishers/rules`). En el editor: `const [tiktok, setTiktok] = useState<TikTokOptions>(initial.tiktok ?? DEFAULT_TIKTOK_OPTIONS)`.
  - Si algún destino activo es TikTok, mostrar bajo los destinos una tarjeta "Opciones de TikTok": un `Select` "Quién lo ve" (`PUBLIC_TO_EVERYONE` Todos, `MUTUAL_FOLLOW_FRIENDS` Amigos, `FOLLOWER_OF_CREATOR` Seguidores, `SELF_ONLY` Solo yo) y casillas "Permitir comentarios", "Permitir dúo", "Permitir stitch"; dúo y stitch solo cuando el formato de TikTok es `video`. Usar los componentes `Field`/`Select` de `@/components/ui` como el resto del editor. Nota bajo el select: "Las cuentas de empresa de TikTok solo publican videos públicos."
  - Al guardar, mandar `tiktok` en el input de la acción. En `actions.ts`, el esquema zod del input acepta `tiktok` opcional (objeto con los cuatro campos; usa `readTikTokOptions({ tiktok: raw })` para normalizar) y, al armar `p_targets`, `options: network === 'tiktok' ? { tiktok } : {}` (la acción ya conoce la red de cada cuenta por `loadAccounts`; si no, búscala ahí). La validación del servidor (`validatePost`) sigue igual.
  - Al cargar una publicación (`loadPost` → `TargetRow`), seleccionar también `options` y, en `[postId]/page.tsx` (y donde se arme `initial` al duplicar), pasar `tiktok: readTikTokOptions(targetTikTok?.options ?? {})` cuando exista un destino TikTok.
  - La vista previa (`preview/preview-panel.tsx`) ya muestra pestañas por red: para TikTok usa la vista de Instagram (`InstagramPreview`) como aproximación vertical; deja un comentario de una línea.
- [ ] **Step 4:** `pnpm --filter web typecheck`, `pnpm --filter web test`, `pnpm --filter web lint` (0 errores).
- [ ] **Step 5: Commit** `feat(web): TikTok en el editor con sus opciones`.

---

### Task 6: Conectar TikTok desde la marca

**Files:** Modify `apps/web/src/lib/env.ts`, `lib/accounts.ts`, `app/(app)/brands/[id]/page.tsx`; Create `lib/zernio.ts`, `app/(app)/brands/[id]/connect/tiktok/page.tsx`, `.../connect/tiktok/actions.ts`, `lib/accounts.test.ts` (si no existe).

- [ ] **Step 1:** `env.ts`: `ZERNIO_API_KEY: z.string().regex(/^(sk|zrk)_[A-Za-z0-9]+$/).optional()`.
- [ ] **Step 2:** `lib/zernio.ts`:

```ts
import 'server-only'
import { createZernioClient, type ZernioAccount } from '@programador/publishers'
import { serverEnv } from '@/lib/env'

export function zernioEnabled(): boolean {
  return Boolean(serverEnv().ZERNIO_API_KEY)
}

export function zernioKey(): string {
  const key = serverEnv().ZERNIO_API_KEY
  if (!key) throw new Error('Falta ZERNIO_API_KEY')
  return key
}

/** Cuentas de TikTok activas en Zernio. */
export async function listZernioTikTok(): Promise<ZernioAccount[]> {
  const accounts = await createZernioClient(zernioKey(), { timeoutMs: 20_000 }).listAccounts('tiktok')
  return accounts.filter((a) => a.isActive !== false)
}
```

- [ ] **Step 3:** `lib/accounts.ts` `connectedVia`: para `tiktok` devolver `'vía Zernio'` cuando `meta.via === 'zernio'`. Test en `lib/accounts.test.ts`: `connectedVia('tiktok', { via: 'zernio' })` → `'vía Zernio'`; Instagram sigue igual.
- [ ] **Step 4: Página** `connect/tiktok/page.tsx` (server component): carga la marca (404 si no existe), `listZernioTikTok()` (si falla, `Notice` "No se pudo hablar con Zernio. Revisa la llave."), y las `social_accounts` con `network = 'tiktok'` para saber cuáles ya están ligadas y a qué marca. Muestra un `<form action={connectTikTok.bind(null, brandId)}>` con una casilla `name="selected" value={_id}` por cuenta (`@username` y `displayName`; si ya está en esta marca, casilla marcada y deshabilitada con "Ya conectada"; si está en otra marca, texto "Ligada a {marca}" y casilla deshabilitada). Botón "Conectar". Sin cuentas: `EmptyState` "Conecta primero el TikTok en Zernio" con un enlace a https://zernio.com/dashboard. `PageHeader` con `back` a la marca, título "Conectar TikTok".
- [ ] **Step 5: Acción** `connect/tiktok/actions.ts`:

```ts
'use server'

import { redirect } from 'next/navigation'
import { upsertSocialAccount } from '@programador/db'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'
import { listZernioTikTok, zernioKey } from '@/lib/zernio'

export async function connectTikTok(brandId: string, formData: FormData) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: brand } = await supabase.from('brands').select('id').eq('id', brandId).maybeSingle()
  if (!brand) redirect('/brands')

  const selected = new Set(formData.getAll('selected').map(String))
  // Solo se ligan cuentas que Zernio confirma; no se confía en lo que manda el formulario.
  const accounts = (await listZernioTikTok()).filter((a) => selected.has(a._id))
  const service = createService()
  for (const a of accounts) {
    const accountId = await upsertSocialAccount(service, {
      brandId, network: 'tiktok', externalId: a._id, displayName: `@${a.username}`,
      avatarUrl: a.profilePicture ?? null, accessToken: zernioKey(), scopes: [], meta: { via: 'zernio', username: a.username },
    })
    const { error } = await service.rpc('resume_account_targets', { p_account_id: accountId })
    if (error) console.error(`[connect/tiktok] no se pudieron reanudar los destinos de ${accountId}: ${error.message}`)
  }
  redirect(`/brands/${brandId}?connected=${accounts.length}`)
}
```

Revisa la firma real de `upsertSocialAccount` (`packages/db/src/accounts.ts`, `SocialAccountInput`) y ajusta los nombres de campos si difieren.

- [ ] **Step 6:** En la página de marca, junto a los botones de conexión, si `zernioEnabled()`: `<ButtonLink href={`/brands/${id}/connect/tiktok`}><NetworkIcon network="tiktok" className="size-4" />Conectar TikTok</ButtonLink>` (usa el ícono o `Music2` de lucide si `NetworkIcon` no encaja en el botón). Actualizar el texto del `EmptyState` a "Conecta Facebook, Instagram o TikTok de esta marca."
- [ ] **Step 7:** typecheck, test, lint. Verificar en el navegador del panel local (`http://localhost:3000`, usuario de prueba vía Mailpit) que la página de marca se ve igual sin llave (sin botón de TikTok). No pongas ninguna llave real.
- [ ] **Step 8: Commit** `feat(web): conectar cuentas de TikTok desde Zernio`.

---

### Task 7: Script de la llave y documentación

**Files:** Create `scripts/zernio-key.sh`; Modify `docs/pendientes.md` (agregar "TikTok: app oficial para dejar Zernio").

- [ ] **Step 1:** `scripts/zernio-key.sh` (ejecutable):

```bash
#!/usr/bin/env bash
# Guarda la llave de API de Zernio en el panel local y en el servidor, sin mostrarla.
# Uso: scripts/zernio-key.sh [ip-del-servidor]
set -euo pipefail
cd "$(dirname "$0")/.."
IP=${1:-}
read -r -s -p "Llave de API de Zernio (sk_… o zrk_…, no se muestra): " KEY; echo
[[ "$KEY" =~ ^(sk|zrk)_[A-Za-z0-9]+$ ]] || { echo "No parece una llave de Zernio; no se cambió nada."; exit 1; }
f=apps/web/.env.local
touch "$f"; grep -v '^ZERNIO_API_KEY=' "$f" > "$f.tmp" || true
printf 'ZERNIO_API_KEY=%s\n' "$KEY" >> "$f.tmp"; mv "$f.tmp" "$f"; chmod 600 "$f"
echo "Listo en local (reinicia pnpm dev para que la lea)."
if [ -n "$IP" ]; then
  printf '%s\n' "$KEY" | ssh "deploy@$IP" 'read -r k; f=/opt/programador/env/web.env; grep -v "^ZERNIO_API_KEY=" "$f" > "$f.tmp"; printf "ZERNIO_API_KEY=%s\n" "$k" >> "$f.tmp"; mv "$f.tmp" "$f"; chmod 600 "$f"; cd /opt/programador/app && docker compose --env-file /opt/programador/env/build.env -f deploy/docker-compose.yml up -d --force-recreate web >/dev/null'
  echo "Listo en el servidor."
fi
```

- [ ] **Step 2:** `bash -n scripts/zernio-key.sh`; `chmod +x`.
- [ ] **Step 3: Commit** `chore: script para la llave de Zernio`.

---

## Después del plan (lo hace el controlador con el usuario)

1. El usuario crea la llave en https://zernio.com/dashboard/api-keys y corre `scripts/zernio-key.sh 77.42.14.27`.
2. Desplegar con `scripts/deploy.sh 77.42.14.27` (no hay migración nueva).
3. El usuario liga @seal.internacional a SEAL y @freepiio a Freepi desde "Conectar TikTok".
4. Primera publicación real en TikTok solo con su confirmación (sugerir "Solo yo" si la cuenta lo permite, o un video que sí quieran publicar).
