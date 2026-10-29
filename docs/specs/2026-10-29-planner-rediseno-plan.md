# Planner: plan del rediseño

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Renombrar a Planner con wordmark trazado, nuevo tema oscuro, menú con fecha y calendario chico y tarjeta de espacio, página "Hoy", Pendientes en tablero y tarjetas del calendario renovadas.

**Architecture:** Cambios solo en `apps/web`. Lógica pura en `lib/` con pruebas (fase del día, columnas del tablero, rango de la línea de tiempo, días con publicaciones). Componentes de servidor para cargar datos, de cliente solo donde hay hora del navegador o interacción.

**Tech Stack:** Next.js 15 App Router, React 19, Tailwind 4 (tokens en `app/globals.css` con `@theme inline`), `next/font/google`, Supabase, vitest.

Spec: `docs/specs/2026-10-29-planner-rediseno-design.md`.

## Reglas del repo (todas las tareas)

- Texto visible y comentarios en español, estilo del código vecino. `cn` solo concatena: usa variantes de componentes (`components/ui`).
- **Nunca** `supabase db reset` ni `next build`/`pnpm build` (el usuario tiene `pnpm dev` en :3000).
- Comandos: `pnpm --filter web test`, `pnpm --filter web typecheck`, `pnpm --filter web lint` (0 errores).
- Revisar en el navegador `http://localhost:3000` (sesión iniciada) en oscuro y claro, y a 375 px de ancho.
- Commit por tarea, mensaje en español terminado en `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Solo tus archivos.

---

### Task 1: Tema oscuro, etiquetas mono y wordmark Planner

**Files:** `apps/web/src/app/globals.css`, `app/layout.tsx`, `components/ui/wordmark.tsx`, `app/(app)/sidebar.tsx` (solo el estilo del elemento activo), `app/login/page.tsx` y cualquier texto "Programador" visible (`grep -rn "Programador" apps/web/src`).

- [ ] **Step 1:** En `app/layout.tsx`, cargar `Sacramento` (`weight: '400'`, `variable: '--font-sacramento'`) junto a Bricolage y JetBrains y agregarla al `<html>`. `metadata.title` = "Planner".
- [ ] **Step 2:** Reemplazar el bloque `:root[data-theme="dark"]` con:

```css
:root[data-theme="dark"] {
  color-scheme: dark;
  --bg: #0D0D10;
  --surface: #141418;
  --surface-2: #1C1C22;
  --border: #24242B;
  --border-strong: #2E2E36;
  --text: #F2F2F5;
  --text-2: #B4B4BE;
  --text-muted: #8A8A96;
  --glass: rgba(13, 13, 16, .70);
  --glass-dense: rgba(20, 20, 24, .92);
  --scrim: rgba(0, 0, 0, .60);

  --primary-soft: rgba(240, 77, 161, .14);
  --primary-text: #FF8CC6;
  --active-soft: rgba(255, 202, 61, .14);
  --active-text: #FFCA3D;
  --info-soft: rgba(0, 87, 173, .24);
  --info-text: #8DB8EC;
  --success-soft: rgba(95, 174, 79, .16);
  --success-text: #8FC881;
  --danger-soft: rgba(232, 108, 80, .16);
  --danger-text: #F2A08C;

  --nav-active-bg: #1C1C22;
  --nav-active-border: #F04DA1;
  --nav-active-text: #F2F2F5;
  --modal-shadow: rgba(0, 0, 0, .60);
}
```

  En `:root` agregar `--surface-2: #F1F1F7;` y cambiar `--nav-active-bg: #FFFFFF; --nav-active-border: #F04DA1; --nav-active-text: #0B1F4B;`. En `@theme inline` agregar `--color-surface-2: var(--surface-2);`.
