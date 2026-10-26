# Editor de publicaciones v2 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un editor de publicaciones en ventana sobre el calendario, con subida directa, cuentas con icono de red, tipo de contenido único, texto por pestañas, avisos agrupados y vista previa en vivo de Instagram y Facebook.

**Architecture:** La lógica pura (tipo → formato, agrupar avisos, cortar texto, proporción de la vista previa) vive en `src/lib/posts/` con pruebas. Los componentes nuevos viven junto al editor en `src/app/(app)/posts/` y la ventana en `src/components/ui/modal.tsx`. El calendario abre el editor con parámetros de URL (`nueva`, `editar`, `fecha`) que el servidor resuelve. Las acciones de guardado, las reglas por red, la subida a R2 y el worker no cambian; solo la regla de proporción de Instagram pasa a 3:4.

**Tech Stack:** Next.js 15.5 App Router, React 19, Tailwind 4 (tokens de `globals.css`), `lucide-react`, `@tabler/icons-react` (nuevo, iconos de marcas), Vitest (entorno node, `src/**/*.test.ts`).

**Spec:** `programador-redes/docs/specs/2026-10-26-programador-editor-v2.md`

---

## Reglas para quien ejecute

- Repo: `/Users/javierlara/Documents/Claude/Projects/programador-redes`. Comandos desde la raíz del repo.
- **NUNCA** `supabase db reset` (hay cuentas reales conectadas). Este plan no cambia la base.
- **NUNCA** `next build` / `pnpm build`: rompe el servidor de desarrollo que está corriendo. Basta con `pnpm --filter @programador/web test`, `typecheck` y `lint`.
- `cn` solo concatena (no hay tailwind-merge): **nunca** pases en `className` una propiedad que el componente ya fija (alto, ancho, padding, color de borde…). Usa las variantes de cada componente (`Button size`, `Input inline`, `Badge size`, `BrandDot size`).
- `Button` es `type="button"` por defecto.
- Componentes de `src/components/ui/` se importan de `@/components/ui` salvo los nuevos `network-icon` y `modal`, que se importan por su ruta.
- Las vistas previas imitan la interfaz clara de Instagram y Facebook: ahí sí se usan colores literales (`bg-white`, `text-neutral-900`…); es intencional.
- Commits en español terminando con la línea `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Mapa de archivos

| Archivo | Responsabilidad |
|---|---|
| `packages/publishers/src/instagram/rules.ts` (+test) | Proporción de feed 3:4 a 1.91:1 |
| `apps/web/src/lib/posts/content-type.ts` (+test) | Tipo de contenido ↔ formato por red |
| `apps/web/src/lib/posts/issues.ts` (+test) | Agrupar avisos repetidos |
| `apps/web/src/lib/posts/preview.ts` (+test) | Cortar texto y proporción para la vista previa |
| `apps/web/src/lib/posts/queries.ts` | `avatar_url` en cuentas, `loadMediaByIds` |
| `apps/web/src/app/(app)/posts/media-actions.ts` | Server action `refreshMedia` |
| `apps/web/src/components/ui/network-icon.tsx` | Icono y color por red |
| `apps/web/src/components/ui/modal.tsx` | Ventana accesible |
| `apps/web/src/app/(app)/posts/preview/*.tsx` | Vista previa Instagram, Facebook y panel |
| `apps/web/src/app/(app)/posts/use-direct-upload.ts` | Subida directa desde el editor |
| `apps/web/src/app/(app)/posts/media-strip.tsx` | Miniaturas elegidas y en subida |
| `apps/web/src/app/(app)/posts/account-picker.tsx` | Círculos de cuentas |
| `apps/web/src/app/(app)/posts/post-editor.tsx` | Editor (reescrito) |
| `apps/web/src/app/(app)/calendar/post-modal.tsx`, `brand-picker-modal.tsx`, `page.tsx`, `calendar-grid.tsx` | Abrir el editor sobre el calendario |

---

### Task 1: Instagram acepta 3:4 en el feed

**Files:**
- Modify: `packages/publishers/src/instagram/rules.ts` (función `image`)
- Test: `packages/publishers/tests/instagram/rules.test.ts`

- [ ] **Step 1: Prueba que falla**

En `packages/publishers/tests/instagram/rules.test.ts`, junto a la prueba `'rechaza imágenes de feed fuera de 4:5 a 1.91:1'` (renómbrala a `'rechaza imágenes de feed más altas que 3:4'`), agrega:

```ts
  it('acepta un post JPG 3:4 (comprobado contra la API el 2026-10-26)', () => expect(codes(draft('post', [jpg(2160, 2880)]))).toEqual([]))
  it('rechaza un post 2:3, más alto que 3:4', () => expect(codes(draft('post', [jpg(1080, 1620)]))).toContain('error:image_ratio'))
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @programador/publishers test -- tests/instagram/rules.test.ts`
Expected: FAIL en "acepta un post JPG 3:4" (hoy da `error:image_ratio`).

- [ ] **Step 3: Implementación**

En `packages/publishers/src/instagram/rules.ts`, dentro de `const image = (...) => {`, reemplaza el bloque de proporción por:

```ts
    const ratio = m.width / m.height
    // 3:4 comprobado contra la API real el 2026-10-26 (la documentación aún dice 4:5).
    if (feed && (ratio < 0.75 - 0.005 || ratio > 1.91 + 0.005)) {
      error('image_ratio', 'En el feed, Instagram acepta imágenes entre 3:4 (vertical) y 1.91:1 (horizontal).')
    }
```

- [ ] **Step 4: Verificar**

Run: `pnpm --filter @programador/publishers test && pnpm --filter @programador/web test`
Expected: todo pasa (publishers 164 + 1 skipped; web 47).

- [ ] **Step 5: Commit**

```bash
git add packages/publishers/src/instagram/rules.ts packages/publishers/tests/instagram/rules.test.ts
git commit -m "feat(publishers): Instagram acepta imágenes 3:4 en el feed"
```

---

### Task 2: Lógica pura del editor (tipo, avisos, vista previa)

**Files:**
- Create: `apps/web/src/lib/posts/content-type.ts`, `content-type.test.ts`
- Create: `apps/web/src/lib/posts/issues.ts`, `issues.test.ts`
- Create: `apps/web/src/lib/posts/preview.ts`, `preview.test.ts`

- [ ] **Step 1: Pruebas que fallan**

`apps/web/src/lib/posts/content-type.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { canPublish, formatFor, suggestType, typeFromFormats, typesFor } from './content-type'

describe('tipo de contenido', () => {
  it('traduce el tipo al formato de cada red', () => {
    expect(formatFor('instagram', 'carrusel')).toBe('carousel')
    expect(formatFor('facebook', 'carrusel')).toBe('post')
    expect(formatFor('facebook', 'video')).toBe('video')
    expect(formatFor('instagram', 'video')).toBeNull()
    expect(formatFor('instagram', 'imagen')).toBe('post')
  })
  it('ofrece Video solo si hay Facebook', () => {
    expect(typesFor(['instagram'])).toEqual(['imagen', 'carrusel', 'story', 'reel'])
    expect(typesFor(['instagram', 'facebook'])).toEqual(['imagen', 'carrusel', 'story', 'reel', 'video'])
  })
  it('sugiere según los archivos', () => {
    expect(suggestType([])).toBe('imagen')
    expect(suggestType([{ kind: 'video' }])).toBe('reel')
    expect(suggestType([{ kind: 'image' }, { kind: 'image' }])).toBe('carrusel')
  })
  it('recupera el tipo de una publicación guardada', () => {
    expect(typeFromFormats(['carousel'], 3)).toBe('carrusel')
    expect(typeFromFormats(['post'], 3)).toBe('carrusel')
    expect(typeFromFormats(['post'], 1)).toBe('imagen')
    expect(typeFromFormats(['reel'], 1)).toBe('reel')
    expect(typeFromFormats([], 0)).toBeNull()
  })
  it('por ahora solo se publica en Instagram y Facebook', () => {
    expect(canPublish('instagram')).toBe(true)
    expect(canPublish('facebook')).toBe(true)
    expect(canPublish('tiktok')).toBe(false)
  })
})
```

`apps/web/src/lib/posts/issues.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { groupIssues } from './issues'

describe('avisos agrupados', () => {
  it('junta los avisos iguales y los cuenta, con los errores primero', () => {
    const ratio = { severity: 'error' as const, code: 'image_ratio', message: 'Proporción' }
    const warn = { severity: 'warning' as const, code: 'carousel_ratio', message: 'Recorte' }
    expect(groupIssues([warn, ratio, ratio, ratio])).toEqual([
      { ...ratio, count: 3 },
      { ...warn, count: 1 },
    ])
  })
  it('lista vacía sin avisos', () => expect(groupIssues([])).toEqual([]))
})
```

`apps/web/src/lib/posts/preview.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { feedAspect, IG_CAPTION, truncateCaption } from './preview'

describe('vista previa', () => {
  it('corta el texto en líneas y caracteres como Instagram', () => {
    expect(truncateCaption('hola', IG_CAPTION)).toEqual({ text: 'hola', truncated: false })
    expect(truncateCaption('uno\ndos\ntres', IG_CAPTION)).toEqual({ text: 'uno\ndos', truncated: true })
    const long = 'a'.repeat(200)
    expect(truncateCaption(long, IG_CAPTION)).toEqual({ text: 'a'.repeat(125), truncated: true })
  })
  it('la proporción del feed queda entre 3:4 y 1.91:1', () => {
    expect(feedAspect(2160, 2880)).toBe('750 / 1000')
    expect(feedAspect(1080, 1920)).toBe('750 / 1000')
    expect(feedAspect(3000, 1000)).toBe('1910 / 1000')
    expect(feedAspect(1080, 1080)).toBe('1000 / 1000')
    expect(feedAspect(0, 0)).toBe('4 / 5')
  })
})
```

- [ ] **Step 2: Verificar que fallan**

Run: `pnpm --filter @programador/web test -- src/lib/posts/content-type.test.ts src/lib/posts/issues.test.ts src/lib/posts/preview.test.ts`
Expected: FAIL (no existen los módulos).

- [ ] **Step 3: Implementación**

`apps/web/src/lib/posts/content-type.ts`:

```ts
import type { Format, Network } from '@programador/publishers/rules'

/** Lo que elige la persona en el editor; cada red lo traduce a su formato. */
export type ContentType = 'imagen' | 'carrusel' | 'story' | 'reel' | 'video'

