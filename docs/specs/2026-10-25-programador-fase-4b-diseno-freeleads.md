# Diseño Freeleads del panel — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Darle al panel `apps/web` el diseño del DESIGN.md de Freeleads (oscuro + claro, sidebar flotante, componentes propios) sin cambiar su funcionamiento.

**Architecture:** Los tokens viven una sola vez en `globals.css` (claro en `:root`, oscuro en `:root[data-theme="dark"]`) y se exponen a Tailwind 4 con `@theme inline`. El tema se guarda en la cookie `theme` y el layout raíz lo pone en `<html data-theme>` desde el servidor. Componentes propios en `src/components/ui/`; las pantallas solo cambian su JSX y clases, nunca su lógica, consultas ni acciones.

**Tech Stack:** Next.js 15.5 App Router, React 19, Tailwind 4, `next/font/google` (Bricolage Grotesque, JetBrains Mono), `lucide-react`, Vitest (entorno node, solo `src/**/*.test.ts`).

**Spec:** `programador-redes/docs/specs/2026-10-25-programador-diseno-freeleads.md`

---

## Reglas para quien ejecute

- Repo: `/Users/javierlara/Documents/Claude/Projects/programador-redes`. Todos los comandos desde la raíz del repo salvo que se diga otra cosa.
- **NUNCA** correr `supabase db reset` (borra las cuentas reales conectadas). Este plan no toca la base.
- No cambiar lógica: mismas props, mismos `useState`, mismas acciones de servidor, mismos textos salvo los que el plan reescribe. Si una pantalla tiene algo que el plan no muestra, consérvalo.
- `Button` tiene `type="button"` por defecto: en formularios usa `type="submit"` explícito.
- Enlaces a `/api/...` (OAuth) son `<a>` normales con `buttonClass(...)`, nunca `Link` (Link hace prefetch y dispararía el OAuth).
- Pruebas: `pnpm --filter @programador/web test`, `pnpm --filter @programador/web typecheck`, `pnpm --filter @programador/web lint`.
- El servidor de desarrollo suele estar corriendo en http://localhost:3000. Login local: pide el link con `equipo@example.com` y ábrelo desde Mailpit (http://127.0.0.1:54324).
- Commits con mensaje en español terminando en la línea `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Corrección obligatoria (aplica sobre el código de las tareas)

`cn` solo concatena: si un `className` repite una propiedad que el componente ya fija, el resultado depende del orden del CSS. Al implementar, **nunca sobrescribas** una propiedad del componente; usa estas variantes:

- `Button`: agrega tamaño `lg: 'h-9 px-4'`. Donde el plan pone `className="h-9 w-full"` usa `size="lg" className="w-full"`.
- `Badge`: agrega prop `size?: 'md' | 'xs'` (`md` = `px-2 py-[3px]`, `xs` = `px-1.5 py-px`) y quita el padding fijo; en el calendario usa `size="xs"` en vez de `className="px-1.5 py-px"`.
- `BrandDot`: agrega prop `size?: 'sm' | 'md'` (`size-2` / `size-3`) y quita `size-2` fijo; donde el plan pone `className="size-3"` usa `size="md"`.
- `Input` y `Select`: agrega prop `inline?: boolean` (`inline` = `h-8 w-auto`, si no `h-9 w-full`; quita `w-full` de `CONTROL`). En el editor el selector de formato usa `inline` sin `className`.
- Editor, tarjeta de cuenta: en vez de `t.enabled && 'border-line-strong'` usa `t.enabled && 'ring-1 ring-line-strong'`.
- Sidebar: quita `px-3` de `ITEM` y agrega `collapsed ? 'w-10 justify-center' : 'px-3'`; el `Link` lleva `relative` y el contador, si está contraído, `absolute -right-1 -top-1`. El `ThemeToggle` del sidebar usa `cn('h-[35px]', collapsed ? 'w-10 justify-center' : 'w-full px-3')`.
- Task 6: `i.status` ya es `TargetStatus`; no hace falta el cast.
- Task 7: usa directamente la versión de `thumb` con la inicial (ignora la primera).

## Mapa de archivos

| Archivo | Responsabilidad |
|---|---|
| `apps/web/src/app/globals.css` | Tokens, `@theme inline`, base, utilidad `eyebrow` |
| `apps/web/src/app/layout.tsx` | Fuentes, `lang="es"`, `data-theme` desde cookie |
| `apps/web/src/lib/theme.ts` (+test) | Nombres de cookies y lectura segura de tema/sidebar |
| `apps/web/src/lib/ui/cn.ts` (+test) | Unir clases |
| `apps/web/src/lib/ui/tone.ts` | Tonos "suave + texto" → clases |
| `apps/web/src/lib/ui/nav.ts` (+test) | Qué item del menú está activo |
| `apps/web/src/lib/posts/status.ts` (+test) | Agrega `STATUS_TONE`; al final se borra `STATUS_CLASS` |
| `apps/web/src/components/ui/*.tsx` + `index.ts` | Button, Badge/Tag/StatusBadge, Input/Textarea/Select/Field, Card/ListRow, DateChip, Segmented, PageHeader, Notice, EmptyState, BrandDot, Wordmark |
| `apps/web/src/app/theme-actions.ts` | Server actions que guardan tema y sidebar |
| `apps/web/src/app/(app)/sidebar.tsx`, `theme-toggle.tsx`, `mobile-tabbar.tsx`, `layout.tsx` | Estructura de la app |
| Pantallas existentes | Solo JSX y clases |

---

### Task 1: Tokens, fuentes y tema

**Files:**
- Modify: `apps/web/src/app/globals.css` (reemplazo completo)
- Modify: `apps/web/src/app/layout.tsx` (reemplazo completo)
- Create: `apps/web/src/lib/theme.ts`, `apps/web/src/lib/theme.test.ts`
- Create: `apps/web/src/lib/ui/cn.ts`, `apps/web/src/lib/ui/cn.test.ts`
- Modify: `apps/web/package.json` (dependencia `lucide-react`)

- [ ] **Step 1: Pruebas que fallan**

`apps/web/src/lib/theme.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { parseSidebarCollapsed, parseTheme } from './theme'

describe('tema', () => {
  it('oscuro por defecto y claro solo si la cookie lo dice', () => {
    expect(parseTheme(undefined)).toBe('dark')
    expect(parseTheme('dark')).toBe('dark')
    expect(parseTheme('light')).toBe('light')
    expect(parseTheme('rosa')).toBe('dark')
  })
  it('sidebar abierto por defecto', () => {
    expect(parseSidebarCollapsed(undefined)).toBe(false)
    expect(parseSidebarCollapsed('open')).toBe(false)
    expect(parseSidebarCollapsed('collapsed')).toBe(true)
  })
})
```

`apps/web/src/lib/ui/cn.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { cn } from './cn'

describe('cn', () => {
  it('une clases e ignora valores vacíos', () => {
    expect(cn('a', false, null, undefined, '', 'b')).toBe('a b')
  })
})
```

- [ ] **Step 2: Verificar que fallan**

Run: `pnpm --filter @programador/web test -- src/lib/theme.test.ts src/lib/ui/cn.test.ts`
Expected: FAIL (no se encuentran los módulos `./theme` y `./cn`).

- [ ] **Step 3: Implementación**

`apps/web/src/lib/theme.ts`:

```ts
export type Theme = 'dark' | 'light'

export const THEME_COOKIE = 'theme'
export const SIDEBAR_COOKIE = 'sidebar'

/** El panel es oscuro salvo que la persona haya elegido claro. */
export function parseTheme(value: string | undefined): Theme {
  return value === 'light' ? 'light' : 'dark'
}

export function parseSidebarCollapsed(value: string | undefined): boolean {
  return value === 'collapsed'
}
```

`apps/web/src/lib/ui/cn.ts`:

```ts
export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ')
}
```

Instalar iconos:

```bash
pnpm --filter @programador/web add lucide-react
```

`apps/web/src/app/globals.css` (reemplazo completo):

```css
@import "tailwindcss";

/* Valores del DESIGN.md de Freeleads. Claro en :root, oscuro con data-theme="dark". */
:root {
  color-scheme: light;
  --fl-pink: #F04DA1;
  --fl-yellow: #FFCA3D;
  --fl-blue: #0057AD;
  --fl-navy: #0B1F4B;

  --bg: #F6F6FA;
  --surface: #FFFFFF;
  --border: #E8E8F0;
  --border-strong: #D4D4E4;
  --text: #0B1F4B;
  --text-2: #3A4566;
  --text-muted: #7A829C;
  --glass: rgba(246, 246, 250, .72);
  --glass-dense: rgba(255, 255, 255, .88);
  --scrim: rgba(11, 31, 75, .28);

  --primary-soft: #FFE6F2;
  --primary-text: #C2287A;
  /* Más oscuro que el #B8860B del documento para que el texto se lea sobre claro. */
  --active-soft: #FFF8E0;
  --active-text: #8A6408;
  --info-soft: #E3EFFB;
  --info-text: #0057AD;
  --success-soft: #E4F4E0;
  --success-text: #2F7A22;
  --danger-soft: #FFE8E8;
  --danger-text: #C44A2A;

  --nav-active-bg: rgba(255, 202, 61, .16);
  --nav-active-border: rgba(184, 134, 11, .25);
  --nav-active-text: #8A6408;
  --modal-shadow: rgba(11, 31, 75, .12);
}

:root[data-theme="dark"] {
  color-scheme: dark;
  --bg: #1E2230;
  --surface: #262B3B;
  --border: #363C50;
  --border-strong: #464D63;
  --text: #FFFFFF;
  --text-2: #DADAE2;
  --text-muted: #9E9EAC;
  --glass: rgba(30, 34, 48, .62);
  --glass-dense: rgba(30, 34, 48, .90);
  --scrim: rgba(0, 0, 0, .50);

  --primary-soft: rgba(240, 77, 161, .18);
  --primary-text: #FF8CC6;
  --active-soft: rgba(255, 202, 61, .10);
  --active-text: #F5C76A;
  --info-soft: rgba(0, 87, 173, .28);
  --info-text: #8DB8EC;
  --success-soft: rgba(95, 174, 79, .18);
  --success-text: #8FC881;
  --danger-soft: rgba(207, 152, 152, .18);
  --danger-text: #E8B4B4;

  --nav-active-bg: rgba(255, 202, 61, .09);
  --nav-active-border: rgba(255, 202, 61, .14);
  --nav-active-text: #F5C76A;
  --modal-shadow: rgba(0, 0, 0, .50);
}

@theme inline {
  --color-bg: var(--bg);
  --color-surface: var(--surface);
  --color-line: var(--border);
  --color-line-strong: var(--border-strong);
  --color-fg: var(--text);
  --color-fg-2: var(--text-2);
  --color-muted: var(--text-muted);
  --color-glass: var(--glass);
  --color-glass-dense: var(--glass-dense);
  --color-scrim: var(--scrim);
  --color-pink: var(--fl-pink);
  --color-yellow: var(--fl-yellow);
  --color-blue: var(--fl-blue);
  --color-navy: var(--fl-navy);
  --color-primary-soft: var(--primary-soft);
  --color-primary-text: var(--primary-text);
  --color-active-soft: var(--active-soft);
  --color-active-text: var(--active-text);
  --color-info-soft: var(--info-soft);
  --color-info-text: var(--info-text);
  --color-success-soft: var(--success-soft);
  --color-success-text: var(--success-text);
  --color-danger-soft: var(--danger-soft);
  --color-danger-text: var(--danger-text);
  --color-nav-active: var(--nav-active-bg);
  --color-nav-active-line: var(--nav-active-border);
  --color-nav-active-text: var(--nav-active-text);

  --font-sans: var(--font-bricolage), -apple-system, BlinkMacSystemFont, sans-serif;
  --font-mono: var(--font-jetbrains), ui-monospace, monospace;

  --radius-badge: 6px;
  --radius-ctrl: 8px;
  --radius-chip: 12px;
  --radius-row: 14px;
  --radius-float: 16px;
  --radius-side: 18px;

  --shadow-float: 0 8px 32px rgba(0, 0, 0, .10), 0 2px 8px rgba(0, 0, 0, .06);
  --shadow-pop: 0 8px 24px rgba(0, 0, 0, .12);
  --shadow-modal: 0 20px 60px var(--modal-shadow);

  --text-title: 22px;
  --text-title--line-height: 1.2;
  --text-title--font-weight: 700;
  --text-subtitle: 12.5px;
  --text-subtitle--line-height: 1.4;
  --text-stat: 20px;
  --text-stat--line-height: 1.1;
  --text-stat--font-weight: 700;
  --text-section: 15px;
  --text-section--line-height: 1.3;
  --text-section--font-weight: 600;
  --text-group: 13px;
  --text-group--line-height: 1.4;
  --text-group--font-weight: 600;
  --text-body: 13px;
  --text-body--line-height: 1.5;
  --text-control: 12px;
  --text-control--line-height: 1.2;
  --text-control--font-weight: 600;
  --text-meta: 11px;
  --text-meta--line-height: 1.4;
  --text-badge: 10px;
  --text-badge--line-height: 1.2;
  --text-badge--font-weight: 600;
}