- [ ] **Step 3:** `@utility eyebrow`: `font-family: var(--font-mono); font-size: 10.5px; font-weight: 500; letter-spacing: .1em; text-transform: uppercase; color: var(--text-muted);`.
- [ ] **Step 4:** Menú activo (sidebar `ACTIVE`, y la barra móvil si usa el mismo estilo): fondo `bg-nav-active`, texto `text-nav-active-text`, borde transparente y una rayita rosa a la izquierda (`shadow-[inset_2px_0_0_var(--fl-pink)]`). Quitar el borde amarillo anterior.
- [ ] **Step 5: Wordmark** (`components/ui/wordmark.tsx`). Trazo de pluma de grosor parejo (como el "air" de iPad Air): texto SVG con la letra Sacramento, relleno y contorno con el mismo degradado rosa con brillos blancos, puntas redondeadas. Al cargar se dibuja una vez (contorno con `stroke-dasharray`) y luego aparece el relleno; con `prefers-reduced-motion: reduce` aparece directo.

```tsx
'use client'

import { useId } from 'react'
import { Send } from 'lucide-react'

/** "planner" en minúsculas, trazado como con pluma: rosa con brillos blancos (oscuro) o rosa pálido (claro). */
export function Wordmark({ compact }: { compact?: boolean }) {
  const id = useId().replace(/:/g, '')
  return (
    <span className="flex items-center gap-2">
      <span className="grid size-8 shrink-0 place-items-center rounded-ctrl bg-[linear-gradient(160deg,#FFD6EA,#F04DA1_65%,#C2287A)] text-white shadow-[inset_0_-2px_0_rgba(0,0,0,.18),inset_0_2px_0_rgba(255,255,255,.45)]">
        <Send className="size-4" aria-hidden />
      </span>
      {!compact && (
        <svg viewBox="0 0 150 56" className="wordmark h-10 w-auto overflow-visible" role="img" aria-label="Planner">
          <defs>
            <linearGradient id={`wm-${id}`} x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" style={{ stopColor: 'var(--wm-1)' }} />
              <stop offset=".3" style={{ stopColor: 'var(--wm-2)' }} />
              <stop offset=".55" style={{ stopColor: 'var(--wm-3)' }} />
              <stop offset=".8" style={{ stopColor: 'var(--wm-4)' }} />
              <stop offset="1" style={{ stopColor: 'var(--wm-5)' }} />
            </linearGradient>
          </defs>
          <text x="75" y="42" textAnchor="middle" fill={`url(#wm-${id})`} stroke={`url(#wm-${id})`} className="wordmark-text">planner</text>
        </svg>
      )}
    </span>
  )
}
```

  En `app/layout.tsx` cargar `Sacramento` (`weight: '400'`, `variable: '--font-sacramento'`) en lugar de Yellowtail (Step 1). En `globals.css`:

```css
:root { --wm-1: #FF9ACB; --wm-2: #FFD6EA; --wm-3: #F04DA1; --wm-4: #FFC2E0; --wm-5: #D23A8B; }
:root[data-theme="dark"] { --wm-1: #FFD6EA; --wm-2: #FFFFFF; --wm-3: #F773B6; --wm-4: #FFE3F1; --wm-5: #F04DA1; }

.wordmark-text {
  font-family: var(--font-sacramento), cursive;
  font-size: 46px;
  stroke-width: 1.6px;
  stroke-linejoin: round;
  stroke-linecap: round;
  paint-order: stroke;
  stroke-dasharray: 600;
  stroke-dashoffset: 0;
  animation: wordmark-draw 1.8s ease-out both, wordmark-fill .5s ease-out 1.3s both;
}
@keyframes wordmark-draw { from { stroke-dashoffset: 600; } to { stroke-dashoffset: 0; } }
@keyframes wordmark-fill { from { fill-opacity: 0; } to { fill-opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .wordmark-text { animation: none; } }
```

  Ajusta `viewBox`, `x`, `y` y `font-size` para que el trazo no se corte (revisa en el navegador); la animación solo debe correr al cargar la página, no en cada navegación del lado del cliente (el sidebar no se vuelve a montar entre páginas, así que basta con la animación CSS).

  `aria-label` del enlace del logo en el sidebar: "Planner · Hoy" (apunta a `/hoy` desde la Task 3; por ahora `/calendar`).
- [ ] **Step 6:** El logo dice "planner" en minúsculas; el resto de textos usa "Planner". Login: título con `Wordmark` y texto "Entra a Planner". Revisar en el navegador ambos temas.
- [ ] **Step 7:** typecheck/test/lint. **Commit** `feat(web): Planner con tema oscuro nuevo y wordmark trazado`.

---

### Task 2: Menú con fecha, calendario chico y espacio

**Files:** Create `apps/web/src/lib/ui/day.ts`, `lib/ui/day.test.ts`, `app/(app)/sidebar-today.tsx`, `app/(app)/mini-calendar.tsx`, `app/(app)/storage-meter.tsx`; Modify `app/(app)/layout.tsx`, `app/(app)/sidebar.tsx`, `lib/posts/queries.ts`, `app/(app)/brands/storage-usage.tsx` (reutilizar `usageLevel`).

- [ ] **Step 1: Test** `lib/ui/day.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { dayPhase, longDate, monthCells } from './day'

describe('dayPhase', () => {
  it('sol de 6:00 a 18:59 y luna el resto', () => {
    expect(dayPhase(5)).toBe('night')
    expect(dayPhase(6)).toBe('day')
    expect(dayPhase(18)).toBe('day')
    expect(dayPhase(19)).toBe('night')
  })
})

describe('longDate', () => {
  it('día de la semana con mayúscula, día y mes', () => {
    expect(longDate(new Date(2026, 9, 28))).toBe('Miércoles 28 de octubre')
  })
})

describe('monthCells', () => {
  it('semanas de lunes a domingo con los días de fuera del mes', () => {
    const cells = monthCells(2026, 10) // octubre 2026 empieza en jueves
    expect(cells).toHaveLength(35)
    expect(cells[0]).toEqual({ key: '2026-09-28', day: 28, inMonth: false })
    expect(cells[3]).toEqual({ key: '2026-10-01', day: 1, inMonth: true })
  })
})
```

- [ ] **Step 2:** Correr → falla. **Implementar** `lib/ui/day.ts`:

```ts
export type DayPhase = 'day' | 'night'

export function dayPhase(hour: number): DayPhase {
  return hour >= 6 && hour < 19 ? 'day' : 'night'
}

const fmt = new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })

/** "Miércoles 28 de octubre". */
export function longDate(date: Date): string {
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]))
  const weekday = parts.weekday ?? ''
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${parts.day} de ${parts.month}`
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Celdas del mes (month 1–12) en semanas completas de lunes a domingo. */
export function monthCells(year: number, month: number): { key: string; day: number; inMonth: boolean }[] {
  const first = new Date(year, month - 1, 1)
  const offset = (first.getDay() + 6) % 7
  const daysInMonth = new Date(year, month, 0).getDate()
  const total = Math.ceil((offset + daysInMonth) / 7) * 7
  return Array.from({ length: total }, (_, i) => {
    const d = new Date(year, month - 1, 1 - offset + i)
    return { key: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, day: d.getDate(), inMonth: d.getMonth() === month - 1 }
  })
}
```

  Correr → pasa (si `longDate` difiere por el ICU del entorno, ajusta la prueba a lo que produce `es-MX` en Node 22 y anótalo).