export const CONTENT_TYPE_LABEL: Record<ContentType, string> = {
  imagen: 'Imagen',
  carrusel: 'Carrusel',
  story: 'Story',
  reel: 'Reel',
  video: 'Video',
}

const ORDER: ContentType[] = ['imagen', 'carrusel', 'story', 'reel', 'video']

const MAP: Record<Network, Partial<Record<ContentType, Format>>> = {
  instagram: { imagen: 'post', carrusel: 'carousel', story: 'story', reel: 'reel' },
  // En Facebook un "post" con varias fotos es el carrusel.
  facebook: { imagen: 'post', carrusel: 'post', story: 'story', reel: 'reel', video: 'video' },
  tiktok: {},
  youtube: {},
}

export function canPublish(network: Network): boolean {
  return Object.keys(MAP[network]).length > 0
}

export function formatFor(network: Network, type: ContentType): Format | null {
  return MAP[network][type] ?? null
}

/** Tipos que tienen sentido para al menos una de las redes elegidas. */
export function typesFor(networks: Network[]): ContentType[] {
  return ORDER.filter((t) => networks.some((n) => MAP[n][t]))
}

export function suggestType(media: { kind: 'image' | 'video' }[]): ContentType {
  if (media.length === 1 && media[0].kind === 'video') return 'reel'
  if (media.length > 1) return 'carrusel'
  return 'imagen'
}

/** Tipo de una publicación guardada, a partir del formato de su primer destino. */
export function typeFromFormats(formats: Format[], mediaCount: number): ContentType | null {
  switch (formats[0]) {
    case 'carousel': return 'carrusel'
    case 'story': return 'story'
    case 'reel': return 'reel'
    case 'video': return 'video'
    case 'post': return mediaCount > 1 ? 'carrusel' : 'imagen'
    default: return null
  }
}
```

`apps/web/src/lib/posts/issues.ts`:

```ts
import type { Issue } from '@programador/publishers/rules'

export interface GroupedIssue extends Issue {
  count: number
}

/** Un aviso por problema (las reglas emiten uno por archivo), con conteo; primero los errores. */
export function groupIssues(issues: Issue[]): GroupedIssue[] {
  const groups: GroupedIssue[] = []
  for (const issue of issues) {
    const same = groups.find((g) => g.code === issue.code && g.message === issue.message && g.severity === issue.severity)
    if (same) same.count++
    else groups.push({ ...issue, count: 1 })
  }
  return groups.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1))
}
```

`apps/web/src/lib/posts/preview.ts`:

```ts
export interface CaptionCut {
  maxChars: number
  maxLines: number
}

/** Instagram muestra unas 2 líneas o 125 caracteres antes de "más"; Facebook, unas 4 líneas. */
export const IG_CAPTION: CaptionCut = { maxChars: 125, maxLines: 2 }
export const FB_CAPTION: CaptionCut = { maxChars: 240, maxLines: 4 }

export function truncateCaption(text: string, cut: CaptionCut): { text: string; truncated: boolean } {
  const clean = text.trim()
  let shown = clean.split('\n').slice(0, cut.maxLines).join('\n')
  const chars = [...shown]
  if (chars.length > cut.maxChars) shown = chars.slice(0, cut.maxChars).join('').trimEnd()
  return { text: shown, truncated: shown.length < clean.length }
}

/** aspect-ratio CSS de una imagen en el feed: la red la ajusta entre 3:4 y 1.91:1. Sin medidas, 4:5. */
export function feedAspect(width: number, height: number): string {
  if (!width || !height) return '4 / 5'
  const ratio = Math.min(1.91, Math.max(0.75, width / height))
  return `${Math.round(ratio * 1000)} / 1000`
}

/** Archivo tal como lo dibuja la vista previa. */
export interface PreviewMedia {
  id: string
  kind: 'image' | 'video'
  /** Copia local recién subida o miniatura firmada; null mientras no hay ninguna. */
  url: string | null
  /** true si `url` es el video en sí (subida local); si no, es una imagen fija. */
  playable: boolean
  width: number
  height: number
}
```

- [ ] **Step 4: Verificar**

Run: `pnpm --filter @programador/web test && pnpm --filter @programador/web typecheck`
Expected: pasan (web 47 + 9 nuevas = 56); typecheck limpio.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/posts/content-type.ts apps/web/src/lib/posts/content-type.test.ts apps/web/src/lib/posts/issues.ts apps/web/src/lib/posts/issues.test.ts apps/web/src/lib/posts/preview.ts apps/web/src/lib/posts/preview.test.ts
git commit -m "feat(web): tipo de contenido, avisos agrupados y cortes de la vista previa"
```

---

### Task 3: Datos, iconos de red y ventana

**Files:**
- Modify: `apps/web/src/lib/posts/queries.ts`
- Create: `apps/web/src/app/(app)/posts/media-actions.ts`
- Create: `apps/web/src/components/ui/network-icon.tsx`, `apps/web/src/components/ui/modal.tsx`
- Modify: `apps/web/package.json` (dependencia `@tabler/icons-react`)

- [ ] **Step 1: Cuentas con avatar y archivos por id**

En `apps/web/src/lib/posts/queries.ts`:

1. `AccountLite` pasa a:

```ts
export interface AccountLite { id: string; brand_id: string; network: Network; display_name: string; status: string; avatar_url: string | null }
```

2. En `loadAccounts`, el select pasa a `'id, brand_id, network, display_name, status, avatar_url'`.

3. Reemplaza `loadLibrary` (desde el comentario `/** Biblioteca de la marca…` hasta el cierre de la función) por:

```ts
interface MediaRow {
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
  thumbnail_path: string | null
  storage_path: string
}

async function toLibraryItems(rows: MediaRow[]): Promise<LibraryItem[]> {
  const thumbs = await signedThumbs(rows.map((r) => r.thumbnail_path))
  return rows.map((r) => ({
    id: r.id,
    name: r.storage_path.split('/').pop() ?? r.id,
    thumbUrl: r.thumbnail_path ? thumbs.get(r.thumbnail_path) ?? null : null,
    ready: Boolean(r.probed_at && r.publish_mime && !r.probe_error),
    failed: Boolean(r.probe_error),
    kind: r.kind,
    mime: r.publish_mime ?? '',
    width: r.width ?? 0,
    height: r.height ?? 0,
    durationSec: r.duration_sec === null ? null : Number(r.duration_sec),
    sizeBytes: r.publish_size_bytes ?? 0,
    videoCodec: r.video_codec,
  }))
}

/**
 * Biblioteca de la marca (lo más reciente) más los archivos que ya usa la publicación (includeIds),
 * aunque sean viejos o hayan fallado al procesarse: así el editor los muestra y se pueden quitar.
 */
export async function loadLibrary(brandId: string, includeIds: string[] = []): Promise<LibraryItem[]> {
  const supabase = await createClient()
  const [{ data }, { data: included }] = await Promise.all([
    supabase
      .from('media_assets')
      .select(MEDIA_COLUMNS)
      .eq('brand_id', brandId)
      .not('uploaded_at', 'is', null)
      .is('probe_error', null)
      .order('created_at', { ascending: false })
      .limit(200),
    includeIds.length
      ? supabase.from('media_assets').select(MEDIA_COLUMNS).eq('brand_id', brandId).in('id', includeIds)
      : Promise.resolve({ data: [] as never[] }),
  ])
  const seen = new Set((data ?? []).map((r) => r.id))
  const rows = [...(data ?? []), ...(included ?? []).filter((r) => !seen.has(r.id))]
  return toLibraryItems(rows as MediaRow[])
}

/** Solo esos archivos de la marca (el editor los consulta mientras se procesan). */
export async function loadMediaByIds(brandId: string, ids: string[]): Promise<LibraryItem[]> {
  if (!ids.length) return []
  const supabase = await createClient()
  const { data } = await supabase.from('media_assets').select(MEDIA_COLUMNS).eq('brand_id', brandId).in('id', ids)
  return toLibraryItems((data ?? []) as MediaRow[])
}
```