@layer base {
  *, ::before, ::after { border-color: var(--border); }
  html, body { background: var(--bg); }
  body {
    color: var(--text);
    font-family: var(--font-sans);
    -webkit-font-smoothing: antialiased;
  }
  :focus-visible { outline: 2px solid var(--fl-pink); outline-offset: 2px; }
}

@utility eyebrow {
  font-size: 11px;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: var(--text-muted);
}
```

`apps/web/src/app/layout.tsx` (reemplazo completo):

```tsx
import type { Metadata } from 'next'
import { Bricolage_Grotesque, JetBrains_Mono } from 'next/font/google'
import { cookies } from 'next/headers'
import { parseTheme, THEME_COOKIE } from '@/lib/theme'
import './globals.css'

const bricolage = Bricolage_Grotesque({ variable: '--font-bricolage', subsets: ['latin'] })
const jetbrains = JetBrains_Mono({ variable: '--font-jetbrains', subsets: ['latin'] })

export const metadata: Metadata = {
  title: 'Programador',
  description: 'Programa las publicaciones de tus marcas',
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // El tema sale de la cookie en el servidor: la página llega pintada sin parpadeo.
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value)
  return (
    <html lang="es" data-theme={theme} className={`${bricolage.variable} ${jetbrains.variable}`}>
      <body>{children}</body>
    </html>
  )
}
```

- [ ] **Step 4: Verificar**

Run: `pnpm --filter @programador/web test && pnpm --filter @programador/web typecheck`
Expected: todas pasan (41 + 3 nuevas = 44), typecheck limpio.

Abre http://localhost:3000/calendar: el fondo debe ser `#1E2230` y la letra Bricolage. Las pantallas todavía se verán a medias; es normal hasta las siguientes tareas.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/globals.css apps/web/src/app/layout.tsx apps/web/src/lib/theme.ts apps/web/src/lib/theme.test.ts apps/web/src/lib/ui/cn.ts apps/web/src/lib/ui/cn.test.ts apps/web/package.json pnpm-lock.yaml
git commit -m "feat(web): tokens Freeleads, fuentes y tema oscuro/claro por cookie"
```

---

### Task 2: Componentes base y tono por estado

**Files:**
- Create: `apps/web/src/lib/ui/tone.ts`
- Modify: `apps/web/src/lib/posts/status.ts` (agregar `STATUS_TONE`; no borrar `STATUS_CLASS` todavía)
- Modify: `apps/web/src/lib/posts/status.test.ts` (agregar prueba)
- Create: `apps/web/src/components/ui/button.tsx`, `badge.tsx`, `field.tsx`, `card.tsx`, `date-chip.tsx`, `segmented.tsx`, `page-header.tsx`, `notice.tsx`, `empty-state.tsx`, `brand-dot.tsx`, `wordmark.tsx`, `index.ts`

- [ ] **Step 1: Prueba que falla**

Agrega dentro del `describe('estados', ...)` de `apps/web/src/lib/posts/status.test.ts` (y agrega `STATUS_TONE` al import de `./status`):

```ts
  it('cada estado tiene un tono del sistema de diseño', () => {
    expect(STATUS_TONE.scheduled).toBe('info')
    expect(STATUS_TONE.pending_approval).toBe('primary')
    expect(STATUS_TONE.publishing).toBe('active')
    expect(STATUS_TONE.published).toBe('success')
    expect(STATUS_TONE.failed).toBe('danger')
    expect(STATUS_TONE.needs_review).toBe('danger')
    expect(STATUS_TONE.expired).toBe('danger')
    expect(STATUS_TONE.draft).toBe('neutral')
    expect(STATUS_TONE.paused).toBe('neutral')
  })
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @programador/web test -- src/lib/posts/status.test.ts`
Expected: FAIL (`STATUS_TONE` no existe).

- [ ] **Step 3: Implementación**

`apps/web/src/lib/ui/tone.ts`:

```ts
/** Acentos del DESIGN.md: siempre fondo suave + texto del mismo matiz, nunca relleno sólido. */
export type Tone = 'primary' | 'active' | 'info' | 'success' | 'danger' | 'neutral'

export const TONE_CLASS: Record<Tone, string> = {
  primary: 'bg-primary-soft text-primary-text',
  active: 'bg-active-soft text-active-text',
  info: 'bg-info-soft text-info-text',
  success: 'bg-success-soft text-success-text',
  danger: 'bg-danger-soft text-danger-text',
  neutral: 'bg-line text-fg-2',
}
```

En `apps/web/src/lib/posts/status.ts`, agrega al inicio `import type { Tone } from '@/lib/ui/tone'` y, después de `STATUS_CLASS`:

```ts
/** Tono del badge de estado (ver DESIGN.md §2.4). */
export const STATUS_TONE: Record<TargetStatus, Tone> = {
  draft: 'neutral',
  pending_approval: 'primary',
  scheduled: 'info',
  publishing: 'active',
  published: 'success',
  failed: 'danger',
  expired: 'danger',
  paused: 'neutral',
  needs_review: 'danger',
}
```

`apps/web/src/components/ui/button.tsx`:

```tsx
import Link from 'next/link'
import type { ButtonHTMLAttributes, ComponentProps } from 'react'
import { cn } from '@/lib/ui/cn'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'md' | 'sm'

const VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-pink text-white hover:brightness-110',
  secondary: 'border border-line-strong text-fg-2 hover:bg-line/40 hover:text-fg',
  ghost: 'text-fg-2 hover:bg-line/50 hover:text-fg',
  danger: 'border border-danger-text/40 text-danger-text hover:bg-danger-soft',
}

const SIZE: Record<ButtonSize, string> = {
  md: 'h-8 px-3',
  sm: 'h-7 px-2.5',
}

/** Clases de botón para usar también en <a> y <label>. */
export function buttonClass(variant: ButtonVariant = 'secondary', size: ButtonSize = 'md', extra?: string) {
  return cn(
    'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-ctrl text-control transition',
    'disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3.5',
    VARIANT[variant],
    SIZE[size],
    extra,
  )
}

type Look = { variant?: ButtonVariant; size?: ButtonSize }

export function Button({ variant, size, className, type = 'button', ...props }: Look & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={buttonClass(variant, size, className)} {...props} />
}

export function ButtonLink({ variant, size, className, ...props }: Look & ComponentProps<typeof Link>) {
  return <Link className={buttonClass(variant, size, className)} {...props} />
}
```

`apps/web/src/components/ui/badge.tsx`:

```tsx
import { STATUS_LABEL, STATUS_TONE, type TargetStatus } from '@/lib/posts/status'
import { cn } from '@/lib/ui/cn'
import { TONE_CLASS, type Tone } from '@/lib/ui/tone'

export function Badge({ tone = 'neutral', title, className, children }: { tone?: Tone; title?: string; className?: string; children: React.ReactNode }) {
  return (
    <span title={title} className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-badge px-2 py-[3px] text-badge', TONE_CLASS[tone], className)}>
      {children}
    </span>
  )
}

/** Etiqueta neutra para tipo de contenido (Post, Reel, Historia…). */
export function Tag({ children }: { children: React.ReactNode }) {
  return <Badge tone="neutral">{children}</Badge>
}

export function StatusBadge({ status, title }: { status: TargetStatus; title?: string }) {
  return <Badge tone={STATUS_TONE[status]} title={title}>{STATUS_LABEL[status]}</Badge>
}
```

`apps/web/src/components/ui/field.tsx`:

```tsx
import type { InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import { cn } from '@/lib/ui/cn'

const CONTROL = 'w-full rounded-ctrl border border-line bg-bg px-3 text-body text-fg placeholder:text-muted hover:border-line-strong focus:border-line-strong disabled:opacity-50'

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(CONTROL, 'h-9', className)} {...props} />
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(CONTROL, 'py-2', className)} {...props} />
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(CONTROL, 'h-9 pr-8', className)} {...props} />
}

/** Etiqueta en eyebrow + control + ayuda o error. */
export function Field({ label, hint, error, className, children }: { label: string; hint?: React.ReactNode; error?: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={cn('block space-y-1.5', className)}>
      <span className="eyebrow block">{label}</span>
      {children}
      {hint && <span className="block text-meta text-muted">{hint}</span>}
      {error && <span className="block text-meta text-danger-text">{error}</span>}
    </label>
  )
}
```

`apps/web/src/components/ui/card.tsx`:

```tsx
import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/ui/cn'

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-row border border-line bg-surface', className)} {...props} />
}