- [ ] **Step 3: Datos.** En `lib/posts/queries.ts`, `loadPostDays(fromIso, toIso, brandId?)`: `posts.select('scheduled_at, brands(timezone)')` con `scheduled_at` en el rango (y `brand_id` si viene), devuelve `string[]` de días únicos con `dayKeyInTz`. En `app/(app)/layout.tsx` cargar también `media_storage_usage` (suma de `bytes`) y pasar `storageBytes` al `Sidebar`.
- [ ] **Step 4: `sidebar-today.tsx`** (cliente): calcula con `new Date()` dentro de `useEffect` (evita diferencias entre servidor y navegador; antes de montar muestra un espacio de la misma altura), y se actualiza cada minuto. Muestra `Sun`/`Moon` de lucide (sol en `text-yellow`, luna en `text-primary-text`) y `longDate`. Prop `compact`: solo el ícono con `title` = fecha.
- [ ] **Step 5: `mini-calendar.tsx`** (cliente): estado del mes visible (empieza en el mes actual del navegador), flechas `ChevronLeft/Right` (`aria-label` "Mes anterior"/"Mes siguiente"), cabecera "Octubre 2026", fila L M M J V S D en `eyebrow`, cuadrícula con `monthCells`. Hoy: círculo `bg-pink text-white`; fuera de mes: `text-muted`; con publicaciones: punto de 4 px `bg-yellow` bajo el número. Los días con publicaciones llegan por prop `postDays: string[]` para el mes actual. Al cambiar de mes llama a una server action `loadPostDaysAction(year, month, brandId)` (nueva, en `app/(app)/actions.ts`, que usa `loadPostDays` con el rango del mes en UTC ±1 día) y guarda el resultado. Cada día es un `Link` a `/calendar?vista=semana&fecha=<key>` más `&marca=<id>` si hay marca en la URL (revisa en `calendar/page.tsx` los nombres reales de los parámetros de vista y fecha y úsalos).
- [ ] **Step 6: `storage-meter.tsx`**: tarjeta pequeña `rounded-chip border border-line bg-surface-2 p-2.5` con `eyebrow` "Espacio", `formatBytes(total)` "de 10 GB", barra de 4 px con el color de `usageLevel(total).tone` (success/active/danger → `bg-success-text`/`bg-yellow`/`bg-danger-text`) y enlace a `/brands`. `compact`: un punto de 8 px de ese color con `title`.
- [ ] **Step 7: Sidebar.** Orden: logo → `SidebarToday` → `MiniCalendar` (oculto si `collapsed`) → navegación → marcas → `StorageMeter` → tema → cuenta → contraer. El menú puede necesitar desplazarse en pantallas bajas: `overflow-y-auto` en la parte de marcas, como ya está.
- [ ] **Step 8:** Revisar en el navegador (expandido/contraído, oscuro/claro). typecheck/test/lint. **Commit** `feat(web): menú con fecha, calendario chico y espacio`.