Si `typecheck` marca el cast `as MediaRow[]`, ajusta los tipos de `MediaRow` a los que genera Supabase (`packages/db`), sin cambiar el mapeo.

`apps/web/src/app/(app)/posts/media-actions.ts`:

```ts
'use server'

import { loadMediaByIds, type LibraryItem } from '@/lib/posts/queries'

/** Estado actual de archivos recién subidos (RLS limita a las marcas del equipo). */
export async function refreshMedia(brandId: string, ids: string[]): Promise<LibraryItem[]> {
  return loadMediaByIds(brandId, ids.slice(0, 20))
}
```

- [ ] **Step 2: Iconos de red**

```bash
pnpm --filter @programador/web add @tabler/icons-react
```

`apps/web/src/components/ui/network-icon.tsx`:

```tsx
import { IconBrandFacebook, IconBrandInstagram, IconBrandTiktok, IconBrandYoutube } from '@tabler/icons-react'
import type { Network } from '@programador/publishers/rules'

const ICON = {
  instagram: IconBrandInstagram,
  facebook: IconBrandFacebook,
  tiktok: IconBrandTiktok,
  youtube: IconBrandYoutube,
} as const

/** Color de marca de cada red (insignias de las cuentas). */
export const NETWORK_COLOR: Record<Network, string> = {
  instagram: '#E1306C',
  facebook: '#0866FF',
  tiktok: '#000000',
  youtube: '#FF0000',
}

export function NetworkIcon({ network, className }: { network: Network; className?: string }) {
  const Icon = ICON[network]
  return <Icon className={className} stroke={2} aria-hidden />
}
```

- [ ] **Step 3: Ventana**

`apps/web/src/components/ui/modal.tsx`:

```tsx
'use client'

import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/ui/cn'

const SIZE = { lg: 'md:max-w-6xl', sm: 'md:max-w-md' } as const

/**
 * Ventana sobre la página: Esc o la X la cierran; no se cierra al hacer clic fuera
 * para no perder lo que se está escribiendo. Bloquea el scroll del fondo y devuelve el foco al cerrar.
 */
export function Modal({ title, header, size = 'lg', onClose, children }: {
  title: string
  header?: React.ReactNode
  size?: keyof typeof SIZE
  onClose: () => void
  children: React.ReactNode
}) {
  const panel = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    panel.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current()
    }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      previous?.focus()
    }
  }, [])

  return (
    <div className="fixed inset-0 z-40 flex items-stretch justify-center bg-scrim backdrop-blur-sm md:items-center md:p-6">
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn('flex max-h-full w-full flex-col overflow-hidden bg-surface shadow-modal outline-none md:max-h-[92vh] md:rounded-float md:border md:border-line', SIZE[size])}
      >
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{header ?? <h2 className="text-section text-fg">{title}</h2>}</div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="grid size-8 shrink-0 place-items-center rounded-ctrl text-fg-2 hover:bg-line/50 hover:text-fg">
            <X className="size-4" aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Verificar**

Run: `pnpm --filter @programador/web test && pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: 56 pruebas pasan; typecheck limpio; lint sin errores. Si un componente usaba `AccountLite` construido a mano y ahora le falta `avatar_url`, agrégalo (`avatar_url: null`).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/posts/queries.ts "apps/web/src/app/(app)/posts/media-actions.ts" apps/web/src/components/ui/network-icon.tsx apps/web/src/components/ui/modal.tsx apps/web/package.json pnpm-lock.yaml
git commit -m "feat(web): avatar de cuentas, consulta de archivos por id, iconos de red y ventana"
```

---

### Task 4: Vista previa de Instagram y Facebook

**Files:**
- Create: `apps/web/src/app/(app)/posts/preview/parts.tsx`, `instagram-preview.tsx`, `facebook-preview.tsx`, `preview-panel.tsx`

- [ ] **Step 1: Implementación**

`apps/web/src/app/(app)/posts/preview/parts.tsx`:

```tsx
import type { PreviewMedia } from '@/lib/posts/preview'

/** Marco de teléfono blanco: las redes se ven en claro aunque el panel esté en oscuro. */
export function Phone({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-[300px] overflow-hidden rounded-[28px] border-[6px] border-neutral-900 bg-white shadow-pop">{children}</div>
}

export function Avatar({ url, name }: { url: string | null; name: string }) {
  if (url) return <img src={url} alt="" className="size-7 shrink-0 rounded-full object-cover" />
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-gradient-to-tr from-yellow to-pink text-[11px] font-bold text-white">
      {name.replace(/^@/, '').slice(0, 1).toUpperCase()}
    </span>
  )
}

/** Llena a su contenedor (que debe ser relative). */
export function MediaFill({ item }: { item: PreviewMedia | undefined }) {
  if (!item?.url) {
    return <span className="absolute inset-0 grid place-items-center text-[11px] text-neutral-400">{item ? 'Procesando…' : 'Sin archivos'}</span>
  }
  if (item.playable) return <video src={item.url} className="absolute inset-0 size-full object-cover" muted playsInline loop autoPlay />
  return <img src={item.url} alt="" className="absolute inset-0 size-full object-cover" />
}

/** Story o reel: 9:16 a pantalla completa con el nombre encima. */
export function VerticalFrame({ name, avatarUrl, item, caption }: { name: string; avatarUrl: string | null; item: PreviewMedia | undefined; caption?: string }) {
  return (
    <Phone>
      <div className="relative aspect-[9/16] bg-neutral-900">
        <MediaFill item={item} />
        <div className="absolute inset-x-0 top-0 flex items-center gap-2 bg-gradient-to-b from-black/60 to-transparent p-3 text-[12px] font-semibold text-white">
          <Avatar url={avatarUrl} name={name} />
          {name.replace(/^@/, '')}
        </div>
        {caption?.trim() && <p className="absolute inset-x-3 bottom-3 line-clamp-2 text-[12px] text-white drop-shadow">{caption}</p>}
      </div>
    </Phone>
  )
}
```

`apps/web/src/app/(app)/posts/preview/instagram-preview.tsx`:

```tsx
'use client'

import { useState } from 'react'
import { Bookmark, ChevronLeft, ChevronRight, Heart, MessageCircle, Send } from 'lucide-react'
import type { Format } from '@programador/publishers/rules'
import { feedAspect, IG_CAPTION, truncateCaption, type PreviewMedia } from '@/lib/posts/preview'
import { cn } from '@/lib/ui/cn'
import { Avatar, MediaFill, Phone, VerticalFrame } from './parts'

export function InstagramPreview({ name, avatarUrl, caption, media, format }: {
  name: string
  avatarUrl: string | null
  caption: string
  media: PreviewMedia[]
  format: Format
}) {
  const [index, setIndex] = useState(0)
  const i = Math.min(index, Math.max(media.length - 1, 0))
  const handle = name.replace(/^@/, '')

  if (format === 'story') return <VerticalFrame name={name} avatarUrl={avatarUrl} item={media[0]} />
  if (format === 'reel') return <VerticalFrame name={name} avatarUrl={avatarUrl} item={media[0]} caption={caption} />

  const cut = truncateCaption(caption, IG_CAPTION)
  return (
    <Phone>
      <div className="flex items-center gap-2 px-3 py-2 text-[12px] font-semibold text-neutral-900">
        <Avatar url={avatarUrl} name={name} />
        {handle}
      </div>
      {/* Instagram recorta todo el carrusel a la proporción del primer elemento. */}
      <div className="relative bg-neutral-100" style={{ aspectRatio: feedAspect(media[0]?.width ?? 0, media[0]?.height ?? 0) }}>
        <MediaFill item={media[i]} />
        {media.length > 1 && (
          <>
            <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] text-white">{i + 1}/{media.length}</span>
            {i > 0 && (
              <button type="button" aria-label="Anterior" onClick={() => setIndex(i - 1)} className="absolute left-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-neutral-900">
                <ChevronLeft className="size-4" aria-hidden />
              </button>
            )}
            {i < media.length - 1 && (
              <button type="button" aria-label="Siguiente" onClick={() => setIndex(i + 1)} className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-neutral-900">
                <ChevronRight className="size-4" aria-hidden />
              </button>
            )}
          </>
        )}
      </div>
      <div className="flex items-center gap-3 px-3 py-2 text-neutral-900">
        <Heart className="size-5" aria-hidden />
        <MessageCircle className="size-5" aria-hidden />
        <Send className="size-5" aria-hidden />
        <div className="flex flex-1 justify-center gap-1">
          {media.length > 1 && media.map((m, n) => <span key={m.id} className={cn('size-1.5 rounded-full', n === i ? 'bg-blue' : 'bg-neutral-300')} />)}
        </div>
        <Bookmark className="size-5" aria-hidden />
      </div>
      {caption.trim() && (
        <p className="whitespace-pre-line px-3 pb-3 text-[12px] leading-snug text-neutral-900">
          <span className="font-semibold">{handle}</span> {cut.text}
          {cut.truncated && <span className="text-neutral-500">… más</span>}
        </p>
      )}
    </Phone>
  )
}
```

`apps/web/src/app/(app)/posts/preview/facebook-preview.tsx`:

```tsx
import { Globe } from 'lucide-react'
import type { Format } from '@programador/publishers/rules'
import { FB_CAPTION, feedAspect, truncateCaption, type PreviewMedia } from '@/lib/posts/preview'
import { Avatar, MediaFill, VerticalFrame } from './parts'