/** Fila de lista: miniatura, texto con metadatos y lado derecho. */
export function ListRow({ thumb, title, meta, aside, className }: {
  thumb?: React.ReactNode
  title: React.ReactNode
  meta?: React.ReactNode
  aside?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex items-center gap-3 rounded-row border border-line bg-surface px-3 py-2', className)}>
      {thumb && <div className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-ctrl bg-line">{thumb}</div>}
      <div className="min-w-0 flex-1">
        <div className="truncate text-body text-fg">{title}</div>
        {meta && <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-meta text-muted">{meta}</div>}
      </div>
      {aside && <div className="flex shrink-0 items-center gap-2">{aside}</div>}
    </div>
  )
}
```

`apps/web/src/components/ui/date-chip.tsx`:

```tsx
import { cn } from '@/lib/ui/cn'

export function DateChip({ weekday, day, today }: { weekday: string; day: number; today?: boolean }) {
  return (
    <div className={cn('flex h-[58px] flex-col items-center justify-center rounded-chip border bg-surface', today ? 'border-pink' : 'border-line')}>
      <span className="eyebrow">{weekday}</span>
      <span className={cn('text-stat', today ? 'text-pink' : 'text-fg')}>{day}</span>
    </div>
  )
}
```

`apps/web/src/components/ui/segmented.tsx`:

```tsx
import Link from 'next/link'
import { cn } from '@/lib/ui/cn'

export function Segmented({ items }: { items: { label: string; href: string; active: boolean }[] }) {
  return (
    <div className="inline-flex rounded-ctrl border border-line bg-surface p-0.5">
      {items.map((item) => (
        <Link
          key={item.label}
          href={item.href}
          aria-current={item.active ? 'page' : undefined}
          className={cn('rounded-[6px] px-2.5 py-1 text-control', item.active ? 'bg-line text-fg' : 'text-fg-2 hover:text-fg')}
        >
          {item.label}
        </Link>
      ))}
    </div>
  )
}
```

`apps/web/src/components/ui/page-header.tsx`:

```tsx
import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'

export function PageHeader({ title, subtitle, back, actions }: {
  title: React.ReactNode
  subtitle?: React.ReactNode
  back?: { href: string; label: string }
  actions?: React.ReactNode
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-3">
      <div className="min-w-0 space-y-0.5">
        {back && (
          <Link href={back.href} className="inline-flex items-center gap-0.5 text-meta text-muted hover:text-fg">
            <ChevronLeft className="size-3.5" aria-hidden />
            {back.label}
          </Link>
        )}
        <h1 className="flex items-center gap-2 text-title text-fg">{title}</h1>
        {subtitle && <p className="text-subtitle text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
```

`apps/web/src/components/ui/notice.tsx`:

```tsx
import { cn } from '@/lib/ui/cn'
import { TONE_CLASS, type Tone } from '@/lib/ui/tone'

/** Aviso en línea (errores, confirmaciones). */
export function Notice({ tone = 'danger', className, children }: { tone?: Tone; className?: string; children: React.ReactNode }) {
  return (
    <p role={tone === 'danger' ? 'alert' : 'status'} className={cn('rounded-ctrl px-3 py-2 text-body', TONE_CLASS[tone], className)}>
      {children}
    </p>
  )
}
```

`apps/web/src/components/ui/empty-state.tsx`:

```tsx
export function EmptyState({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="rounded-row border border-dashed border-line-strong px-6 py-10 text-center">
      <p className="text-section text-fg">{title}</p>
      {body && <p className="mt-1 text-body text-muted">{body}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  )
}
```

`apps/web/src/components/ui/brand-dot.tsx`:

```tsx
import { cn } from '@/lib/ui/cn'

export function BrandDot({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden className={cn('inline-block size-2 shrink-0 rounded-full', className)} style={{ backgroundColor: color }} />
}
```

`apps/web/src/components/ui/wordmark.tsx`:

```tsx
import { Send } from 'lucide-react'

export function Wordmark({ compact }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <span className="grid size-7 shrink-0 place-items-center rounded-ctrl bg-pink text-white">
        <Send className="size-4" aria-hidden />
      </span>
      {!compact && <span className="text-section font-bold text-fg">Programador</span>}
    </span>
  )
}
```

`apps/web/src/components/ui/index.ts`:

```ts
export { Badge, StatusBadge, Tag } from './badge'
export { BrandDot } from './brand-dot'
export { Button, ButtonLink, buttonClass } from './button'
export { Card, ListRow } from './card'
export { DateChip } from './date-chip'
export { EmptyState } from './empty-state'
export { Field, Input, Select, Textarea } from './field'
export { Notice } from './notice'
export { PageHeader } from './page-header'
export { Segmented } from './segmented'
export { Wordmark } from './wordmark'
```

- [ ] **Step 4: Verificar**

Run: `pnpm --filter @programador/web test && pnpm --filter @programador/web typecheck`
Expected: 45 pruebas pasan, typecheck limpio.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/ui/tone.ts apps/web/src/lib/posts/status.ts apps/web/src/lib/posts/status.test.ts apps/web/src/components/ui
git commit -m "feat(web): componentes base del diseño Freeleads y tono por estado"
```

---

### Task 3: Sidebar flotante, tema y barra móvil

**Files:**
- Create: `apps/web/src/lib/ui/nav.ts`, `apps/web/src/lib/ui/nav.test.ts`
- Create: `apps/web/src/app/theme-actions.ts`
- Create: `apps/web/src/app/(app)/theme-toggle.tsx`, `apps/web/src/app/(app)/sidebar.tsx`, `apps/web/src/app/(app)/mobile-tabbar.tsx`
- Modify: `apps/web/src/app/(app)/layout.tsx` (reemplazo completo)
- Modify: `apps/web/src/app/(app)/calendar/page.tsx` (quitar los botones de filtro de marca; se mudan al sidebar)

- [ ] **Step 1: Prueba que falla**

`apps/web/src/lib/ui/nav.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { brandHref, isNavActive } from './nav'

describe('menú', () => {
  it('marca activa la sección y sus subpáginas', () => {
    expect(isNavActive('/calendar', '/calendar')).toBe(true)
    expect(isNavActive('/brands/abc/media', '/brands')).toBe(true)
    expect(isNavActive('/brandsx', '/brands')).toBe(false)
    expect(isNavActive('/pendientes', '/calendar')).toBe(false)
  })
  it('el selector de marca conserva vista y día del calendario', () => {
    const current = new URLSearchParams('vista=semana&dia=2026-10-27&marca=a')
    expect(brandHref(current, 'b')).toBe('/calendar?vista=semana&dia=2026-10-27&marca=b')
    expect(brandHref(current, null)).toBe('/calendar?vista=semana&dia=2026-10-27')
    expect(brandHref(new URLSearchParams(), 'b')).toBe('/calendar?marca=b')
  })
})
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @programador/web test -- src/lib/ui/nav.test.ts`
Expected: FAIL (no existe `./nav`).

- [ ] **Step 3: Implementación**

`apps/web/src/lib/ui/nav.ts`:

```ts
export function isNavActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`)
}

/** Enlace al calendario filtrado por marca (null = todas), conservando vista y día. */
export function brandHref(current: URLSearchParams, brandId: string | null): string {
  const params = new URLSearchParams()
  for (const key of ['vista', 'dia']) {
    const value = current.get(key)
    if (value) params.set(key, value)
  }
  if (brandId) params.set('marca', brandId)
  const query = params.toString()
  return query ? `/calendar?${query}` : '/calendar'
}
```

`apps/web/src/app/theme-actions.ts`:

```ts
'use server'

import { cookies } from 'next/headers'
import { parseTheme, SIDEBAR_COOKIE, THEME_COOKIE } from '@/lib/theme'

const ONE_YEAR = 60 * 60 * 24 * 365

export async function setTheme(theme: string) {
  ;(await cookies()).set(THEME_COOKIE, parseTheme(theme), { path: '/', maxAge: ONE_YEAR, sameSite: 'lax' })
}

export async function setSidebarCollapsed(collapsed: boolean) {
  ;(await cookies()).set(SIDEBAR_COOKIE, collapsed ? 'collapsed' : 'open', { path: '/', maxAge: ONE_YEAR, sameSite: 'lax' })
}
```

`apps/web/src/app/(app)/theme-toggle.tsx`:

```tsx
'use client'

import { useState, useTransition } from 'react'
import { Moon, Sun } from 'lucide-react'
import type { Theme } from '@/lib/theme'
import { cn } from '@/lib/ui/cn'
import { setTheme } from '../theme-actions'

/** Cambia el tema al instante en la página y lo guarda en la cookie. */
export function ThemeToggle({ initial, compact, className }: { initial: Theme; compact?: boolean; className?: string }) {
  const [theme, setLocal] = useState<Theme>(initial)
  const [, start] = useTransition()
  const next: Theme = theme === 'dark' ? 'light' : 'dark'
  const label = next === 'light' ? 'Tema claro' : 'Tema oscuro'

  function toggle() {
    setLocal(next)
    document.documentElement.dataset.theme = next
    start(() => setTheme(next))
  }

  return (
    <button type="button" onClick={toggle} title={label} aria-label={label} className={cn('flex items-center gap-2 rounded-ctrl text-body text-fg-2 hover:bg-line/40 hover:text-fg', className)}>
      {next === 'light' ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
      {!compact && label}
    </button>
  )
}
```

`apps/web/src/app/(app)/sidebar.tsx`:

```tsx
'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { Building2, CalendarDays, ChevronsLeft, ChevronsRight, Inbox, LogOut } from 'lucide-react'
import { BrandDot, Wordmark } from '@/components/ui'
import type { Theme } from '@/lib/theme'
import { cn } from '@/lib/ui/cn'
import { brandHref, isNavActive } from '@/lib/ui/nav'
import { setSidebarCollapsed } from '../theme-actions'
import { signOut } from './actions'
import { ThemeToggle } from './theme-toggle'

export interface NavBrand {
  id: string
  name: string
  color: string
}

export const NAV = [
  { href: '/calendar', label: 'Calendario', icon: CalendarDays },
  { href: '/pendientes', label: 'Pendientes', icon: Inbox },
  { href: '/brands', label: 'Marcas', icon: Building2 },
] as const

const ITEM = 'flex h-[35px] items-center gap-2.5 rounded-ctrl border border-transparent px-3 text-body font-medium'
const ACTIVE = 'border-nav-active-line bg-nav-active text-nav-active-text'
const IDLE = 'text-fg-2 hover:bg-line/40 hover:text-fg'

export function Sidebar({ email, pending, brands, theme, initialCollapsed }: {
  email: string
  pending: number
  brands: NavBrand[]
  theme: Theme
  initialCollapsed: boolean
}) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [collapsed, setCollapsed] = useState(initialCollapsed)
  const [, start] = useTransition()
  const currentBrand = pathname === '/calendar' ? searchParams.get('marca') : undefined

  function toggleCollapsed() {
    setCollapsed(!collapsed)
    start(() => setSidebarCollapsed(!collapsed))
  }

  return (
    <aside
      className={cn(
        'sticky top-3 hidden h-[calc(100vh-24px)] shrink-0 flex-col gap-1 rounded-side border border-line bg-surface p-3 shadow-float md:flex',
        collapsed ? 'w-16 items-center' : 'w-64',
      )}
    >
      <div className={cn('mb-3 flex items-center px-1 pt-1', collapsed ? 'justify-center' : 'justify-between')}>
        <Link href="/calendar"><Wordmark compact={collapsed} /></Link>
      </div>

      {!collapsed && <p className="eyebrow px-3 pb-1">Publicar</p>}
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = isNavActive(pathname, href)
        return (
          <Link key={href} href={href} title={label} aria-current={active ? 'page' : undefined} className={cn(ITEM, active ? ACTIVE : IDLE, collapsed && 'w-10 justify-center px-0')}>
            <Icon className="size-4 shrink-0" aria-hidden />
            {!collapsed && <span className="flex-1">{label}</span>}
            {href === '/pendientes' && pending > 0 && (
              <span className={cn('rounded-badge bg-primary-soft px-1.5 text-badge leading-4 text-primary-text', collapsed && 'absolute ml-6 -mt-5')}>{pending}</span>
            )}
          </Link>
        )
      })}

      {!collapsed && <p className="eyebrow px-3 pb-1 pt-5">Marca</p>}
      <div className={cn('min-h-0 flex-1 space-y-0.5 overflow-y-auto', collapsed && 'mt-4')}>
        {!collapsed && (
          <Link href={brandHref(searchParams, null)} className={cn(ITEM, pathname === '/calendar' && !currentBrand ? ACTIVE : IDLE)}>
            <span className="size-2 rounded-full border border-muted" aria-hidden />
            Todas
          </Link>
        )}
        {brands.map((b) => (
          <Link
            key={b.id}
            href={brandHref(searchParams, b.id)}
            title={b.name}
            className={cn(ITEM, currentBrand === b.id ? ACTIVE : IDLE, collapsed && 'w-10 justify-center px-0')}
          >
            <BrandDot color={b.color} />
            {!collapsed && <span className="truncate">{b.name}</span>}
          </Link>
        ))}
      </div>

      <div className={cn('space-y-1 border-t border-line pt-2', collapsed && 'flex flex-col items-center')}>
        <ThemeToggle initial={theme} compact={collapsed} className={cn('h-[35px] w-full px-3', collapsed && 'w-10 justify-center px-0')} />
        <form action={signOut} className={cn('flex items-center gap-2', collapsed ? 'justify-center' : 'px-3')}>
          {!collapsed && <span className="min-w-0 flex-1 truncate text-meta text-muted" title={email}>{email}</span>}
          <button type="submit" title="Salir" aria-label="Salir" className="grid size-7 place-items-center rounded-ctrl text-fg-2 hover:bg-line/40 hover:text-fg">
            <LogOut className="size-4" aria-hidden />
          </button>
        </form>
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'}
          title={collapsed ? 'Expandir menú' : 'Contraer menú'}
          className={cn('grid size-7 place-items-center rounded-ctrl text-muted hover:bg-line/40 hover:text-fg', !collapsed && 'ml-auto')}
        >
          {collapsed ? <ChevronsRight className="size-4" aria-hidden /> : <ChevronsLeft className="size-4" aria-hidden />}
        </button>
      </div>
    </aside>
  )
}
```

`apps/web/src/app/(app)/mobile-tabbar.tsx`:

```tsx
'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { Theme } from '@/lib/theme'
import { cn } from '@/lib/ui/cn'
import { isNavActive } from '@/lib/ui/nav'
import { NAV } from './sidebar'
import { ThemeToggle } from './theme-toggle'

/** Barra inferior en celular (el sidebar se oculta bajo 768px). */
export function MobileTabBar({ pending, theme }: { pending: number; theme: Theme }) {
  const pathname = usePathname()
  return (
    <nav className="fixed inset-x-2 bottom-2 z-20 flex h-[60px] items-center justify-around rounded-float border border-line bg-glass shadow-pop backdrop-blur-md md:hidden">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = isNavActive(pathname, href)
        return (
          <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={cn('relative flex flex-col items-center gap-0.5 px-3 text-meta', active ? 'text-nav-active-text' : 'text-fg-2')}>
            <Icon className="size-5" aria-hidden />
            {label}
            {href === '/pendientes' && pending > 0 && (
              <span className="absolute -top-1 right-2 rounded-badge bg-primary-soft px-1 text-badge text-primary-text">{pending}</span>
            )}
          </Link>
        )
      })}
      <ThemeToggle initial={theme} compact className="size-10 justify-center" />
    </nav>
  )
}
```

`apps/web/src/app/(app)/layout.tsx` (reemplazo completo):

```tsx
import { Suspense } from 'react'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { countPending, loadBrands } from '@/lib/posts/queries'
import { createClient } from '@/lib/supabase/server'
import { parseSidebarCollapsed, parseTheme, SIDEBAR_COOKIE, THEME_COOKIE } from '@/lib/theme'
import { MobileTabBar } from './mobile-tabbar'
import { Sidebar } from './sidebar'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: isMember } = await supabase.rpc('is_team_member')
  if (!isMember) redirect('/auth/signout')
  const [pending, brands] = await Promise.all([countPending(), loadBrands()])
  const jar = await cookies()
  const theme = parseTheme(jar.get(THEME_COOKIE)?.value)
  const collapsed = parseSidebarCollapsed(jar.get(SIDEBAR_COOKIE)?.value)

  return (
    <div className="flex min-h-screen gap-3 p-3">
      {/* useSearchParams en el sidebar necesita Suspense. */}
      <Suspense fallback={<div className={collapsed ? 'hidden w-16 shrink-0 md:block' : 'hidden w-64 shrink-0 md:block'} />}>
        <Sidebar
          email={user.email ?? ''}
          pending={pending}
          brands={brands.map((b) => ({ id: b.id, name: b.name, color: b.color }))}
          theme={theme}
          initialCollapsed={collapsed}
        />
      </Suspense>
      <main className="min-w-0 flex-1 px-1 pb-24 pt-2 md:px-4 md:pb-8">{children}</main>
      <MobileTabBar pending={pending} theme={theme} />
    </div>
  )
}
```

En `apps/web/src/app/(app)/calendar/page.tsx`, borra por completo el bloque `<div className="ml-auto flex flex-wrap gap-1">…</div>` (los botones "Todas" y uno por marca). El resto de esa página se rehace en la Task 5.

- [ ] **Step 4: Verificar**

Run: `pnpm --filter @programador/web test && pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: 47 pruebas pasan; typecheck y lint sin errores.