---

### Task 3: Página "Hoy"

**Files:** Create `apps/web/src/lib/ui/timeline.ts`, `lib/ui/timeline.test.ts`, `app/(app)/hoy/page.tsx`, `app/(app)/hoy/day-timeline.tsx`, `app/(app)/hoy/quick-actions.tsx`; Modify `app/page.tsx`, `app/login/actions.ts`, `lib/auth/password.ts` (+ su test), `app/(app)/sidebar.tsx` (`NAV`), `app/(app)/mobile-tabbar.tsx`, `lib/ui/nav.ts` si aplica.

- [ ] **Step 1: Test** `lib/ui/timeline.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { timelineRange, topPercent } from './timeline'

describe('timelineRange', () => {
  it('7:00 a 22:00 por defecto y se amplía por hora completa', () => {
    expect(timelineRange([])).toEqual({ startMin: 420, endMin: 1320 })
    expect(timelineRange([9 * 60, 13 * 60])).toEqual({ startMin: 420, endMin: 1320 })
    expect(timelineRange([6 * 60 + 30, 23 * 60 + 10])).toEqual({ startMin: 360, endMin: 1440 })
  })
})

describe('topPercent', () => {
  it('posición proporcional, limitada a 0–100', () => {
    const r = { startMin: 420, endMin: 1320 }
    expect(topPercent(420, r)).toBe(0)
    expect(topPercent(870, r)).toBe(50)
    expect(topPercent(100, r)).toBe(0)
    expect(topPercent(1400, r)).toBe(100)
  })
})
```

- [ ] **Step 2:** Implementar `lib/ui/timeline.ts`:

```ts
export interface TimelineRange { startMin: number; endMin: number }

/** De 7:00 a 22:00, ampliado a la hora completa si algo cae fuera. */
export function timelineRange(minutes: number[]): TimelineRange {
  const startMin = Math.min(420, ...minutes.map((m) => Math.floor(m / 60) * 60))
  const endMin = Math.max(1320, ...minutes.map((m) => Math.min(1440, Math.ceil((m + 1) / 60) * 60)))
  return { startMin, endMin }
}

export function topPercent(min: number, r: TimelineRange): number {
  const p = ((min - r.startMin) / (r.endMin - r.startMin)) * 100
  return Math.max(0, Math.min(100, Math.round(p * 100) / 100))
}
```

  Correr → pasa.