export function FacebookPreview({ name, avatarUrl, caption, media, format }: {
  name: string
  avatarUrl: string | null
  caption: string
  media: PreviewMedia[]
  format: Format
}) {
  if (format === 'story') return <VerticalFrame name={name} avatarUrl={avatarUrl} item={media[0]} />
  if (format === 'reel') return <VerticalFrame name={name} avatarUrl={avatarUrl} item={media[0]} caption={caption} />

  const cut = truncateCaption(caption, FB_CAPTION)
  const shown = media.slice(0, 4)
  const extra = media.length - shown.length
  return (
    <div className="mx-auto w-full max-w-[360px] overflow-hidden rounded-chip border border-neutral-200 bg-white text-neutral-900 shadow-pop">
      <div className="flex items-center gap-2 p-3">
        <Avatar url={avatarUrl} name={name} />
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold">{name}</p>
          <p className="flex items-center gap-1 text-[11px] text-neutral-500">Ahora · <Globe className="size-3" aria-hidden /></p>
        </div>
      </div>
      {caption.trim() && (
        <p className="whitespace-pre-line px-3 pb-2 text-[13px] leading-snug">
          {cut.text}
          {cut.truncated && <span className="font-semibold text-neutral-500">… Ver más</span>}
        </p>
      )}
      {media.length === 1 && (
        <div className="relative bg-neutral-100" style={{ aspectRatio: feedAspect(media[0].width, media[0].height) }}>
          <MediaFill item={media[0]} />
        </div>
      )}
      {media.length > 1 && (
        <div className="grid grid-cols-2 gap-0.5">
          {shown.map((m, n) => (
            <div key={m.id} className="relative aspect-square bg-neutral-100">
              <MediaFill item={m} />
              {n === shown.length - 1 && extra > 0 && (
                <span className="absolute inset-0 grid place-items-center bg-black/50 text-xl font-semibold text-white">+{extra}</span>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="flex justify-around border-t border-neutral-200 px-3 py-2 text-[12px] text-neutral-500">
        <span>Me gusta</span>
        <span>Comentar</span>
        <span>Compartir</span>
      </div>
    </div>
  )
}
```

`apps/web/src/app/(app)/posts/preview/preview-panel.tsx`:

```tsx
'use client'

import { useState } from 'react'
import type { Format, Network } from '@programador/publishers/rules'
import { NetworkIcon } from '@/components/ui/network-icon'
import type { PreviewMedia } from '@/lib/posts/preview'
import { cn } from '@/lib/ui/cn'
import { FacebookPreview } from './facebook-preview'
import { InstagramPreview } from './instagram-preview'

export interface PreviewTarget {
  accountId: string
  network: Network
  name: string
  avatarUrl: string | null
  format: Format
  caption: string
}

export function PreviewPanel({ targets, media }: { targets: PreviewTarget[]; media: PreviewMedia[] }) {
  const [active, setActive] = useState<string | null>(null)
  const current = targets.find((t) => t.accountId === active) ?? targets[0]

  if (!current) {
    return (
      <div className="grid min-h-60 place-items-center rounded-row border border-dashed border-line-strong p-6 text-center text-body text-muted">
        Elige una cuenta para ver cómo se verá la publicación.
      </div>
    )
  }

  const props = { name: current.name, avatarUrl: current.avatarUrl, caption: current.caption, media, format: current.format }
  return (
    <div className="space-y-3">
      {targets.length > 1 && (
        <div className="flex flex-wrap justify-center gap-1.5" role="tablist" aria-label="Vista previa por cuenta">
          {targets.map((t) => (
            <button
              key={t.accountId}
              type="button"
              role="tab"
              aria-selected={t.accountId === current.accountId}
              onClick={() => setActive(t.accountId)}
              className={cn('inline-flex items-center gap-1.5 rounded-badge px-2.5 py-1 text-control', t.accountId === current.accountId ? 'bg-primary-soft text-primary-text' : 'text-fg-2 hover:bg-line/50')}
            >
              <NetworkIcon network={t.network} className="size-3.5" />
              <span className="max-w-28 truncate">{t.name}</span>
            </button>
          ))}
        </div>
      )}
      {current.network === 'instagram' && <InstagramPreview key={current.accountId} {...props} />}
      {current.network === 'facebook' && <FacebookPreview {...props} />}
      <p className="text-center text-meta text-muted">Vista aproximada: la red puede ajustar el recorte.</p>
    </div>
  )
}
```

- [ ] **Step 2: Verificar**

Run: `pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: limpio (lint puede avisar `no-img-element`; son advertencias, no errores).

- [ ] **Step 3: Commit**

```bash
git add "apps/web/src/app/(app)/posts/preview"
git commit -m "feat(web): vista previa de Instagram y Facebook"
```

---

### Task 5: Subida directa, miniaturas y selector de cuentas

**Files:**
- Create: `apps/web/src/app/(app)/posts/use-direct-upload.ts`, `media-strip.tsx`, `account-picker.tsx`

- [ ] **Step 1: Implementación**

`apps/web/src/app/(app)/posts/use-direct-upload.ts`:

```ts
'use client'

import { useState } from 'react'
import { putPart, uploadParts } from '@/lib/media/multipart'
import type { LibraryItem } from '@/lib/posts/queries'
import { abortMediaUpload, completeMediaUpload, startMediaUpload } from '../brands/[id]/media/actions'

export const UPLOAD_ACCEPT = 'image/jpeg,image/png,video/mp4,video/quicktime'

export interface UploadingItem {
  key: string
  name: string
  kind: 'image' | 'video'
  localUrl: string
  progress: number
  error?: string
}

/**
 * Sube archivos a la biblioteca de la marca desde el editor (mismas acciones que la biblioteca).
 * Al terminar entrega el archivo como "procesándose" y su copia local para la vista previa.
 */
export function useDirectUpload(brandId: string, onUploaded: (item: LibraryItem, localUrl: string) => void) {
  const [uploads, setUploads] = useState<UploadingItem[]>([])
  const patch = (key: string, change: Partial<UploadingItem>) =>
    setUploads((prev) => prev.map((u) => (u.key === key ? { ...u, ...change } : u)))

  async function uploadOne(file: File) {
    const key = crypto.randomUUID()
    const localUrl = URL.createObjectURL(file)
    const kind = file.type.startsWith('video/') ? 'video' : 'image'
    setUploads((prev) => [...prev, { key, name: file.name, kind, localUrl, progress: 0 }])
    const started = await startMediaUpload({ brandId, filename: file.name, mime: file.type, size: file.size })
    if ('error' in started) return patch(key, { error: started.error })
    try {
      const parts = await uploadParts(file, started.parts, started.partSize, {
        put: putPart,
        onProgress: (bytes) => patch(key, { progress: Math.round((bytes / file.size) * 100) }),
      })
      const done = await completeMediaUpload(started.assetId, parts)
      if ('error' in done) return patch(key, { error: done.error })
      setUploads((prev) => prev.filter((u) => u.key !== key))
      onUploaded(
        { id: started.assetId, name: file.name, thumbUrl: null, ready: false, failed: false, kind, mime: file.type, width: 0, height: 0, durationSec: null, sizeBytes: file.size, videoCodec: null },
        localUrl,
      )
    } catch {
      await abortMediaUpload(started.assetId)
      patch(key, { error: 'Falló la subida. Intenta de nuevo.' })
    }
  }

  return {
    uploads,
    busy: uploads.some((u) => !u.error),
    upload: (files: FileList | File[]) => Promise.all(Array.from(files).map(uploadOne)),
    dismiss: (key: string) => setUploads((prev) => prev.filter((u) => u.key !== key)),
  }
}
```

`apps/web/src/app/(app)/posts/media-strip.tsx`:

```tsx
'use client'

import { useState } from 'react'
import { ChevronLeft, ChevronRight, Film, X } from 'lucide-react'
import type { LibraryItem } from '@/lib/posts/queries'
import { cn } from '@/lib/ui/cn'
import type { UploadingItem } from './use-direct-upload'

/** Archivos elegidos (ordenables arrastrando o con flechas) y los que se están subiendo. */
export function MediaStrip({ media, previewUrl, uploads, onRemove, onMove, onReorder, onDismissUpload }: {
  media: LibraryItem[]
  previewUrl: (m: LibraryItem) => string | null
  uploads: UploadingItem[]
  onRemove: (id: string) => void
  onMove: (id: string, delta: number) => void
  onReorder: (dragged: string, target: string) => void
  onDismissUpload: (key: string) => void
}) {
  const [dragging, setDragging] = useState<string | null>(null)
  if (!media.length && !uploads.length) return null
  const iconButton = 'grid size-6 place-items-center rounded-badge'

  return (
    <ol className="flex flex-wrap gap-2">
      {media.map((m, i) => {
        const url = previewUrl(m)
        return (
          <li
            key={m.id}
            draggable
            onDragStart={() => setDragging(m.id)}
            onDragEnd={() => setDragging(null)}
            onDragOver={(e) => dragging && dragging !== m.id && e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              if (dragging) onReorder(dragging, m.id)
              setDragging(null)
            }}
            className={cn('w-24 cursor-grab overflow-hidden rounded-chip border border-line bg-bg active:cursor-grabbing', dragging === m.id && 'opacity-40')}
          >
            <div className="relative aspect-[3/4] bg-line">
              {m.failed ? (
                <span className="absolute inset-0 grid place-items-center p-1 text-center text-meta text-danger-text">No se pudo procesar; quítalo</span>
              ) : url ? (
                <img src={url} alt="" className="absolute inset-0 size-full object-cover" />
              ) : null}
              {!m.ready && !m.failed && <span className="absolute inset-x-0 bottom-0 bg-scrim px-1 py-0.5 text-center text-badge text-white">Procesando…</span>}
              {m.kind === 'video' && <Film className="absolute left-1 top-1 size-4 text-white drop-shadow" aria-label="Video" />}
              <span className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-scrim font-mono text-badge text-white">{i + 1}</span>
            </div>
            <div className="flex items-center justify-between px-0.5">
              <button type="button" onClick={() => onMove(m.id, -1)} aria-label="Mover antes" className={cn(iconButton, 'text-fg-2 hover:bg-line')}><ChevronLeft className="size-3.5" aria-hidden /></button>
              <button type="button" onClick={() => onRemove(m.id)} aria-label="Quitar" className={cn(iconButton, 'text-danger-text hover:bg-danger-soft')}><X className="size-3.5" aria-hidden /></button>
              <button type="button" onClick={() => onMove(m.id, 1)} aria-label="Mover después" className={cn(iconButton, 'text-fg-2 hover:bg-line')}><ChevronRight className="size-3.5" aria-hidden /></button>
            </div>
          </li>
        )
      })}
      {uploads.map((u) => (
        <li key={u.key} className="w-24 overflow-hidden rounded-chip border border-line bg-bg">
          <div className="relative aspect-[3/4] bg-line">
            {u.kind === 'image' ? <img src={u.localUrl} alt="" className="absolute inset-0 size-full object-cover opacity-50" /> : <Film className="absolute inset-0 m-auto size-6 text-muted" aria-hidden />}
            {u.error ? (
              <span className="absolute inset-0 grid place-items-center bg-danger-soft p-1 text-center text-meta text-danger-text">{u.error}</span>
            ) : (
              <div className="absolute inset-x-2 bottom-2 h-1 overflow-hidden rounded-full bg-scrim" role="progressbar" aria-valuenow={u.progress} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full bg-pink transition-all" style={{ width: `${u.progress}%` }} />
              </div>
            )}
          </div>
          <p className="truncate px-1 py-1 text-meta text-muted">
            {u.error ? <button type="button" onClick={() => onDismissUpload(u.key)} className="text-danger-text underline">Quitar</button> : `Subiendo ${u.progress}%`}
          </p>
        </li>
      ))}
    </ol>
  )
}
```

`apps/web/src/app/(app)/posts/account-picker.tsx`:

```tsx
'use client'

import type { Network } from '@programador/publishers/rules'
import { NETWORK_COLOR, NetworkIcon } from '@/components/ui/network-icon'
import { NETWORK_LABEL } from '@/lib/posts/formats'
import type { AccountLite } from '@/lib/posts/queries'
import { cn } from '@/lib/ui/cn'

/** Círculos de cuentas con la insignia de su red; activa = anillo rosa. */
export function AccountPicker({ accounts, enabled, comingSoon, onToggle }: {
  accounts: AccountLite[]
  enabled: string[]
  comingSoon: Network[]
  onToggle: (accountId: string) => void
}) {
  return (
    <div className="flex flex-wrap gap-3">
      {accounts.map((a) => {
        const on = enabled.includes(a.id)
        const needsReconnect = a.status !== 'active'
        // Una cuenta por reconectar no se puede activar, pero sí desactivar.
        const blocked = needsReconnect && !on
        return (
          <button
            key={a.id}
            type="button"
            aria-pressed={on}
            disabled={blocked}
            onClick={() => onToggle(a.id)}
            title={`${a.display_name} · ${NETWORK_LABEL[a.network]}${needsReconnect ? ' · reconectar la cuenta' : ''}`}
            className={cn('flex w-14 flex-col items-center gap-1 disabled:cursor-not-allowed', !on && 'opacity-50 hover:opacity-100')}
          >
            <span className={cn('relative grid size-11 place-items-center rounded-full', on && 'ring-2 ring-pink ring-offset-2 ring-offset-surface')}>
              <span className="grid size-full place-items-center overflow-hidden rounded-full bg-line text-group text-fg">
                {a.avatar_url ? <img src={a.avatar_url} alt="" className="size-full object-cover" /> : a.display_name.replace(/^@/, '').slice(0, 1).toUpperCase()}
              </span>
              <span className="absolute -bottom-0.5 -right-0.5 grid size-[18px] place-items-center rounded-full text-white ring-2 ring-surface" style={{ backgroundColor: NETWORK_COLOR[a.network] }}>
                <NetworkIcon network={a.network} className="size-3" />
              </span>
              {needsReconnect && <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-danger-text ring-2 ring-surface" aria-label="Reconectar" />}
            </span>
            <span className="w-full truncate text-center text-meta text-fg-2">{a.display_name.replace(/^@/, '')}</span>
          </button>
        )
      })}
      {comingSoon.map((n) => (
        <span key={n} title={`${NETWORK_LABEL[n]}: pronto`} className="flex w-14 flex-col items-center gap-1 opacity-40">
          <span className="grid size-11 place-items-center rounded-full border border-dashed border-line-strong text-fg-2">
            <NetworkIcon network={n} className="size-5" />
          </span>
          <span className="text-meta text-muted">Pronto</span>
        </span>
      ))}
    </div>
  )
}
```

- [ ] **Step 2: Verificar**

Run: `pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: limpio. Si `LibraryItem` exige otro campo al construirlo en `use-direct-upload.ts`, agrégalo con su valor vacío.

- [ ] **Step 3: Commit**

```bash
git add "apps/web/src/app/(app)/posts/use-direct-upload.ts" "apps/web/src/app/(app)/posts/media-strip.tsx" "apps/web/src/app/(app)/posts/account-picker.tsx"
git commit -m "feat(web): subida directa, miniaturas ordenables y selector de cuentas con iconos"
```

---

### Task 6: Editor reescrito

**Files:**
- Modify: `apps/web/src/app/(app)/posts/post-editor.tsx` (reemplazo completo)
- Modify: `apps/web/src/app/(app)/brands/[id]/posts/new/page.tsx`, `apps/web/src/app/(app)/posts/[postId]/edit/page.tsx` (envolver el editor en `Card`)

Comportamiento que **debe** conservarse del editor actual (compáralo antes de reemplazar): el texto propio vacío o en blanco usa el texto general; los archivos que fallaron se ven y se pueden quitar; una cuenta por reconectar no se puede activar pero sí desactivar; `savePost(input, 'draft' | 'schedule')` con el mismo `SaveInput`; tras guardar con éxito va al detalle; si una publicación nueva quedó guardada pero falló algo, se pasa a su edición.

- [ ] **Step 1: Implementación**

`apps/web/src/app/(app)/posts/post-editor.tsx`:

```tsx
'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarClock, CircleAlert, Images, Save, Send, TriangleAlert, Upload } from 'lucide-react'
import type { Format, Issue, Network } from '@programador/publishers/rules'
import { Button, Input, Notice, Textarea } from '@/components/ui'
import { NetworkIcon } from '@/components/ui/network-icon'
import { canPublish, CONTENT_TYPE_LABEL, formatFor, suggestType, typeFromFormats, typesFor, type ContentType } from '@/lib/posts/content-type'
import { NETWORK_LABEL } from '@/lib/posts/formats'
import { groupIssues } from '@/lib/posts/issues'
import type { PreviewMedia } from '@/lib/posts/preview'
import type { AccountLite, BrandLite, LibraryItem } from '@/lib/posts/queries'
import { validatePost } from '@/lib/posts/validate'
import { cn } from '@/lib/ui/cn'
import { AccountPicker } from './account-picker'
import { savePost, type SaveInput } from './actions'
import { MediaStrip } from './media-strip'
import { refreshMedia } from './media-actions'
import { PreviewPanel, type PreviewTarget } from './preview/preview-panel'
import { UPLOAD_ACCEPT, useDirectUpload } from './use-direct-upload'

export interface EditorInitial {
  postId: string | null
  caption: string
  scheduledLocal: string
  mediaIds: string[]
  targets: { accountId: string; format: Format; captionOverride: string }[]
}

const CAPTION_LIMIT: Record<Network, number> = { instagram: 2200, facebook: 63206, tiktok: 2200, youtube: 5000 }
const SOON: Network[] = ['tiktok', 'youtube']
const POLL_MS = 3000

/** 'YYYY-MM-DDTHH:mm' → 'DD/MM HH:mm' */
const shortLocal = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}`

export function PostEditor({ brand, accounts, library, initial, onSaved, onCreatedDraft, onCancel }: {
  brand: BrandLite
  accounts: AccountLite[]
  library: LibraryItem[]
  initial: EditorInitial
  /** Al guardar con éxito; por defecto abre el detalle. */
  onSaved?: (postId: string) => void
  /** Una publicación nueva quedó guardada pero algo falló (p. ej. no se programó); por defecto abre su edición. */
  onCreatedDraft?: (postId: string) => void
  onCancel?: () => void
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [items, setItems] = useState<LibraryItem[]>(library)
  const [localUrls, setLocalUrls] = useState<Record<string, string>>({})
  const [caption, setCaption] = useState(initial.caption)
  const [scheduledLocal, setScheduledLocal] = useState(initial.scheduledLocal)
  const [mediaIds, setMediaIds] = useState<string[]>(initial.mediaIds)
  const [enabled, setEnabled] = useState<string[]>(initial.targets.map((t) => t.accountId))
  const [overrides, setOverrides] = useState<Record<string, string>>(() => Object.fromEntries(initial.targets.map((t) => [t.accountId, t.captionOverride])))
  const [type, setType] = useState<ContentType | null>(() => typeFromFormats(initial.targets.map((t) => t.format), initial.mediaIds.length))
  const [tab, setTab] = useState('general')
  const [showLibrary, setShowLibrary] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [serverIssues, setServerIssues] = useState<Record<string, Issue[]>>({})

  const { uploads, busy, upload, dismiss } = useDirectUpload(brand.id, (item, localUrl) => {
    setItems((prev) => [item, ...prev.filter((m) => m.id !== item.id)])
    setLocalUrls((prev) => ({ ...prev, [item.id]: localUrl }))
    setMediaIds((prev) => [...prev, item.id])
  })

  const byId = useMemo(() => new Map(items.map((m) => [m.id, m])), [items])
  const selectedMedia = mediaIds.map((id) => byId.get(id)).filter((m): m is LibraryItem => m !== undefined)
  const publishable = accounts.filter((a) => canPublish(a.network))
  const comingSoon = SOON.filter((n) => !accounts.some((a) => a.network === n))
  const active = publishable.filter((a) => enabled.includes(a.id))
  const networks = [...new Set(active.map((a) => a.network))]
  const available = typesFor(networks.length ? networks : ['instagram', 'facebook'])
  const wanted = type ?? suggestType(selectedMedia)
  const effectiveType = available.includes(wanted) ? wanted : available[0]

  const resolved = active.map((a) => ({ account: a, format: formatFor(a.network, effectiveType) }))
  const enabledTargets = resolved.flatMap(({ account, format }) =>
    format ? [{ accountId: account.id, network: account.network, format, captionOverride: overrides[account.id] ?? '' }] : [],
  )
  const issues: Record<string, Issue[]> = { ...validatePost({ caption, media: selectedMedia, targets: enabledTargets }), ...serverIssues }
  for (const { account, format } of resolved) {
    if (!format) issues[account.id] = [{ severity: 'error', code: 'type_unsupported', message: `${NETWORK_LABEL[account.network]} no publica "${CONTENT_TYPE_LABEL[effectiveType]}".` }]
  }
  const hasErrors = active.some((a) => (issues[a.id] ?? []).some((i) => i.severity === 'error'))

  // Mientras el worker procesa los archivos nuevos, se consulta su estado.
  const waiting = selectedMedia.filter((m) => !m.ready && !m.failed).map((m) => m.id).join(',')
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(async () => {
      const fresh = await refreshMedia(brand.id, waiting.split(','))
      if (fresh.length) setItems((prev) => prev.map((m) => fresh.find((f) => f.id === m.id) ?? m))
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [waiting, brand.id])

  const currentTab = tab === 'general' || active.some((a) => a.id === tab) ? tab : 'general'
  const tabAccount = active.find((a) => a.id === currentTab)
  const text = tabAccount ? overrides[tabAccount.id] ?? '' : caption
  const limit = tabAccount ? CAPTION_LIMIT[tabAccount.network] : Math.min(...(networks.length ? networks : ['instagram' as Network]).map((n) => CAPTION_LIMIT[n]))
  const count = [...text].length

  const previewUrl = (m: LibraryItem) => localUrls[m.id] ?? m.thumbUrl
  const previewMedia: PreviewMedia[] = selectedMedia.map((m) => ({
    id: m.id,
    kind: m.kind,
    url: previewUrl(m),
    playable: Boolean(localUrls[m.id]) && m.kind === 'video',
    width: m.width,
    height: m.height,
  }))
  const previewTargets: PreviewTarget[] = enabledTargets.map((t) => {
    const account = active.find((a) => a.id === t.accountId)!
    return {
      accountId: t.accountId,
      network: t.network,
      name: account.display_name,
      avatarUrl: account.avatar_url,
      format: t.format,
      caption: t.captionOverride.trim() ? t.captionOverride : caption,
    }
  })

  const toggleAccount = (id: string) => setEnabled((prev) => (prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]))
  const toggleMedia = (id: string) => setMediaIds((prev) => (prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]))
  const moveMedia = (id: string, delta: number) =>
    setMediaIds((prev) => {
      const i = prev.indexOf(id)
      const j = i + delta
      if (i < 0 || j < 0 || j >= prev.length) return prev
      const next = [...prev]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  const reorderMedia = (dragged: string, target: string) =>
    setMediaIds((prev) => {
      const without = prev.filter((m) => m !== dragged)
      without.splice(without.indexOf(target) + (prev.indexOf(dragged) < prev.indexOf(target) ? 1 : 0), 0, dragged)
      return without
    })

  function submit(intent: 'draft' | 'schedule') {
    setMessage(null)
    setServerIssues({})
    const input: SaveInput = {
      brandId: brand.id,
      postId: initial.postId,
      caption,
      scheduledLocal: scheduledLocal || null,
      mediaIds,
      targets: enabledTargets.map(({ accountId, format, captionOverride }) => ({ accountId, format, captionOverride })),
    }
    startTransition(async () => {
      const result = await savePost(input, intent)
      if (result.ok) {
        if (onSaved) onSaved(result.postId)
        else router.push(`/posts/${result.postId}`)
        return
      }
      setMessage(result.error)
      if (result.issues) setServerIssues(result.issues)
      if (result.postId && !initial.postId) {
        if (onCreatedDraft) onCreatedDraft(result.postId)
        else router.replace(`/posts/${result.postId}/edit`)
      }
    })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_380px] lg:overflow-hidden">
        <div className="space-y-5 p-4 lg:overflow-y-auto">
          <section className="space-y-2">
            <h3 className="eyebrow">Cuentas</h3>
            {publishable.length === 0 && <Notice tone="active">Esta marca no tiene cuentas de Instagram o Facebook conectadas.</Notice>}
            <AccountPicker accounts={publishable} enabled={enabled} comingSoon={comingSoon} onToggle={toggleAccount} />
          </section>

          <section className="space-y-2">
            <h3 className="eyebrow">Archivos</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              <label
                onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
                onDrop={(e) => {
                  if (!e.dataTransfer.files.length) return
                  e.preventDefault()
                  upload(e.dataTransfer.files)
                }}
                className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-row border-2 border-dashed border-line-strong bg-bg p-4 text-center text-body text-fg-2 hover:border-pink focus-within:border-pink"
              >
                <input
                  type="file"
                  multiple
                  accept={UPLOAD_ACCEPT}
                  className="sr-only"
                  onChange={(e) => {
                    if (e.target.files?.length) upload(e.target.files)
                    e.target.value = ''
                  }}
                />
                <Upload className="size-5 text-pink" aria-hidden />
                Arrastra o elige archivos
                <span className="text-meta text-muted">JPG, PNG, MP4 o MOV · hasta 1 GB</span>
              </label>
              <button
                type="button"
                aria-expanded={showLibrary}
                onClick={() => setShowLibrary(!showLibrary)}
                className="flex flex-col items-center justify-center gap-1 rounded-row border-2 border-dashed border-line-strong bg-bg p-4 text-center text-body text-fg-2 hover:border-pink"
              >
                <Images className="size-5" aria-hidden />
                Elegir de la biblioteca
                <span className="text-meta text-muted">{items.length} archivos de {brand.name}</span>
              </button>
            </div>
            {showLibrary && (
              <ul className="grid max-h-64 grid-cols-4 gap-2 overflow-y-auto rounded-row border border-line bg-bg p-2 sm:grid-cols-6">
                {items.filter((m) => !m.failed).map((m) => {
                  const position = mediaIds.indexOf(m.id)
                  const url = previewUrl(m)
                  return (
                    <li key={m.id}>
                      <button
                        type="button"
                        onClick={() => toggleMedia(m.id)}
                        aria-pressed={position >= 0}
                        title={m.name}
                        className={cn('relative grid aspect-square w-full place-items-center overflow-hidden rounded-chip bg-line', position >= 0 && 'ring-2 ring-pink')}
                      >
                        {url ? <img src={url} alt="" className="absolute inset-0 size-full object-cover" /> : <span className="p-1 text-meta text-muted">{m.ready ? m.name : 'Procesando…'}</span>}
                        {position >= 0 && <span className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-pink text-badge text-white">{position + 1}</span>}
                        {m.kind === 'video' && <span className="absolute bottom-1 left-1 rounded-badge bg-scrim px-1.5 text-badge text-white">Video</span>}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            <MediaStrip
              media={selectedMedia}
              previewUrl={previewUrl}
              uploads={uploads}
              onRemove={toggleMedia}
              onMove={moveMedia}
              onReorder={reorderMedia}
              onDismissUpload={dismiss}
            />
          </section>

          <section className="space-y-2">
            <h3 className="eyebrow">Tipo</h3>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap rounded-ctrl border border-line bg-bg p-0.5" role="radiogroup" aria-label="Tipo de contenido">
                {available.map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={effectiveType === t}
                    onClick={() => setType(t)}
                    className={cn('rounded-[6px] px-3 py-1 text-control', effectiveType === t ? 'bg-line text-fg' : 'text-fg-2 hover:text-fg')}
                  >
                    {CONTENT_TYPE_LABEL[t]}
                  </button>
                ))}
              </div>
              {type === null && <span className="text-meta text-muted">Sugerido según tus archivos</span>}
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="eyebrow">Texto</h3>
            <div className="flex flex-wrap gap-1 border-b border-line" role="tablist" aria-label="Texto por cuenta">
              {[{ id: 'general', label: 'General', network: null as Network | null }, ...active.map((a) => ({ id: a.id, label: a.display_name, network: a.network as Network | null }))].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={currentTab === t.id}
                  onClick={() => setTab(t.id)}
                  className={cn('-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-control', currentTab === t.id ? 'border-pink text-fg' : 'border-transparent text-fg-2 hover:text-fg')}
                >
                  {t.network && <NetworkIcon network={t.network} className="size-3.5" />}
                  <span className="max-w-32 truncate">{t.label}</span>
                  {t.network && overrides[t.id]?.trim() && <span className="size-1.5 rounded-full bg-pink" aria-label="Con texto propio" />}
                </button>
              ))}
            </div>
            <Textarea
              rows={7}
              value={text}
              onChange={(e) => (tabAccount ? setOverrides((prev) => ({ ...prev, [tabAccount.id]: e.target.value })) : setCaption(e.target.value))}
              placeholder={tabAccount ? 'Vacío = usa el texto general' : 'Escribe el texto de la publicación'}
            />
            <div className="flex justify-between gap-2 text-meta text-muted">
              <span>{tabAccount ? `Texto solo para ${tabAccount.display_name}.` : ''}</span>
              <span className={cn('font-mono', count > limit && 'text-danger-text')}>{count.toLocaleString('es-MX')} / {limit.toLocaleString('es-MX')}</span>
            </div>
          </section>

          {active.some((a) => (issues[a.id] ?? []).length > 0) && (
            <section className="space-y-2" aria-label="Avisos">
              {active.map((a) => {
                const list = groupIssues(issues[a.id] ?? [])
                if (!list.length) return null
                return (
                  <div key={a.id} className="space-y-1 rounded-ctrl border border-line bg-bg px-3 py-2">
                    <p className="flex items-center gap-1.5 text-control text-fg"><NetworkIcon network={a.network} className="size-3.5" />{a.display_name}</p>
                    {list.map((i) => (
                      <p key={`${i.code}-${i.message}`} className={cn('flex items-start gap-1.5 text-body', i.severity === 'error' ? 'text-danger-text' : 'text-active-text')}>
                        {i.severity === 'error' ? <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
                        <span>{i.message}{i.count > 1 && ` (${i.count} archivos)`}</span>
                      </p>
                    ))}
                  </div>
                )
              })}
            </section>
          )}
        </div>

        <aside className="border-t border-line bg-bg p-4 lg:overflow-y-auto lg:border-l lg:border-t-0" aria-label="Vista previa">
          <PreviewPanel targets={previewTargets} media={previewMedia} />
        </aside>
      </div>

      <footer className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
        <CalendarClock className="size-4 text-muted" aria-hidden />
        <Input inline type="datetime-local" value={scheduledLocal} onChange={(e) => setScheduledLocal(e.target.value)} aria-label="Fecha y hora" />
        <span className="text-meta text-muted">Hora de {brand.name} ({brand.timezone})</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {onCancel && <Button variant="ghost" onClick={onCancel}>Cancelar</Button>}
          <Button disabled={pending || busy} onClick={() => submit('draft')}>
            <Save aria-hidden />Guardar borrador
          </Button>
          <Button variant="primary" disabled={pending || busy || hasErrors || enabledTargets.length === 0 || !scheduledLocal} onClick={() => submit('schedule')}>
            <Send aria-hidden />{pending ? 'Guardando…' : scheduledLocal ? `Programar ${shortLocal(scheduledLocal)}` : 'Programar'}
          </Button>
        </div>
        {message && <Notice className="w-full">{message}</Notice>}
        {!message && hasErrors && enabledTargets.length > 0 && <p className="w-full text-right text-meta text-muted">Corrige los avisos en rojo para poder programar.</p>}
      </footer>
    </div>
  )
}
```

En `apps/web/src/app/(app)/brands/[id]/posts/new/page.tsx` y `apps/web/src/app/(app)/posts/[postId]/edit/page.tsx`, envuelve el `<PostEditor … />` (sin cambiar sus props) así, e importa `Card` de `@/components/ui`:

```tsx
<Card className="flex flex-col overflow-hidden">
  <PostEditor … />
</Card>
```

- [ ] **Step 2: Verificar**

Run: `pnpm --filter @programador/web test && pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: 56 pasan; typecheck limpio; lint sin errores.

En el navegador abre `/brands/<id de Freepi>/posts/new` (Freepi no tiene cuentas): se ve el aviso de "no tiene cuentas", la zona para soltar, Tipo, Texto con pestaña General y la vista previa vacía. No guardes nada aquí.

- [ ] **Step 3: Commit**

```bash
git add "apps/web/src/app/(app)/posts/post-editor.tsx" "apps/web/src/app/(app)/brands/[id]/posts/new/page.tsx" "apps/web/src/app/(app)/posts/[postId]/edit/page.tsx"
git commit -m "feat(web): editor v2 con subida directa, tipo único, texto por cuenta y vista previa"
```

---

### Task 7: El editor se abre sobre el calendario

**Files:**
- Create: `apps/web/src/app/(app)/calendar/post-modal.tsx`, `apps/web/src/app/(app)/calendar/brand-picker-modal.tsx`
- Modify: `apps/web/src/app/(app)/calendar/page.tsx`, `apps/web/src/app/(app)/calendar/calendar-grid.tsx`

- [ ] **Step 1: Ventanas**

`apps/web/src/app/(app)/calendar/post-modal.tsx`:

```tsx
'use client'

import { useCallback } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ExternalLink } from 'lucide-react'
import { BrandDot, StatusBadge } from '@/components/ui'
import { Modal } from '@/components/ui/modal'
import type { AccountLite, BrandLite, LibraryItem } from '@/lib/posts/queries'
import type { TargetStatus } from '@/lib/posts/status'
import { PostEditor, type EditorInitial } from '../posts/post-editor'

export function PostModal({ closeHref, brand, accounts, library, initial, statuses }: {
  closeHref: string
  brand: BrandLite
  accounts: AccountLite[]
  library: LibraryItem[]
  initial: EditorInitial
  statuses: TargetStatus[]
}) {
  const router = useRouter()
  const close = useCallback(() => router.push(closeHref, { scroll: false }), [router, closeHref])
  const title = initial.postId ? 'Editar publicación' : 'Nueva publicación'

  return (
    <Modal
      title={title}
      onClose={close}
      header={
        <>
          <BrandDot color={brand.color} size="md" />
          <h2 className="text-section text-fg">{title}</h2>
          <span className="text-meta text-muted">{brand.name}</span>
          {statuses.map((s, i) => <StatusBadge key={i} status={s} />)}
          {initial.postId && (
            <Link href={`/posts/${initial.postId}`} className="inline-flex items-center gap-1 text-control text-info-text hover:underline">
              Ver detalle<ExternalLink className="size-3.5" aria-hidden />
            </Link>
          )}
        </>
      }
    >
      <PostEditor
        key={initial.postId ?? 'nueva'}
        brand={brand}
        accounts={accounts}
        library={library}
        initial={initial}
        onCancel={close}
        onSaved={() => {
          router.push(closeHref, { scroll: false })
          router.refresh()
        }}
        onCreatedDraft={(postId) => router.replace(`${closeHref}&editar=${postId}`, { scroll: false })}
      />
    </Modal>
  )
}
```

`apps/web/src/app/(app)/calendar/brand-picker-modal.tsx`:

```tsx
'use client'

import { useCallback } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { BrandDot } from '@/components/ui'
import { Modal } from '@/components/ui/modal'

export function BrandPickerModal({ closeHref, options }: { closeHref: string; options: { id: string; name: string; color: string; href: string }[] }) {
  const router = useRouter()
  const close = useCallback(() => router.push(closeHref, { scroll: false }), [router, closeHref])
  return (
    <Modal title="¿Para qué marca es?" size="sm" onClose={close}>
      <ul className="space-y-1 p-3">
        {options.map((o) => (
          <li key={o.id}>
            <Link href={o.href} scroll={false} className="flex items-center gap-3 rounded-ctrl px-3 py-2.5 text-body text-fg hover:bg-line/40">
              <BrandDot color={o.color} size="md" />
              {o.name}
            </Link>
          </li>
        ))}
      </ul>
    </Modal>
  )
}
```

- [ ] **Step 2: Página del calendario**

En `apps/web/src/app/(app)/calendar/page.tsx`:

1. Imports nuevos:

```tsx
import { redirect } from 'next/navigation'
import { loadAccounts, loadBrands, loadCalendar, loadLibrary, loadPost } from '@/lib/posts/queries'
import { isEditable } from '@/lib/posts/status'
import { dayKeyInTz, monthGrid, shiftDay, utcToBrandLocal, weekDays } from '@/lib/time'
import { BrandPickerModal } from './brand-picker-modal'
import { PostModal } from './post-modal'
```

(une estos con los imports existentes de esos mismos módulos; no dupliques).

2. La firma y la lectura de parámetros pasan a:

```tsx
export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ vista?: string; dia?: string; marca?: string; nueva?: string; editar?: string; fecha?: string }> }) {
  const { vista, dia, marca, nueva, editar, fecha } = await searchParams
```

3. Después de definir `href`, agrega:

```tsx
  // La URL del calendario sin ventana abierta; siempre lleva '?' porque href pone vista y dia.
  const closeHref = href({})
  const withModal = (params: Record<string, string>) => `${closeHref}&${new URLSearchParams(params).toString()}`
  const newDay = fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : null

  let modal: React.ReactNode = null
  if (editar) {
    const bundle = await loadPost(editar)
    if (bundle) {
      if (!isEditable(bundle.targets)) redirect(`/posts/${editar}`)
      const library = await loadLibrary(bundle.brand.id, bundle.mediaIds)
      modal = (
        <PostModal
          closeHref={closeHref}
          brand={bundle.brand}
          accounts={bundle.accounts}
          library={library}
          statuses={bundle.targets.map((t) => t.status)}
          initial={{
            postId: editar,
            caption: bundle.post.base_caption,
            scheduledLocal: bundle.post.scheduled_at ? utcToBrandLocal(bundle.post.scheduled_at, bundle.brand.timezone) : '',
            mediaIds: bundle.mediaIds,
            targets: bundle.targets.map((t) => ({ accountId: t.social_account_id, format: t.format, captionOverride: t.caption_override ?? '' })),
          }}
        />
      )
    }
  } else if (nueva === 'elegir') {
    modal = (
      <BrandPickerModal
        closeHref={closeHref}
        options={brands.map((b) => ({ id: b.id, name: b.name, color: b.color, href: withModal(newDay ? { nueva: b.id, fecha: newDay } : { nueva: b.id }) }))}
      />
    )
  } else if (nueva) {
    const newBrand = brands.find((b) => b.id === nueva)
    if (newBrand) {
      const [accounts, library] = await Promise.all([loadAccounts(newBrand.id), loadLibrary(newBrand.id)])
      modal = (
        <PostModal
          closeHref={closeHref}
          brand={newBrand}
          accounts={accounts}
          library={library}
          statuses={[]}
          initial={{ postId: null, caption: '', scheduledLocal: newDay ? `${newDay}T10:00` : '', mediaIds: [], targets: [] }}
        />
      )
    }
  }
```

4. En `actions` del `PageHeader`, reemplaza el bloque `{brandId && (<ButtonLink href={`/brands/${brandId}/posts/new`} …>Nueva</ButtonLink>)}` por:

```tsx
            <ButtonLink href={withModal({ nueva: brandId ?? 'elegir' })} scroll={false} variant="primary"><Plus aria-hidden />Nuevo post</ButtonLink>
```

5. Reemplaza el `<CalendarGrid … newPostBrandId={brandId ?? null} />` por:

```tsx
      <CalendarGrid days={days} items={items} currentMonth={view === 'mes' ? anchor.slice(0, 7) : null} today={today} baseHref={closeHref} newPostBrand={brandId ?? 'elegir'} />
      {modal}
```

- [ ] **Step 3: Cuadrícula**

En `apps/web/src/app/(app)/calendar/calendar-grid.tsx`:

1. Props: reemplaza `newPostBrandId: string | null` por:

```tsx
  /** URL actual del calendario (con '?'); se le agregan los parámetros de la ventana. */
  baseHref: string
  /** Marca para "+" en un día: la filtrada o 'elegir'. */
  newPostBrand: string
```

y en la desestructuración de props cambia `newPostBrandId` por `baseHref, newPostBrand`.

2. El enlace "+" de cada día pasa a mostrarse en todo día no pasado:

```tsx
                    {!past && (
                      <Link
                        href={`${baseHref}&nueva=${newPostBrand}&fecha=${day}`}
                        scroll={false}
                        className="ml-auto grid size-5 place-items-center rounded-badge text-muted opacity-0 hover:bg-line hover:text-fg group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                        title="Nueva publicación"
                        aria-label="Nueva publicación"
                      >
                        <Plus className="size-3.5" aria-hidden />
                      </Link>
                    )}
```

(conserva exactamente las clases que tenga hoy ese enlace si difieren; lo único que cambia es la condición y el `href`).

3. En el `<Link>` de cada publicación, el `href` pasa a:

```tsx
                        href={movable ? `${baseHref}&editar=${item.postId}` : `/posts/${item.postId}`}
                        scroll={false}
```

Todo lo demás (arrastrar, `MOVABLE`, `reschedulePost`) queda igual.

- [ ] **Step 4: Verificar**

Run: `pnpm --filter @programador/web test && pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: 56 pasan; typecheck limpio; lint sin errores. Y `grep -rn "newPostBrandId" apps/web/src` sin resultados.

- [ ] **Step 5: Commit**

```bash
git add "apps/web/src/app/(app)/calendar"
git commit -m "feat(web): el editor se abre en ventana sobre el calendario"
```

---

### Task 8: Prueba en el navegador y revisión

**Files:** solo correcciones puntuales que salgan.

- [ ] **Step 1: Pruebas completas**

Run: `pnpm test && pnpm typecheck && pnpm --filter @programador/web lint`
Expected: web 56, publishers 164 (+1 skipped), worker 69, storage 8; typecheck limpio; lint sin errores.

- [ ] **Step 2: Recorrido (worker encendido para que los archivos se procesen)**

En http://localhost:3000, en oscuro y en claro, con ancho de escritorio y de celular (375px):

1. Calendario sin marca → "Nuevo post" → elegir **Freepi** (no tiene cuentas) → la ventana abre con el aviso de cuentas. Cerrar con Esc: vuelve al calendario sin perder mes ni vista.
2. "+" de un día futuro → elegir Freepi → la fecha viene puesta a las 10:00.
3. Con Freepi: arrastrar 2 imágenes 3:4 de prueba (o elegirlas) → miniaturas con barra de subida, luego "Procesando…", luego listas (≈15 s con el worker). Ordenar arrastrando. Tipo cambia solo a Carrusel.
4. Guardar borrador → se cierra la ventana y aparece en el calendario si tiene fecha; clic en él → abre en la ventana con "Editar publicación" y "Ver detalle".
5. Borrar el borrador de prueba desde "Ver detalle" → Borrar.
6. Abrir la ventana con Freeleads (cuentas reales) **sin guardar**: activar @freeleadscrm y la página, elegir de la biblioteca las 7 imágenes 3:4 → **no** aparece el aviso de proporción; la vista previa de Instagram muestra el carrusel "1/7" con flechas y la de Facebook la cuadrícula "+3"; las pestañas de texto funcionan. Cerrar sin guardar.

- [ ] **Step 3: Corregir y cerrar**

Corrige lo que falle con el mínimo cambio, corre las pruebas y haz commit:

```bash
git add apps/web packages/publishers
git commit -m "fix(web): ajustes de la prueba del editor v2"
```