En el navegador (http://localhost:3000/calendar):
1. Se ve el sidebar flotante con Calendario activo en amarillo.
2. Clic en "Freeleads" en el sidebar → URL con `?marca=<id>` y el calendario filtrado; el item queda activo.
3. Clic en "Tema claro" → cambia al instante; recarga → sigue claro. Regresa a oscuro.
4. Contraer el menú → solo iconos; recarga → sigue contraído. Vuelve a expandir.
5. Con ancho 375px el sidebar desaparece y aparece la barra inferior.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/ui/nav.ts apps/web/src/lib/ui/nav.test.ts apps/web/src/app/theme-actions.ts "apps/web/src/app/(app)"
git commit -m "feat(web): sidebar flotante con selector de marca, cambio de tema y barra móvil"
```

---

### Task 4: Login

**Files:**
- Modify: `apps/web/src/app/login/page.tsx` (reemplazo completo)
- Modify: `apps/web/src/app/login/login-form.tsx` (reemplazo completo)

- [ ] **Step 1: Implementación**

`apps/web/src/app/login/page.tsx`:

```tsx
import { Notice, Wordmark } from '@/components/ui'
import { LoginForm } from './login-form'

const ERRORS: Record<string, string> = {
  'no-autorizado': 'Tu correo no está en la lista del equipo.',
  link: 'El link no es válido o ya venció. Pide uno nuevo.',
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-6 rounded-float border border-line bg-surface p-6 shadow-pop">
        <Wordmark />
        <div className="space-y-1">
          <h1 className="text-title text-fg">Entra al panel</h1>
          <p className="text-subtitle text-muted">Te mandamos un link de acceso a tu correo.</p>
        </div>
        {error && ERRORS[error] && <Notice>{ERRORS[error]}</Notice>}
        <LoginForm />
      </div>
    </main>
  )
}
```

`apps/web/src/app/login/login-form.tsx`:

```tsx
'use client'

import { useActionState } from 'react'
import { Button, Field, Input, Notice } from '@/components/ui'
import { requestMagicLink, type LoginState } from './actions'

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(requestMagicLink, { status: 'idle' })
  return (
    <form action={action} className="space-y-4">
      <Field label="Correo">
        <Input name="email" type="email" required placeholder="tu@correo.com" autoComplete="email" />
      </Field>
      <Button type="submit" variant="primary" disabled={pending} className="h-9 w-full">
        {pending ? 'Enviando…' : 'Enviarme link de acceso'}
      </Button>
      {state.message && <Notice tone={state.status === 'error' ? 'danger' : 'success'}>{state.message}</Notice>}
    </form>
  )
}
```

- [ ] **Step 2: Verificar**

Run: `pnpm --filter @programador/web typecheck`
Expected: limpio. Abre http://localhost:3000/login en una ventana privada (o tras salir): tarjeta centrada; pide un link con `equipo@example.com` y ve el aviso verde.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/app/login
git commit -m "feat(web): login con el diseño Freeleads"
```

---

### Task 5: Calendario

**Files:**
- Modify: `apps/web/src/app/(app)/calendar/page.tsx` (reemplazo completo)
- Modify: `apps/web/src/app/(app)/calendar/calendar-grid.tsx` (reemplazo completo)

- [ ] **Step 1: Implementación**

`apps/web/src/app/(app)/calendar/page.tsx`:

```tsx
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { BrandDot, ButtonLink, PageHeader, Segmented } from '@/components/ui'
import { loadBrands, loadCalendar } from '@/lib/posts/queries'
import { dayKeyInTz, monthGrid, shiftDay, weekDays } from '@/lib/time'
import { CalendarGrid } from './calendar-grid'

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ vista?: string; dia?: string; marca?: string }> }) {
  const { vista, dia, marca } = await searchParams
  const view = vista === 'semana' ? 'semana' : 'mes'
  const brands = await loadBrands()
  const brand = brands.find((b) => b.id === marca)
  const brandId = brand?.id
  // "Hoy" en la zona de la marca filtrada; sin filtro, la del equipo.
  const tz = brand?.timezone ?? 'America/Mexico_City'
  const today = dayKeyInTz(new Date().toISOString(), tz)
  const anchor = dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) ? dia : today
  const [year, month] = anchor.split('-').map(Number)
  const days = view === 'mes' ? monthGrid(year, month) : weekDays(anchor)
  // Un día de margen a cada lado: las zonas horarias pueden mover una publicación de día.
  const fromIso = `${shiftDay(days[0], -1)}T00:00:00Z`
  const toIso = `${shiftDay(days[days.length - 1], 2)}T00:00:00Z`

  const items = await loadCalendar(fromIso, toIso, brandId)

  const step = (delta: number) => (view === 'mes' ? `${new Date(Date.UTC(year, month - 1 + delta, 1)).toISOString().slice(0, 10)}` : shiftDay(anchor, 7 * delta))
  const href = (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams(Object.entries({ vista: view, dia: anchor, marca: brandId, ...params }).filter(([, v]) => v) as [string, string][])
    return `/calendar?${q.toString()}`
  }
  const title = view === 'mes' ? `${MONTHS[month - 1]} ${year}` : `Semana del ${Number(days[0].slice(8))} de ${MONTHS[Number(days[0].slice(5, 7)) - 1]}`
  const count = items.length

  return (
    <div className="space-y-4">
      <PageHeader
        title={<span className="first-letter:uppercase">{title}</span>}
        subtitle={
          <span className="inline-flex items-center gap-1.5">
            {brand ? <><BrandDot color={brand.color} />{brand.name}</> : 'Todas las marcas'}
            {` · ${count} ${count === 1 ? 'publicación' : 'publicaciones'}`}
          </span>
        }
        actions={
          <>
            <div className="flex items-center gap-1">
              <ButtonLink href={href({ dia: step(-1) })} size="sm" aria-label="Anterior"><ChevronLeft aria-hidden /></ButtonLink>
              <ButtonLink href={href({ dia: today })} size="sm">Hoy</ButtonLink>
              <ButtonLink href={href({ dia: step(1) })} size="sm" aria-label="Siguiente"><ChevronRight aria-hidden /></ButtonLink>
            </div>
            <Segmented
              items={[
                { label: 'Mes', href: href({ vista: 'mes' }), active: view === 'mes' },
                { label: 'Semana', href: href({ vista: 'semana' }), active: view === 'semana' },
              ]}
            />
            {brandId && (
              <ButtonLink href={`/brands/${brandId}/posts/new`} variant="primary"><Plus aria-hidden />Nueva</ButtonLink>
            )}
          </>
        }
      />
      <CalendarGrid days={days} items={items} currentMonth={view === 'mes' ? anchor.slice(0, 7) : null} today={today} newPostBrandId={brandId ?? null} />
    </div>
  )
}
```

`apps/web/src/app/(app)/calendar/calendar-grid.tsx` (la lógica de arrastre es la misma; solo cambia el marcado):

```tsx
'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Plus } from 'lucide-react'
import { Badge, BrandDot, DateChip, Notice } from '@/components/ui'
import { NETWORK_LABEL } from '@/lib/posts/formats'
import { STATUS_LABEL, STATUS_TONE } from '@/lib/posts/status'
import type { CalendarItem } from '@/lib/posts/queries'
import { dayKeyInTz, timeInTz } from '@/lib/time'
import { cn } from '@/lib/ui/cn'
import { reschedulePost } from '../posts/actions'

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const MOVABLE = ['draft', 'scheduled', 'pending_approval', 'failed', 'expired', 'paused']

export function CalendarGrid({ days, items, currentMonth, today, newPostBrandId }: {
  days: string[]
  items: CalendarItem[]
  currentMonth: string | null // 'YYYY-MM' en vista mensual; null en semanal
  today: string
  newPostBrandId: string | null
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const weekView = currentMonth === null

  const byDay = new Map<string, CalendarItem[]>()
  for (const item of items) {
    const key = dayKeyInTz(item.scheduledAt, item.brand.timezone)
    byDay.set(key, [...(byDay.get(key) ?? []), item])
  }
  for (const list of byDay.values()) list.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))

  function drop(dayKey: string) {
    if (!dragging) return
    const item = items.find((i) => i.postId === dragging)
    setDragging(null)
    if (!item || dayKeyInTz(item.scheduledAt, item.brand.timezone) === dayKey) return
    const postId = item.postId
    startTransition(async () => {
      setError(null)
      const result = await reschedulePost(postId, dayKey)
      if (!result.ok) setError(result.error)
      router.refresh()
    })
  }

  return (
    <div className="space-y-3">
      {error && <Notice>{error}</Notice>}
      <div className="overflow-x-auto pb-1">
        <div className="min-w-[720px] space-y-2">
          {weekView ? (
            <div className="grid grid-cols-7 gap-2">
              {days.map((day, i) => <DateChip key={day} weekday={WEEKDAYS[i]} day={Number(day.slice(8))} today={day === today} />)}
            </div>
          ) : (
            <div className="grid grid-cols-7 gap-2">
              {WEEKDAYS.map((d) => <div key={d} className="eyebrow text-center">{d}</div>)}
            </div>
          )}
          <div className={cn('grid grid-cols-7 gap-px overflow-hidden rounded-row border border-line bg-line transition-opacity', pending && 'opacity-60')}>
            {days.map((day) => {
              const outside = currentMonth !== null && !day.startsWith(currentMonth)
              const past = day < today
              return (
                <div
                  key={day}
                  onDragOver={(e) => dragging && !past && e.preventDefault()}
                  onDrop={(e) => {
                    // Sin preventDefault, Firefox abre el enlace que se soltó.
                    e.preventDefault()
                    if (!past) drop(day)
                  }}
                  className={cn('group space-y-1 p-1.5', weekView ? 'min-h-80' : 'min-h-28', outside ? 'bg-bg' : 'bg-surface')}
                >
                  <div className="flex h-6 items-center justify-between">
                    {!weekView && (
                      <span className={cn('grid h-5 min-w-5 place-items-center rounded-full px-1 text-meta', day === today ? 'bg-pink font-semibold text-white' : outside ? 'text-muted' : 'text-fg-2')}>
                        {Number(day.slice(8))}
                      </span>
                    )}
                    {newPostBrandId && !past && (
                      <Link
                        href={`/brands/${newPostBrandId}/posts/new?dia=${day}`}
                        className="ml-auto grid size-5 place-items-center rounded-badge text-muted opacity-0 hover:bg-line hover:text-fg group-hover:opacity-100 focus-visible:opacity-100"
                        title="Nueva publicación"
                        aria-label="Nueva publicación"
                      >
                        <Plus className="size-3.5" aria-hidden />
                      </Link>
                    )}
                  </div>
                  {(byDay.get(day) ?? []).map((item) => {
                    const movable = item.targets.every((t) => MOVABLE.includes(t.status))
                    return (
                      <Link
                        key={item.postId}
                        href={`/posts/${item.postId}`}
                        draggable={movable}
                        onDragStart={() => setDragging(item.postId)}
                        onDragEnd={() => setDragging(null)}
                        className={cn('block rounded-ctrl border border-line bg-bg px-1.5 py-1 hover:border-line-strong', movable && 'cursor-grab active:cursor-grabbing')}
                        title={item.caption}
                      >
                        <div className="flex items-center gap-1.5">
                          <BrandDot color={item.brand.color} />
                          <span className="font-mono text-meta text-fg">{timeInTz(item.scheduledAt, item.brand.timezone)}</span>
                          <span className="truncate text-meta text-fg-2">{item.caption || item.brand.name}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-0.5">
                          {item.targets.map((t, i) => (
                            <Badge key={i} tone={STATUS_TONE[t.status]} title={`${t.accountName}: ${STATUS_LABEL[t.status]}`} className="px-1.5 py-px">
                              {NETWORK_LABEL[t.network].slice(0, 2)}
                            </Badge>
                          ))}
                        </div>
                      </Link>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      </div>
      <p className="text-meta text-muted">Arrastra una publicación a otro día para moverla (conserva la hora). Cada publicación se muestra en la zona horaria de su marca.</p>
    </div>
  )
}
```