- [ ] **Step 3: Página** `hoy/page.tsx` (servidor):
  - Nombre: `team_profiles` del usuario (revisa columnas en `supabase/migrations/20261030000001_planning.sql`), si no, parte antes de la @.
  - Rango de hoy: de 36 h antes a 36 h después de ahora en UTC; el cliente filtra por su día local (las zonas varían por marca).
  - Datos: `loadCalendar(from, to)` y actividades del rango (usa la función de `lib/planning/queries.ts` que alimenta el calendario; revisa `loadPlanning` y su forma), y conteos: programadas próximas 7 días (`post_targets` `scheduled` con `posts.scheduled_at` en el rango; si es más simple, cuenta publicaciones en `loadCalendar` de 7 días con algún destino `scheduled`), por aprobar (`pending_approval`), con problemas (`failed`,`expired`,`paused`,`needs_review`), publicadas en los últimos 7 días (`published` con `published_at` ≥ hace 7 días). Consultas con `count: 'exact', head: true`.
  - Encabezado: `PageHeader` con título "Hola, {nombre}" y subtítulo con la fecha (render de cliente para la fecha: reutiliza `SidebarToday` en una variante sin ícono o un componente pequeño).
  - `QuickActions` (cliente): tres botones. Si hay una sola marca, enlaces directos (`/brands/{id}/posts/new`, `/brands/{id}/media`, `/calendar?crear=1&...` para actividad; revisa en `calendar/page.tsx` y `create-chooser-modal.tsx` cómo se abre hoy "Nueva actividad"). Con varias marcas, llevar al flujo de elegir marca que ya existe (`brand-picker-modal.tsx`; si no se puede abrir fuera del calendario, enlazar al calendario con los parámetros que lo abren).
  - Cuatro tarjetas de números (`Card`, `eyebrow` + número `text-stat`), cada una un `Link`: programadas → `/calendar`, por aprobar y con problemas → `/pendientes`, publicadas → `/pendientes` (columna Publicada).
  - `DayTimeline` (cliente) con los elementos del día local: publicaciones (hora, punto de marca, texto, íconos de red; enlace al editor o detalle como en el calendario) y actividades (ícono `CalendarClock`, título). Altura 720 px con desplazamiento interno no; usa `timelineRange`/`topPercent` y marcas de hora cada hora en `eyebrow`. Línea "ahora": 2 px `bg-pink` con un círculo y la hora, se actualiza cada minuto; solo si ahora cae en el rango. Vacía: `EmptyState` "Hoy no hay nada programado" con botón "Nueva publicación".
- [ ] **Step 4: Rutas.** `app/page.tsx` → `redirect('/hoy')`; `login/actions.ts` `redirect('/hoy')`; `safeNextPath` devuelve `/hoy` por defecto (actualizar su test). `NAV` en el sidebar: primer elemento `{ href: '/hoy', label: 'Hoy', icon: Sun }` (de lucide); barra móvil: "Hoy" primero (si quedan más de 5 pestañas, quita la de Equipo de la barra móvil y déjala accesible desde Marcas o el menú existente; revisa `mobile-tabbar.tsx`). Enlace del logo → `/hoy`.
- [ ] **Step 5:** Revisar en el navegador (escritorio y 375 px). typecheck/test/lint. **Commit** `feat(web): página Hoy como inicio`.

---

### Task 4: Pendientes en tablero

**Files:** Create `apps/web/src/lib/posts/board.ts`, `lib/posts/board.test.ts`; Modify `lib/posts/queries.ts` (`loadBoard`), `app/(app)/pendientes/page.tsx`.

- [ ] **Step 1: Test** `lib/posts/board.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { BOARD_COLUMNS, columnOf } from './board'

describe('tablero de Pendientes', () => {
  it('cinco columnas en orden', () => {
    expect(BOARD_COLUMNS.map((c) => c.id)).toEqual(['draft', 'approval', 'scheduled', 'problems', 'published'])
  })
  it('cada estado cae en su columna', () => {
    expect(columnOf('draft')).toBe('draft')
    expect(columnOf('pending_approval')).toBe('approval')
    expect(columnOf('scheduled')).toBe('scheduled')
    expect(columnOf('publishing')).toBe('scheduled')
    for (const s of ['failed', 'expired', 'paused', 'needs_review'] as const) expect(columnOf(s)).toBe('problems')
    expect(columnOf('published')).toBe('published')
  })
})
```