- [ ] **Step 2: Verificar**

Run: `pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: limpio.

En el navegador, crea una publicación de prueba en una marca **sin cuentas reales** (o usa una existente en borrador) y comprueba: vista mes (hoy en rosa), vista semana (chips de fecha, hoy con borde rosa), flechas y "Hoy", y arrastrar a otro día futuro conserva la hora. Borra después lo que hayas creado para la prueba.

- [ ] **Step 3: Commit**

```bash
git add "apps/web/src/app/(app)/calendar"
git commit -m "feat(web): calendario con el diseño Freeleads"
```

---

### Task 6: Pendientes

**Files:**
- Modify: `apps/web/src/app/(app)/pendientes/page.tsx` (reemplazo completo)

- [ ] **Step 1: Implementación**

```tsx
import Link from 'next/link'
import { BrandDot, EmptyState, PageHeader, StatusBadge, Tag } from '@/components/ui'
import { FORMAT_LABEL, NETWORK_LABEL } from '@/lib/posts/formats'
import { loadPending } from '@/lib/posts/queries'
import { utcToBrandLocal } from '@/lib/time'

const HELP: Record<string, string> = {
  needs_review: 'Meta no confirmó si salió: revisa la cuenta y márcalo.',
  failed: 'No se publicó. Revisa el error y reinténtalo o edítalo.',
  expired: 'No salió a tiempo. Reprográmala o reinténtala.',
  paused: 'La cuenta necesita reconectarse; al reconectar se reanuda sola.',
  pending_approval: 'La creó Claude: revísala y apruébala.',
}

export default async function PendingPage() {
  const items = await loadPending()
  return (
    <div className="space-y-4">
      <PageHeader title="Pendientes" subtitle={items.length ? `${items.length} por atender` : 'Lo que necesita a una persona'} />
      {items.length === 0 ? (
        <EmptyState title="Todo en orden" body="No hay publicaciones que necesiten tu atención." />
      ) : (
        <ul className="space-y-2">
          {items.map((i) => (
            <li key={i.targetId}>
              <Link href={`/posts/${i.postId}`} className="block space-y-1.5 rounded-row border border-line bg-surface px-3 py-2.5 hover:border-line-strong">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={i.status} />
                  <BrandDot color={i.brand.color} />
                  <span className="text-group text-fg">{i.brand.name}</span>
                  <span className="text-meta text-muted">{NETWORK_LABEL[i.network]} · {i.accountName}</span>
                  <Tag>{FORMAT_LABEL[i.format]}</Tag>
                  {i.scheduledAt && <span className="ml-auto font-mono text-meta text-muted">{utcToBrandLocal(i.scheduledAt, i.brand.timezone).replace('T', ' ')}</span>}
                </div>
                {i.caption && <p className="truncate text-body text-fg-2">{i.caption}</p>}
                <p className={i.lastError ? 'text-meta text-danger-text' : 'text-meta text-muted'}>{i.lastError ?? HELP[i.status]}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
```

Nota: si `typecheck` dice que `i.status` no es `TargetStatus`, castea en el lugar: `<StatusBadge status={i.status as TargetStatus} />` e importa `type TargetStatus` de `@/lib/posts/status` (la página anterior lo usaba como índice de `STATUS_LABEL`, así que el tipo debería coincidir).

- [ ] **Step 2: Verificar**

Run: `pnpm --filter @programador/web typecheck`
Expected: limpio. Abre http://localhost:3000/pendientes: si está vacío se ve "Todo en orden".

- [ ] **Step 3: Commit**

```bash
git add "apps/web/src/app/(app)/pendientes"
git commit -m "feat(web): pendientes con el diseño Freeleads"
```

---

### Task 7: Marcas (lista, nueva, detalle, formulario y logo)

**Files:**
- Modify (reemplazo completo): `apps/web/src/app/(app)/brands/page.tsx`, `brands/new/page.tsx`, `brands/brand-form.tsx`, `brands/logo-uploader.tsx`, `brands/[id]/page.tsx`

- [ ] **Step 1: Implementación**

`apps/web/src/app/(app)/brands/page.tsx`:

```tsx
import Link from 'next/link'
import { Plus } from 'lucide-react'
import { Badge, BrandDot, ButtonLink, EmptyState, PageHeader } from '@/components/ui'
import { mediaStorage } from '@/lib/storage'
import { createClient } from '@/lib/supabase/server'

export default async function BrandsPage() {
  const supabase = await createClient()
  const { data: brands } = await supabase
    .from('brands')
    .select('id, name, color, timezone, logo_path, social_accounts(count)')
    .order('name')
  const storage = mediaStorage()
  const logos = new Map<string, string>()
  for (const b of brands ?? []) {
    if (b.logo_path) logos.set(b.id, await storage.presignGet(b.logo_path))
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Marcas"
        subtitle={`${brands?.length ?? 0} marcas`}
        actions={<ButtonLink href="/brands/new" variant="primary"><Plus aria-hidden />Nueva marca</ButtonLink>}
      />
      {!brands?.length ? (
        <EmptyState title="Crea tu primera marca" body="Cada marca agrupa sus cuentas, archivos y publicaciones." action={<ButtonLink href="/brands/new" variant="primary">Nueva marca</ButtonLink>} />
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {brands.map((b) => {
            const count = b.social_accounts[0]?.count ?? 0
            return (
              <li key={b.id}>
                <Link href={`/brands/${b.id}`} className="flex items-center gap-3 rounded-row border border-line bg-surface px-3 py-3 hover:border-line-strong">
                  {logos.get(b.id) ? (
                    <img src={logos.get(b.id)} alt="" className="size-10 rounded-chip object-cover" />
                  ) : (
                    <span className="grid size-10 place-items-center rounded-chip bg-line"><BrandDot color={b.color} className="size-3" /></span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-group text-fg">{b.name}</span>
                    <span className="block text-meta text-muted">{b.timezone}</span>
                  </span>
                  <Badge tone={count ? 'info' : 'neutral'}>{count} {count === 1 ? 'cuenta' : 'cuentas'}</Badge>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
```

`apps/web/src/app/(app)/brands/new/page.tsx`:

```tsx
import { Card, PageHeader } from '@/components/ui'
import { BrandForm } from '../brand-form'
import { createBrand } from '../actions'

export default function NewBrandPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Nueva marca" back={{ href: '/brands', label: 'Marcas' }} />
      <Card className="max-w-md p-4">
        <BrandForm action={createBrand} submitLabel="Crear marca" />
      </Card>
    </div>
  )
}
```

`apps/web/src/app/(app)/brands/brand-form.tsx`:

```tsx
'use client'

import { useActionState } from 'react'
import { Badge, Button, Field, Input, Notice, Select } from '@/components/ui'
import { TIMEZONES, type BrandInput } from '@/lib/brands/schema'
import type { BrandFormState } from './actions'

type Props = {
  action: (prev: BrandFormState, formData: FormData) => Promise<BrandFormState>
  defaults?: BrandInput
  submitLabel: string
}

export function BrandForm({ action, defaults, submitLabel }: Props) {
  const [state, formAction, pending] = useActionState(action, {})
  return (
    <form action={formAction} className="space-y-4">
      <Field label="Nombre">
        <Input name="name" required maxLength={60} defaultValue={defaults?.name} />
      </Field>
      <Field label="Color">
        <input name="color" type="color" defaultValue={defaults?.color ?? '#6366F1'} className="h-9 w-16 cursor-pointer rounded-ctrl border border-line bg-bg p-1" />
      </Field>
      <Field label="Zona horaria">
        <Select name="timezone" defaultValue={defaults?.timezone ?? 'America/Mexico_City'}>
          {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
        </Select>
      </Field>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={pending}>{pending ? 'Guardando…' : submitLabel}</Button>
        {state.saved && <Badge tone="success">Guardado</Badge>}
      </div>
      {state.error && <Notice>{state.error}</Notice>}
    </form>
  )
}
```

`apps/web/src/app/(app)/brands/logo-uploader.tsx` (misma lógica, nuevo marcado):

```tsx
'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ImageUp } from 'lucide-react'
import { buttonClass } from '@/components/ui'
import { putPart } from '@/lib/media/multipart'
import { completeLogoUpload, startLogoUpload } from './actions'

export function LogoUploader({ brandId, logoUrl }: { brandId: string; logoUrl: string | null }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function upload(file: File) {
    start(async () => {
      setError(null)
      const started = await startLogoUpload(brandId, file.type, file.size)
      if ('error' in started) return setError(started.error)
      try {
        const etag = await putPart(started.url, file)
        const done = await completeLogoUpload(brandId, started.key, started.uploadId, etag)
        if ('error' in done) setError(done.error)
        router.refresh()
      } catch {
        setError('Falló la subida del logo.')
      }
    })
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      {logoUrl ? <img src={logoUrl} alt="Logo" className="size-12 rounded-chip border border-line object-cover" /> : <span className="size-12 rounded-chip border border-line bg-line" />}
      <label className={buttonClass('secondary', 'sm')}>
        <ImageUp aria-hidden />
        {pending ? 'Subiendo…' : logoUrl ? 'Cambiar logo' : 'Subir logo'}
        <input type="file" accept="image/jpeg,image/png" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      </label>
      {error && <span className="text-meta text-danger-text">{error}</span>}
    </div>
  )
}
```

`apps/web/src/app/(app)/brands/[id]/page.tsx`:

```tsx
import { notFound } from 'next/navigation'
import { Images, Link2, Plus } from 'lucide-react'
import { Badge, BrandDot, ButtonLink, buttonClass, Card, EmptyState, ListRow, Notice, PageHeader } from '@/components/ui'
import { mediaStorage } from '@/lib/storage'
import { createClient } from '@/lib/supabase/server'
import { BrandForm } from '../brand-form'
import { LogoUploader } from '../logo-uploader'
import { updateBrand } from '../actions'

const NETWORK_LABEL = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube' } as const
const STATUS_LABEL = { active: 'Conectada', needs_reconnect: 'Reconectar', disabled: 'Deshabilitada' } as const

export default async function BrandPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ connected?: string; error?: string }>
}) {
  const { id } = await params
  const { connected, error } = await searchParams
  const supabase = await createClient()
  const { data: brand } = await supabase.from('brands').select('id, name, color, timezone, logo_path').eq('id', id).maybeSingle()
  if (!brand) notFound()
  const logoUrl = brand.logo_path ? await mediaStorage().presignGet(brand.logo_path) : null
  const { data: accounts } = await supabase
    .from('social_accounts')
    .select('id, network, display_name, avatar_url, status')
    .eq('brand_id', id)
    .order('network')

  // Enlace normal (no Link): es una ruta de API que inicia el OAuth y no debe precargarse.
  const connectMeta = (
    <a href={`/api/oauth/meta/start?brandId=${id}`} className={buttonClass('secondary')}>
      <Link2 aria-hidden />Conectar Facebook / Instagram
    </a>
  )

  return (
    <div className="space-y-8">
      <PageHeader
        back={{ href: '/brands', label: 'Marcas' }}
        title={<><BrandDot color={brand.color} className="size-3" />{brand.name}</>}
        subtitle={brand.timezone}
        actions={
          <>
            <ButtonLink href={`/brands/${id}/media`}><Images aria-hidden />Biblioteca de medios</ButtonLink>
            <ButtonLink href={`/brands/${id}/posts/new`} variant="primary"><Plus aria-hidden />Nueva publicación</ButtonLink>
          </>
        }
      />

      {connected && <Notice tone="success">Se conectaron {connected} cuenta(s).</Notice>}
      {error === 'meta' && <Notice>No se pudo conectar con Meta. Intenta de nuevo.</Notice>}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-section text-fg">Cuentas conectadas</h2>
          {accounts?.length ? connectMeta : null}
        </div>
        {accounts?.length ? (
          <ul className="space-y-2">
            {accounts.map((a) => (
              <li key={a.id}>
                <ListRow
                  thumb={a.avatar_url ? <img src={a.avatar_url} alt="" className="size-full object-cover" /> : undefined}
                  title={a.display_name}
                  meta={NETWORK_LABEL[a.network]}
                  aside={<Badge tone={a.status === 'active' ? 'success' : 'danger'}>{STATUS_LABEL[a.status]}</Badge>}
                />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="Conecta las redes de esta marca" body="Con una sola conexión eliges las páginas de Facebook y cuentas de Instagram." action={connectMeta} />
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-section text-fg">Datos de la marca</h2>
        <Card className="max-w-md space-y-5 p-4">
          <LogoUploader brandId={id} logoUrl={logoUrl} />
          <BrandForm
            action={updateBrand.bind(null, id)}
            defaults={{ name: brand.name, color: brand.color, timezone: brand.timezone }}
            submitLabel="Guardar cambios"
          />
        </Card>
      </section>
    </div>
  )
}
```

Nota: si `ListRow` recibe `thumb={undefined}` no dibuja el cuadro de miniatura; para cuentas sin avatar pasa `thumb={<span className="text-meta text-muted">{a.display_name.slice(0, 1)}</span>}` para conservar el círculo. Usa esa versión:

```tsx
thumb={a.avatar_url ? <img src={a.avatar_url} alt="" className="size-full object-cover" /> : <span className="text-group text-muted">{a.display_name.slice(0, 1)}</span>}
```

- [ ] **Step 2: Verificar**

Run: `pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: limpio. En el navegador: `/brands`, `/brands/new` (no envíes), y el detalle de Freeleads. Comprueba que el botón "Conectar Facebook / Instagram" sea un `<a>` (inspecciona) y **no lo pulses** salvo que vayas a reconectar a propósito.

- [ ] **Step 3: Commit**

```bash
git add "apps/web/src/app/(app)/brands/page.tsx" "apps/web/src/app/(app)/brands/new" "apps/web/src/app/(app)/brands/brand-form.tsx" "apps/web/src/app/(app)/brands/logo-uploader.tsx" "apps/web/src/app/(app)/brands/[id]/page.tsx"
git commit -m "feat(web): marcas con el diseño Freeleads"
```

---

### Task 8: Biblioteca de medios y conectar Meta

**Files:**
- Modify (reemplazo completo): `apps/web/src/app/(app)/brands/[id]/media/page.tsx`, `brands/[id]/media/media-uploader.tsx`, `brands/[id]/connect/meta/page.tsx`

- [ ] **Step 1: Implementación**

`apps/web/src/app/(app)/brands/[id]/media/page.tsx`:

```tsx
import { notFound } from 'next/navigation'
import { Film, ImageIcon } from 'lucide-react'
import { Badge, EmptyState, PageHeader } from '@/components/ui'
import { formatBytes, formatDuration } from '@/lib/media/format'
import { mediaStorage } from '@/lib/storage'
import { createClient } from '@/lib/supabase/server'
import { MediaUploader } from './media-uploader'

export default async function MediaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: brand } = await supabase.from('brands').select('id, name').eq('id', id).maybeSingle()
  if (!brand) notFound()

  const { data: assets } = await supabase
    .from('media_assets')
    .select('id, kind, width, height, duration_sec, size_bytes, thumbnail_path, probed_at, probe_error, storage_path')
    .eq('brand_id', id)
    .not('uploaded_at', 'is', null)
    .order('created_at', { ascending: false })
    .limit(200)

  const storage = mediaStorage()
  const thumbUrl = new Map(
    await Promise.all(
      (assets ?? []).flatMap((a) =>
        a.thumbnail_path ? [storage.presignGet(a.thumbnail_path).then((url) => [a.thumbnail_path!, url] as const)] : [],
      ),
    ),
  )

  return (
    <div className="space-y-6">
      <PageHeader back={{ href: `/brands/${id}`, label: brand.name }} title="Biblioteca de medios" subtitle={`${assets?.length ?? 0} archivos`} />
      <MediaUploader brandId={id} />
      {!assets?.length ? (
        <EmptyState title="Sube tus primeros archivos" body="Fotos y videos quedan listos para usarse en cualquier publicación de la marca." />
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-5">
          {assets.map((a) => (
            <li key={a.id} className="overflow-hidden rounded-chip border border-line bg-surface">
              <div className="relative flex aspect-square items-center justify-center bg-line">
                {a.thumbnail_path && thumbUrl.get(a.thumbnail_path) ? (
                  <img src={thumbUrl.get(a.thumbnail_path)!} alt="" className="size-full object-cover" />
                ) : (
                  <Badge tone={a.probe_error ? 'danger' : 'neutral'}>{a.probe_error ? 'No se pudo leer' : 'Procesando…'}</Badge>
                )}
                <span className="absolute left-1.5 top-1.5 grid size-6 place-items-center rounded-badge bg-scrim text-white">
                  {a.kind === 'video' ? <Film className="size-3.5" aria-label="Video" /> : <ImageIcon className="size-3.5" aria-label="Imagen" />}
                </span>
              </div>
              <div className="space-y-0.5 p-2">
                <p className="truncate text-body text-fg">{a.storage_path.split('/').pop()}</p>
                <p className="text-meta text-muted">
                  {a.kind === 'video' ? 'Video' : 'Imagen'}
                  {a.width && a.height ? ` · ${a.width}×${a.height}` : ''}
                  {a.duration_sec ? ` · ${formatDuration(Number(a.duration_sec))}` : ''}
                  {` · ${formatBytes(a.size_bytes)}`}
                </p>
                {a.probe_error && <p className="text-meta text-danger-text">{a.probe_error}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
```

`apps/web/src/app/(app)/brands/[id]/media/media-uploader.tsx` (misma lógica):

```tsx
'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Upload } from 'lucide-react'
import { putPart, uploadParts } from '@/lib/media/multipart'
import { abortMediaUpload, completeMediaUpload, startMediaUpload } from './actions'

type Item = { name: string; progress: number; error?: string; done?: boolean }

export function MediaUploader({ brandId }: { brandId: string }) {
  const router = useRouter()
  const [items, setItems] = useState<Item[]>([])

  const update = (index: number, patch: Partial<Item>) =>
    setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)))

  async function uploadOne(file: File, index: number) {
    const started = await startMediaUpload({ brandId, filename: file.name, mime: file.type, size: file.size })
    if ('error' in started) return update(index, { error: started.error })
    try {
      const parts = await uploadParts(file, started.parts, started.partSize, {
        put: putPart,
        onProgress: (bytes) => update(index, { progress: Math.round((bytes / file.size) * 100) }),
      })
      const done = await completeMediaUpload(started.assetId, parts)
      update(index, 'error' in done ? { error: done.error } : { done: true, progress: 100 })
    } catch {
      await abortMediaUpload(started.assetId)
      update(index, { error: 'Falló la subida. Intenta de nuevo.' })
    }
  }

  async function handleFiles(files: FileList) {
    const start = items.length
    const list = Array.from(files)
    setItems((prev) => [...prev, ...list.map((f) => ({ name: f.name, progress: 0 }))])
    await Promise.all(list.map((file, offset) => uploadOne(file, start + offset)))
    router.refresh()
  }

  return (
    <div className="space-y-2">
      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-row border-2 border-dashed border-line-strong bg-surface p-6 text-center text-body text-fg-2 hover:border-pink">
        <input
          type="file" multiple accept="image/jpeg,image/png,video/mp4,video/quicktime" className="hidden"
          onChange={(e) => e.target.files && handleFiles(e.target.files)}
        />
        <Upload className="size-5 text-pink" aria-hidden />
        <span>Subir fotos o videos</span>
        <span className="text-meta text-muted">JPG, PNG, MP4 o MOV · hasta 1 GB</span>
      </label>
      {items.map((item, i) => (
        <div key={i} className="flex items-center gap-3 rounded-ctrl border border-line bg-surface px-3 py-2 text-body">
          <span className="w-56 truncate text-fg">{item.name}</span>
          {item.error ? (
            <span className="text-danger-text">{item.error}</span>
          ) : (
            <>
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={item.progress} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full bg-pink transition-all" style={{ width: `${item.progress}%` }} />
              </div>
              <span className="w-16 text-right font-mono text-meta text-muted">{item.done ? 'Listo' : `${item.progress}%`}</span>
            </>
          )}
        </div>
      ))}
    </div>
  )
}
```

`apps/web/src/app/(app)/brands/[id]/connect/meta/page.tsx` (misma lógica):

```tsx
import { redirect } from 'next/navigation'
import { Button, ButtonLink, Card, Notice, PageHeader } from '@/components/ui'
import { loadMetaSession } from '@/lib/meta-session'
import { createClient } from '@/lib/supabase/server'
import { connectMetaAccounts } from './actions'

export default async function ConnectMetaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ session?: string; error?: string }>
}) {
  const { id } = await params
  const { session: sessionId, error } = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || !sessionId) redirect(`/brands/${id}`)

  const session = await loadMetaSession(sessionId, user.id)
  if (!session) {
    return (
      <div className="space-y-4">
        <PageHeader title="La conexión venció" back={{ href: `/brands/${id}`, label: 'Marca' }} />
        <Notice>La conexión dura 15 minutos. Vuelve a dar clic en “Conectar Facebook / Instagram”.</Notice>
        <ButtonLink href={`/brands/${id}`}>Volver a la marca</ButtonLink>
      </div>
    )
  }

  return (
    <form action={connectMetaAccounts.bind(null, sessionId)} className="space-y-4">
      <PageHeader title="Elige qué conectar" subtitle="Las cuentas que marques quedarán en esta marca." back={{ href: `/brands/${id}`, label: 'Marca' }} />
      {error === 'vacio' && <Notice>Selecciona al menos una cuenta.</Notice>}
      {session.pages.length === 0 && (
        <Notice tone="active">Tu usuario de Facebook no administra ninguna página, o no diste permiso a ninguna.</Notice>
      )}
      <Card className="divide-y divide-line">
        {session.pages.map((page) => (
          <div key={page.id} className="space-y-2 p-3">
            <label className="flex cursor-pointer items-center gap-3">
              <input type="checkbox" name="selected" value={`facebook:${page.id}`} className="size-4 accent-pink" />
              {page.pictureUrl && <img src={page.pictureUrl} alt="" className="size-8 rounded-full" />}
              <span className="text-group text-fg">{page.name}</span>
              <span className="text-meta text-muted">Página de Facebook</span>
            </label>
            {page.instagram ? (
              <label className="ml-7 flex cursor-pointer items-center gap-3">
                <input type="checkbox" name="selected" value={`instagram:${page.instagram.id}`} className="size-4 accent-pink" />
                {page.instagram.pictureUrl && <img src={page.instagram.pictureUrl} alt="" className="size-8 rounded-full" />}
                <span className="text-group text-fg">@{page.instagram.username}</span>
                <span className="text-meta text-muted">Instagram</span>
              </label>
            ) : (
              <p className="ml-7 text-meta text-muted">Sin cuenta de Instagram Business vinculada</p>
            )}
          </div>
        ))}
      </Card>
      <Button type="submit" variant="primary">Conectar seleccionadas</Button>
    </form>
  )
}
```

- [ ] **Step 2: Verificar**

Run: `pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: limpio. Abre la biblioteca de una marca. La pantalla de conectar Meta solo se ve durante una conexión real; comprueba al menos que `/brands/<id>/connect/meta?session=x` muestre "La conexión venció" con el estilo nuevo.

- [ ] **Step 3: Commit**

```bash
git add "apps/web/src/app/(app)/brands/[id]/media" "apps/web/src/app/(app)/brands/[id]/connect"
git commit -m "feat(web): biblioteca de medios y conexión con Meta con el diseño Freeleads"
```

---

### Task 9: Publicaciones (detalle, acciones, nueva, editar y editor)

**Files:**
- Modify (reemplazo completo): `apps/web/src/app/(app)/posts/[postId]/page.tsx`, `posts/[postId]/post-actions.tsx`, `posts/[postId]/edit/page.tsx`, `brands/[id]/posts/new/page.tsx`, `posts/post-editor.tsx`
- Modify: `apps/web/src/lib/posts/status.ts` (borrar `STATUS_CLASS`, ya sin usos)

- [ ] **Step 1: Implementación**

`apps/web/src/app/(app)/posts/[postId]/page.tsx`:

```tsx
import { notFound } from 'next/navigation'
import { ExternalLink } from 'lucide-react'
import { Badge, BrandDot, Card, PageHeader, StatusBadge, Tag } from '@/components/ui'
import { FORMAT_LABEL, NETWORK_LABEL } from '@/lib/posts/formats'
import { loadLibrary, loadPost } from '@/lib/posts/queries'
import { isEditable } from '@/lib/posts/status'
import { utcToBrandLocal } from '@/lib/time'
import { PostActions, TargetActions } from './post-actions'

export default async function PostPage({ params }: { params: Promise<{ postId: string }> }) {
  const { postId } = await params
  const bundle = await loadPost(postId)
  if (!bundle) notFound()
  const { post, brand, targets, accounts } = bundle
  const library = await loadLibrary(brand.id, bundle.mediaIds)
  const media = bundle.mediaIds.map((id) => library.find((m) => m.id === id)).filter((m) => m !== undefined)
  const accountById = new Map(accounts.map((a) => [a.id, a]))
  const statuses = targets.map((t) => t.status)
  const editable = isEditable(targets)

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: '/calendar', label: 'Calendario' }}
        title={<><BrandDot color={brand.color} className="size-3" />{brand.name}{post.source === 'claude' && <Badge tone="info">Claude</Badge>}</>}
        subtitle={
          post.scheduled_at
            ? <span className="font-mono">{utcToBrandLocal(post.scheduled_at, brand.timezone).replace('T', ' ')} · {brand.timezone}</span>
            : 'Sin fecha'
        }
      />

      <PostActions
        postId={postId}
        canEdit={editable}
        canApprove={statuses.includes('pending_approval')}
        canUnschedule={editable && statuses.some((s) => s === 'scheduled' || s === 'pending_approval' || s === 'paused')}
        canDelete={statuses.every((s) => s === 'draft' || s === 'failed' || s === 'expired')}
      />

      <section className="space-y-2">
        <h2 className="text-section text-fg">Redes</h2>
        <ul className="space-y-2">
          {targets.map((t) => {
            const account = accountById.get(t.social_account_id)
            return (
              <li key={t.id}>
                <Card className="space-y-2 px-3 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-group text-fg">{account?.display_name}</span>
                    <span className="text-meta text-muted">{account ? NETWORK_LABEL[account.network] : ''}</span>
                    <Tag>{FORMAT_LABEL[t.format]}</Tag>
                    <StatusBadge status={t.status} />
                    {t.permalink && (
                      <a href={t.permalink} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-control text-info-text hover:underline">
                        Ver publicación<ExternalLink className="size-3.5" aria-hidden />
                      </a>
                    )}
                  </div>
                  {t.caption_override && <p className="whitespace-pre-wrap text-body text-fg-2"><span className="eyebrow mr-1">Texto propio</span>{t.caption_override}</p>}
                  {t.last_error && <p className="text-body text-danger-text">{t.last_error}</p>}
                  <TargetActions postId={postId} targetId={t.id} status={t.status} />
                </Card>
              </li>
            )
          })}
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-section text-fg">Texto</h2>
        <Card className="whitespace-pre-wrap p-3 text-body text-fg">{post.base_caption || <span className="text-muted">Sin texto</span>}</Card>
      </section>

      {media.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-section text-fg">Archivos</h2>
          <ol className="flex flex-wrap gap-2">
            {media.map((m, i) => (
              <li key={m.id} className="w-28 space-y-1">
                <div className="aspect-square overflow-hidden rounded-chip border border-line bg-line">
                  {m.thumbUrl && <img src={m.thumbUrl} alt="" className="size-full object-cover" />}
                </div>
                <span className="text-meta text-muted">{i + 1}. {m.kind === 'video' ? 'Video' : 'Imagen'}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  )
}
```

`apps/web/src/app/(app)/posts/[postId]/post-actions.tsx` (misma lógica):

```tsx
'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarX, Check, Pencil, RotateCw, Trash2 } from 'lucide-react'
import { Button, Input, Notice } from '@/components/ui'
import { approvePost, deletePost, resolveReview, retryTarget, unschedulePost, type ActionResult } from '../actions'

function useAction() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const run = (fn: () => Promise<ActionResult>, after?: (r: ActionResult) => void) =>
    start(async () => {
      setError(null)
      const r = await fn()
      if (!r.ok) setError(r.error)
      after?.(r)
      router.refresh()
    })
  return { pending, error, run }
}

export function PostActions({ postId, canUnschedule, canApprove, canDelete, canEdit }: { postId: string; canUnschedule: boolean; canApprove: boolean; canDelete: boolean; canEdit: boolean }) {
  const router = useRouter()
  const { pending, error, run } = useAction()
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {canApprove && <Button variant="primary" disabled={pending} onClick={() => run(() => approvePost(postId))}><Check aria-hidden />Aprobar</Button>}
        {canEdit && <Button onClick={() => router.push(`/posts/${postId}/edit`)}><Pencil aria-hidden />Editar</Button>}
        {canUnschedule && <Button disabled={pending} onClick={() => run(() => unschedulePost(postId))}><CalendarX aria-hidden />Desprogramar</Button>}
        {canDelete && (
          <Button
            variant="danger"
            disabled={pending}
            onClick={() => confirm('¿Borrar esta publicación?') && run(() => deletePost(postId), (r) => r.ok && router.push('/calendar'))}
          >
            <Trash2 aria-hidden />Borrar
          </Button>
        )}
      </div>
      {error && <Notice>{error}</Notice>}
    </div>
  )
}

export function TargetActions({ postId, targetId, status }: { postId: string; targetId: string; status: string }) {
  const { pending, error, run } = useAction()
  const [permalink, setPermalink] = useState('')
  if (status === 'failed' || status === 'expired') {
    return (
      <div className="space-y-1">
        <Button size="sm" disabled={pending} onClick={() => run(() => retryTarget(postId, targetId))}><RotateCw aria-hidden />Reintentar ahora</Button>
        {error && <p className="text-meta text-danger-text">{error}</p>}
      </div>
    )
  }
  if (status === 'needs_review') {
    return (
      <div className="space-y-2 rounded-ctrl bg-active-soft p-3 text-body text-fg">
        <p>Meta no confirmó si salió. Revisa la cuenta y dinos qué pasó:</p>
        <Input value={permalink} onChange={(e) => setPermalink(e.target.value)} placeholder="Enlace de la publicación (opcional)" />
        <div className="flex gap-2">
          <Button size="sm" variant="primary" disabled={pending} onClick={() => run(() => resolveReview(postId, targetId, true, permalink))}>Sí salió</Button>
          <Button size="sm" disabled={pending} onClick={() => confirm('Si no salió, quedará como fallida y podrás reintentarla. ¿Seguro que NO aparece en la cuenta?') && run(() => resolveReview(postId, targetId, false, ''))}>No salió</Button>
        </div>
        {error && <p className="text-meta text-danger-text">{error}</p>}
      </div>
    )
  }
  return null
}
```

`apps/web/src/app/(app)/posts/[postId]/edit/page.tsx`:

```tsx
import { notFound, redirect } from 'next/navigation'
import { PageHeader } from '@/components/ui'
import { loadLibrary, loadPost } from '@/lib/posts/queries'
import { isEditable } from '@/lib/posts/status'
import { utcToBrandLocal } from '@/lib/time'
import { PostEditor } from '../../post-editor'

export default async function EditPostPage({ params }: { params: Promise<{ postId: string }> }) {
  const { postId } = await params
  const bundle = await loadPost(postId)
  if (!bundle) notFound()
  if (!isEditable(bundle.targets)) redirect(`/posts/${postId}`)
  const library = await loadLibrary(bundle.brand.id, bundle.mediaIds)
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: `/posts/${postId}`, label: 'Volver' }} title="Editar publicación" subtitle={bundle.brand.name} />
      <PostEditor
        brand={bundle.brand}
        accounts={bundle.accounts}
        library={library}
        initial={{
          postId,
          caption: bundle.post.base_caption,
          scheduledLocal: bundle.post.scheduled_at ? utcToBrandLocal(bundle.post.scheduled_at, bundle.brand.timezone) : '',
          mediaIds: bundle.mediaIds,
          targets: bundle.targets.map((t) => ({ accountId: t.social_account_id, format: t.format, captionOverride: t.caption_override ?? '' })),
        }}
      />
    </div>
  )
}
```

`apps/web/src/app/(app)/brands/[id]/posts/new/page.tsx`:

```tsx
import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/ui'
import { loadAccounts, loadBrand, loadLibrary } from '@/lib/posts/queries'
import { PostEditor } from '../../../../posts/post-editor'

export default async function NewPostPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ dia?: string }> }) {
  const { id } = await params
  const { dia } = await searchParams
  const brand = await loadBrand(id)
  if (!brand) notFound()
  const [accounts, library] = await Promise.all([loadAccounts(id), loadLibrary(id)])
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: `/brands/${id}`, label: brand.name }} title="Nueva publicación" subtitle={brand.name} />
      <PostEditor
        brand={brand}
        accounts={accounts}
        library={library}
        initial={{ postId: null, caption: '', scheduledLocal: dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) ? `${dia}T10:00` : '', mediaIds: [], targets: [] }}
      />
    </div>
  )
}
```

`apps/web/src/app/(app)/posts/post-editor.tsx` — **la parte de estado y lógica (desde `export interface EditorInitial` hasta el final de `function submit`) se copia sin cambios** del archivo actual; solo cambian los imports y el `return`. Archivo completo:

```tsx
'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronLeft, ChevronRight, CircleAlert, Save, Send, TriangleAlert, X } from 'lucide-react'
import type { Format, Issue, Network } from '@programador/publishers/rules'
import { Badge, Button, Card, Field, Input, Notice, Select, Textarea } from '@/components/ui'
import { FORMAT_LABEL, formatsFor, NETWORK_LABEL, suggestFormat } from '@/lib/posts/formats'
import { validatePost } from '@/lib/posts/validate'
import type { AccountLite, BrandLite, LibraryItem } from '@/lib/posts/queries'
import { cn } from '@/lib/ui/cn'
import { savePost, type SaveInput } from './actions'

export interface EditorInitial {
  postId: string | null
  caption: string
  scheduledLocal: string
  mediaIds: string[]
  targets: { accountId: string; format: Format; captionOverride: string }[]
}

interface TargetState {
  enabled: boolean
  format: Format
  formatTouched: boolean
  captionOverride: string
  showOverride: boolean
}

export function PostEditor({ brand, accounts, library, initial }: { brand: BrandLite; accounts: AccountLite[]; library: LibraryItem[]; initial: EditorInitial }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [caption, setCaption] = useState(initial.caption)
  const [scheduledLocal, setScheduledLocal] = useState(initial.scheduledLocal)
  const [mediaIds, setMediaIds] = useState<string[]>(initial.mediaIds)
  const [targets, setTargets] = useState<Record<string, TargetState>>(() =>
    Object.fromEntries(
      accounts.map((a) => {
        const existing = initial.targets.find((t) => t.accountId === a.id)
        return [a.id, {
          enabled: Boolean(existing),
          format: existing?.format ?? formatsFor(a.network)[0] ?? 'post',
          formatTouched: Boolean(existing),
          captionOverride: existing?.captionOverride ?? '',
          showOverride: Boolean(existing?.captionOverride),
        }]
      }),
    ),
  )
  const [message, setMessage] = useState<string | null>(null)
  const [serverIssues, setServerIssues] = useState<Record<string, Issue[]>>({})

  const selectedMedia = useMemo(() => mediaIds.map((id) => library.find((m) => m.id === id)).filter((m) => m !== undefined), [mediaIds, library])
  const publishable = accounts.filter((a) => formatsFor(a.network).length > 0)

  // El formato sugerido se ajusta solo mientras el usuario no lo haya cambiado a mano.
  const effectiveFormat = (a: AccountLite) => {
    const t = targets[a.id]
    return t.formatTouched ? t.format : suggestFormat(a.network, selectedMedia)
  }

  const enabledTargets = publishable
    .filter((a) => targets[a.id]?.enabled)
    .map((a) => ({
      accountId: a.id,
      network: a.network as Network,
      format: effectiveFormat(a),
      // "Usar el texto base" oculta el texto propio: no se valida ni se guarda.
      captionOverride: targets[a.id].showOverride ? targets[a.id].captionOverride : '',
    }))

  const issues = { ...validatePost({ caption, media: selectedMedia, targets: enabledTargets }), ...serverIssues }
  const hasErrors = Object.values(issues).some((list) => list.some((i) => i.severity === 'error'))

  const update = (accountId: string, patch: Partial<TargetState>) =>
    setTargets((prev) => ({ ...prev, [accountId]: { ...prev[accountId], ...patch } }))

  const toggleMedia = (id: string) =>
    setMediaIds((prev) => (prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]))

  const moveMedia = (id: string, delta: number) =>
    setMediaIds((prev) => {
      const i = prev.indexOf(id)
      const j = i + delta
      if (i < 0 || j < 0 || j >= prev.length) return prev
      const next = [...prev]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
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
        router.push(`/posts/${result.postId}`)
        return
      }
      setMessage(result.error)
      if (result.issues) setServerIssues(result.issues)
      if (result.postId && !initial.postId) router.replace(`/posts/${result.postId}/edit`)
    })
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="space-y-6">
        <section className="space-y-2">
          <h2 className="text-section text-fg">Cuentas</h2>
          {publishable.length === 0 && <Notice tone="active">Esta marca no tiene cuentas de Instagram o Facebook conectadas.</Notice>}
          <ul className="space-y-2">
            {publishable.map((a) => {
              const t = targets[a.id]
              return (
                <li key={a.id}>
                  <Card className={cn('space-y-2 px-3 py-2.5', t.enabled && 'border-line-strong')}>
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex cursor-pointer items-center gap-2">
                        <input type="checkbox" className="size-4 accent-pink" checked={t.enabled} disabled={a.status !== 'active' && !t.enabled} onChange={(e) => update(a.id, { enabled: e.target.checked })} />
                        <span className="text-group text-fg">{a.display_name}</span>
                        <span className="text-meta text-muted">{NETWORK_LABEL[a.network]}</span>
                      </label>
                      {a.status !== 'active' && <Badge tone="danger">Reconectar la cuenta</Badge>}
                      {t.enabled && (
                        <div className="ml-auto flex items-center gap-2">
                          <Select
                            value={effectiveFormat(a)}
                            onChange={(e) => update(a.id, { format: e.target.value as Format, formatTouched: true })}
                            className="h-8 w-auto"
                            aria-label="Formato"
                          >
                            {formatsFor(a.network).map((f) => <option key={f} value={f}>{FORMAT_LABEL[f]}</option>)}
                          </Select>
                          <Button size="sm" variant="ghost" onClick={() => update(a.id, { showOverride: !t.showOverride })}>
                            {t.showOverride ? 'Usar el texto base' : 'Texto propio'}
                          </Button>
                        </div>
                      )}
                    </div>
                    {t.enabled && t.showOverride && (
                      <Textarea
                        value={t.captionOverride}
                        onChange={(e) => update(a.id, { captionOverride: e.target.value })}
                        placeholder={`Texto solo para ${NETWORK_LABEL[a.network]}`}
                        rows={3}
                      />
                    )}
                    {t.enabled && (issues[a.id] ?? []).map((i) => (
                      <p key={i.code} className={cn('flex items-start gap-1.5 text-body', i.severity === 'error' ? 'text-danger-text' : 'text-active-text')}>
                        {i.severity === 'error' ? <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
                        {i.message}
                      </p>
                    ))}
                  </Card>
                </li>
              )
            })}
          </ul>
        </section>

        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-section text-fg">Texto</h2>
            <span className="font-mono text-meta text-muted">{[...caption].length} caracteres</span>
          </div>
          <Textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={7} placeholder="Escribe el texto de la publicación" />
        </section>

        <section className="space-y-2">
          <h2 className="text-section text-fg">Archivos</h2>
          {selectedMedia.length > 0 && (
            <ol className="flex flex-wrap gap-2">
              {selectedMedia.map((m, i) => (
                <li key={m.id} className="w-28 space-y-1 rounded-chip border border-line bg-surface p-1">
                  <div className="flex aspect-square items-center justify-center overflow-hidden rounded-ctrl bg-line">
                    {m.failed ? <span className="p-1 text-center text-meta text-danger-text">No se pudo procesar; quítalo</span> : m.thumbUrl ? <img src={m.thumbUrl} alt="" className="size-full object-cover" /> : <span className="text-meta text-muted">{m.ready ? '' : 'Procesando…'}</span>}
                  </div>
                  <div className="flex items-center justify-between px-0.5">
                    <span className="font-mono text-meta text-muted">{i + 1}</span>
                    <span className="flex">
                      <button type="button" onClick={() => moveMedia(m.id, -1)} aria-label="Antes" className="grid size-6 place-items-center rounded-badge text-fg-2 hover:bg-line"><ChevronLeft className="size-3.5" aria-hidden /></button>
                      <button type="button" onClick={() => moveMedia(m.id, 1)} aria-label="Después" className="grid size-6 place-items-center rounded-badge text-fg-2 hover:bg-line"><ChevronRight className="size-3.5" aria-hidden /></button>
                      <button type="button" onClick={() => toggleMedia(m.id)} aria-label="Quitar" className="grid size-6 place-items-center rounded-badge text-danger-text hover:bg-danger-soft"><X className="size-3.5" aria-hidden /></button>
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          )}
          <details className="rounded-row border border-line bg-surface p-3" open={selectedMedia.length === 0}>
            <summary className="cursor-pointer text-control text-fg-2">Elegir de la biblioteca ({library.length})</summary>
            <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
              {library.map((m) => {
                const position = mediaIds.indexOf(m.id)
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      onClick={() => toggleMedia(m.id)}
                      className={cn('relative grid aspect-square w-full place-items-center overflow-hidden rounded-chip border border-line bg-line', position >= 0 && 'ring-2 ring-pink')}
                      title={m.name}
                    >
                      {m.thumbUrl ? <img src={m.thumbUrl} alt="" className="size-full object-cover" /> : <span className="p-1 text-meta text-muted">{m.ready ? m.name : 'Procesando…'}</span>}
                      {position >= 0 && <span className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-pink text-badge text-white">{position + 1}</span>}
                      {m.kind === 'video' && <span className="absolute bottom-1 left-1 rounded-badge bg-scrim px-1.5 text-badge text-white">Video</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
          </details>
        </section>
      </div>

      <aside className="lg:sticky lg:top-3 lg:self-start">
        <Card className="space-y-4 p-4">
          <Field label="Fecha y hora" hint={`Hora de ${brand.name} (${brand.timezone})`}>
            <Input type="datetime-local" value={scheduledLocal} onChange={(e) => setScheduledLocal(e.target.value)} />
          </Field>
          <div className="space-y-2">
            <Button
              variant="primary"
              className="h-9 w-full"
              disabled={pending || hasErrors || enabledTargets.length === 0 || !scheduledLocal}
              onClick={() => submit('schedule')}
            >
              <Send aria-hidden />{pending ? 'Guardando…' : 'Programar'}
            </Button>
            <Button className="h-9 w-full" disabled={pending} onClick={() => submit('draft')}>
              <Save aria-hidden />Guardar borrador
            </Button>
          </div>
          {message && <Notice>{message}</Notice>}
          {hasErrors && <p className="text-meta text-muted">Corrige los avisos en rojo para poder programar.</p>}
        </Card>
      </aside>
    </div>
  )
}
```

En `apps/web/src/lib/posts/status.ts`, borra el bloque completo de `STATUS_CLASS` (comentario incluido). Comprueba que no queden usos:

```bash
grep -rn "STATUS_CLASS" apps/web/src
```

Expected: sin resultados.

- [ ] **Step 2: Verificar**

Run: `pnpm --filter @programador/web test && pnpm --filter @programador/web typecheck && pnpm --filter @programador/web lint`
Expected: 47 pruebas pasan; typecheck y lint limpios.

En el navegador, en una marca **sin cuentas reales** (crea la marca "Prueba diseño" si hace falta): abre "Nueva publicación", escribe texto, guarda borrador → detalle con badge "Borrador" → Editar → Borrar. Borra la marca de prueba al final desde SQL:

```bash
docker exec supabase_db_programador-redes psql -U postgres -d postgres -c "delete from public.brands where name = 'Prueba diseño';"
```

- [ ] **Step 3: Commit**

```bash
git add "apps/web/src/app/(app)/posts" "apps/web/src/app/(app)/brands/[id]/posts" apps/web/src/lib/posts/status.ts
git commit -m "feat(web): editor y detalle de publicaciones con el diseño Freeleads"
```

---

### Task 10: Revisión visual completa

**Files:** ninguno nuevo; solo correcciones puntuales que salgan de la revisión.

- [ ] **Step 1: Pruebas completas**

Run: `pnpm test && pnpm typecheck && pnpm --filter @programador/web lint`
Expected: web 47, publishers 162 (+1 skipped), worker 69, storage 8; typecheck limpio; lint sin errores.

- [ ] **Step 2: Recorrido en el navegador**

Con el navegador del panel, en **oscuro y en claro**, a 1280px y a 375px, revisa y toma captura de: login, calendario mes, calendario semana, pendientes, marcas, detalle de marca, biblioteca, nueva publicación, detalle de publicación. Para cada una comprueba:

1. Nada con colores viejos (`gray-`, `bg-black`, `red-50`…): `grep -rnE "(gray|red|green|blue|violet|amber|yellow|sky|orange)-[0-9]{2,3}|bg-black|bg-white" apps/web/src/app` debe salir vacío.
2. Texto legible (títulos y cuerpo en `--text`/`--text-2`).
3. A 375px no hay scroll horizontal de la página (el calendario sí puede deslizarse dentro de su caja) y la barra inferior no tapa contenido.
4. Ninguna sombra en tarjetas de lista; solo en sidebar, barra móvil y tarjeta del login.

- [ ] **Step 3: Corregir y cerrar**

Corrige lo que falle con el mínimo cambio, vuelve a correr las pruebas y haz commit:

```bash
git add apps/web
git commit -m "fix(web): ajustes de la revisión visual del diseño Freeleads"
```