- [ ] **Step 2:** Implementar `lib/posts/board.ts`:

```ts
import type { Tone } from '@/lib/ui/tone'
import type { TargetStatus } from './status'

export type BoardColumnId = 'draft' | 'approval' | 'scheduled' | 'problems' | 'published'

export const BOARD_COLUMNS: { id: BoardColumnId; label: string; tone: Tone }[] = [
  { id: 'draft', label: 'Borrador', tone: 'neutral' },
  { id: 'approval', label: 'Por aprobar', tone: 'active' },
  { id: 'scheduled', label: 'Programada', tone: 'primary' },
  { id: 'problems', label: 'Con problemas', tone: 'danger' },
  { id: 'published', label: 'Publicada', tone: 'success' },
]

const BY_STATUS: Record<TargetStatus, BoardColumnId> = {
  draft: 'draft',
  pending_approval: 'approval',
  scheduled: 'scheduled',
  publishing: 'scheduled',
  failed: 'problems',
  expired: 'problems',
  paused: 'problems',
  needs_review: 'problems',
  published: 'published',
}

export function columnOf(status: TargetStatus): BoardColumnId {
  return BY_STATUS[status]
}
```

- [ ] **Step 3: `loadBoard()`** en `queries.ts`: como `loadPending` pero con todos los estados, excepto que `published` solo trae `published_at` de los últimos 7 días (dos consultas: no publicados, y publicados recientes), y además la miniatura del primer archivo de cada destino (`post_target_media` posición 0 → `media_assets.thumbnail_path`, firmada con `signedThumbs`). Devuelve `Record<BoardColumnId, PendingItem & { thumbUrl: string | null; publishedAt: string | null }[]>` con el mismo orden que hoy dentro de cada columna (programadas por fecha ascendente, publicadas por `published_at` descendente). Máximo 50 por columna y el total real para el contador.
- [ ] **Step 4: Página.** `PageHeader` "Pendientes" con subtítulo "{n} por atender" (aprobación + problemas). Contenedor `flex gap-3 overflow-x-auto pb-2` con columnas de `w-72 shrink-0`: encabezado con punto del tono, nombre y contador (`Badge`), lista de tarjetas `rounded-row border border-line bg-surface p-2.5` con miniatura 40×40 (o ícono de red si no hay), `BrandDot` + marca, `NetworkIcon` + cuenta, `Tag` del formato, hora en mono, texto en una línea y, en problemas, `lastError ?? HELP[status]`. Columna vacía: texto tenue "Nada aquí". "y N más" al final si se recortó. Mantén los textos de `HELP`.
- [ ] **Step 5:** Revisar en el navegador. typecheck/test/lint. **Commit** `feat(web): Pendientes en tablero`.

---

### Task 5: Tarjetas del calendario

**Files:** Modify `apps/web/src/lib/posts/queries.ts` (`CalendarItem.thumbUrl`), `app/(app)/calendar/calendar-grid.tsx`.

- [ ] **Step 1:** `loadCalendar` agrega `thumbUrl: string | null` (primer archivo del primer destino, miniatura firmada; reutiliza el helper de la Task 4 si ya existe, si no créalo aquí y que la Task 4 lo use).
- [ ] **Step 2:** Tarjeta: `relative overflow-hidden rounded-ctrl border border-line bg-surface-2 hover:border-line-strong` con una rayita superior `absolute inset-x-0 top-0 h-[3px]` del color de la marca (`style={{ background: item.brand.color }}`), contenido con miniatura 24×24 redondeada si hay, hora en mono, texto cortado, y debajo los `NetworkIcon` (14 px) dentro de un `Badge size="xs"` con el `STATUS_TONE` del destino (`title` con cuenta y estado). Se conservan `draggable`, enlaces y `title`.
- [ ] **Step 3:** Revisar en el navegador (vista mes y semana, ambos temas). typecheck/test/lint. **Commit** `feat(web): tarjetas del calendario con color de marca y miniatura`.

---

## Después del plan

Revisión final, despliegue con `scripts/deploy.sh 77.42.14.27` (no hay migración) y captura para el usuario.
