'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Selectable } from '@/components/selection'
import { Plus } from 'lucide-react'
import { Badge, DateChip, Notice } from '@/components/ui'
import { NetworkIcon } from '@/components/ui/network-icon'
import { NETWORK_LABEL } from '@/lib/posts/formats'
import { STATUS_LABEL, STATUS_TONE } from '@/lib/posts/status'
import type { CalendarItem } from '@/lib/posts/queries'
import type { PlanningCalendar } from '@/lib/planning/queries'
import { dayKeyInTz, timeInTz } from '@/lib/time'
import { cn } from '@/lib/ui/cn'
import { reschedulePost } from '../posts/actions'
import { DayPlanning, planningOf, WeekSpanningBars } from './day-planning'

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const MOVABLE = ['draft', 'scheduled', 'pending_approval', 'failed', 'expired', 'paused']
// En el mes, cada día muestra hasta 3 cosas (publicaciones primero) y un "+N más" que abre la semana.
const MONTH_MAX = 3
const dayTitle = new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

function PostCard(props: { item: CalendarItem; baseHref: string; onDrag?: (id: string | null) => void }) {
  // Algo publicado no va a la papelera: se elimina por red desde la publicación.
  const published = props.item.targets.some((t) => t.status === 'published' || t.status === 'publishing' || t.status === 'removing' || t.status === 'needs_review')
  return <Selectable postId={props.item.postId} disabled={published}><PostCardLink {...props} /></Selectable>
}

function PostCardLink({ item, baseHref, onDrag }: { item: CalendarItem; baseHref: string; onDrag?: (id: string | null) => void }) {
  const movable = item.targets.every((t) => MOVABLE.includes(t.status))
  return (
    <Link
      href={movable ? `${baseHref}&editar=${item.postId}` : `/posts/${item.postId}`}
      scroll={false}
      draggable={movable && Boolean(onDrag)}
      onDragStart={() => onDrag?.(item.postId)}
      onDragEnd={() => onDrag?.(null)}
      className={cn('relative block overflow-hidden rounded-[10px] px-2 pb-1.5 pt-2 ring-1 ring-transparent transition-shadow hover:ring-line-strong', movable && onDrag && 'cursor-grab active:cursor-grabbing')}
      style={{ background: `color-mix(in srgb, ${item.brand.color} 13%, var(--surface-2))` }}
      title={item.caption || item.title || undefined}
    >
      <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: item.brand.color }} />
      <div className="flex items-center gap-1.5">
        {item.thumbUrl && <img src={item.thumbUrl} alt="" draggable={false} className="size-7 shrink-0 rounded-[7px] object-cover" />}
        <span className="font-mono text-meta text-fg">{timeInTz(item.scheduledAt, item.brand.timezone)}</span>
        <span className="truncate text-meta text-fg-2">{item.caption || item.title || item.brand.name}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-0.5">
        {item.targets.map((t, i) => (
          <Badge key={i} size="xs" tone={STATUS_TONE[t.status]} title={`${t.accountName}: ${STATUS_LABEL[t.status]}`}>
            <NetworkIcon network={t.network} className="size-3.5" />
            <span className="sr-only">{NETWORK_LABEL[t.network]}: {STATUS_LABEL[t.status]}</span>
          </Badge>
        ))}
      </div>
    </Link>
  )
}

/** En el celular: los días con algo, uno debajo de otro. */
function Agenda({ days, byDay, today, baseHref, planning, currentMonth }: { days: string[]; byDay: Map<string, CalendarItem[]>; today: string; baseHref: string; planning: PlanningCalendar; currentMonth: string | null }) {
  const shown = days.filter((d) => (currentMonth === null || d.startsWith(currentMonth)) && (d === today || (byDay.get(d)?.length ?? 0) > 0 || Object.values(planningOf(d, planning)).some((l) => l.length > 0)))
  if (!shown.length) return <p className="rounded-row border border-dashed border-line-strong px-4 py-8 text-center text-body text-muted">Nada en estas fechas.</p>
  return (
    <ol className="space-y-3">
      {shown.map((day) => (
        <li key={day} className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 px-1">
            <p className={cn('text-group first-letter:uppercase', day === today ? 'text-primary-text' : day < today ? 'text-muted' : 'text-fg')}>
              {dayTitle.format(new Date(`${day}T12:00:00Z`))}{day === today && ' · hoy'}
            </p>
            {day >= today && (
              <Link href={`${baseHref}&crear=1&fecha=${day}`} scroll={false} className="grid size-7 place-items-center rounded-ctrl text-muted hover:bg-line hover:text-fg" aria-label="Crear en este día">
                <Plus className="size-4" aria-hidden />
              </Link>
            )}
          </div>
          <div className="space-y-1.5 rounded-[18px] border border-line bg-surface p-2.5">
            <DayPlanning day={day} rowStart planning={planning} baseHref={baseHref} />
            {(byDay.get(day) ?? []).map((item) => <PostCard key={item.postId} item={item} baseHref={baseHref} />)}
            {(byDay.get(day)?.length ?? 0) === 0 && !Object.values(planningOf(day, planning)).some((l) => l.length > 0) && <p className="px-1 py-1 text-meta text-muted">Nada programado.</p>}
          </div>
        </li>
      ))}
    </ol>
  )
}

export function CalendarGrid({ days, items, currentMonth, today, baseHref, planning, weekHref }: {
  days: string[]
  items: CalendarItem[]
  currentMonth: string | null // 'YYYY-MM' en vista mensual; null en semanal
  today: string
  /** URL actual del calendario (con '?'); se le agregan los parámetros de la ventana. */
  baseHref: string
  planning: PlanningCalendar
  /** Enlace a la semana de un día, con __DIA__ en lugar de la fecha. */
  weekHref: string
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [hoveredDay, setHoveredDay] = useState<string | null>(null)
  const weekView = currentMonth === null

  const weeks: string[][] = []
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7))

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
      <div className="sm:hidden">
        <Agenda days={days} byDay={byDay} today={today} baseHref={baseHref} planning={planning} currentMonth={currentMonth} />
      </div>
      <div className="hidden overflow-x-auto pb-1 sm:block">
        <div className="min-w-[720px] space-y-2">
          {weekView ? (
            <div className="grid grid-cols-7 gap-2">
              {days.map((day, i) => <DateChip key={day} weekday={WEEKDAYS[i]} day={Number(day.slice(8))} today={day === today} />)}
            </div>
          ) : (
            <div className="grid grid-cols-7 gap-2">
              {WEEKDAYS.map((d) => <div key={d} className="eyebrow py-1 text-center">{d}</div>)}
            </div>
          )}
          <div className={cn('divide-y divide-line overflow-hidden rounded-[22px] border border-line bg-line transition-opacity', pending && 'opacity-60')}>
            {weeks.map((week) => (
              <div key={week[0]} className={cn('relative flex flex-col', weekView ? 'min-h-80' : 'min-h-32')}>
                {/* Fondo de celdas y líneas verticales de la semana */}
                <div aria-hidden className="pointer-events-none absolute inset-0 grid grid-cols-7 gap-px bg-line">
                  {week.map((day) => {
                    const outside = currentMonth !== null && !day.startsWith(currentMonth)
                    return (
                      <div
                        key={day}
                        className={outside ? 'bg-bg' : 'bg-surface'}
                        style={day === today ? { background: 'color-mix(in srgb, var(--brand) 7%, var(--surface))' } : undefined}
                      />
                    )
                  })}
                </div>

                {/* Encabezado de días */}
                <div className="relative z-[1] grid grid-cols-7 gap-x-px">
                  {week.map((day) => {
                    const outside = currentMonth !== null && !day.startsWith(currentMonth)
                    const past = day < today
                    return (
                      <div
                        key={day}
                        onMouseEnter={() => setHoveredDay(day)}
                        onMouseLeave={() => setHoveredDay((cur) => (cur === day ? null : cur))}
                        onDragOver={(e) => dragging && !past && e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault()
                          if (!past) drop(day)
                        }}
                        className="flex h-9 items-center justify-between px-2 pt-2 pb-1"
                      >
                        {!weekView && (
                          <span className={cn('grid h-6 min-w-6 place-items-center rounded-full px-1 text-[12px] tabular-nums', day === today ? 'bg-today font-semibold text-white' : outside ? 'text-muted' : 'font-medium text-fg-2')}>
                            {Number(day.slice(8))}
                          </span>
                        )}
                        {!past && (
                          <Link
                            href={`${baseHref}&crear=1&fecha=${day}`}
                            scroll={false}
                            className={cn(
                              'ml-auto grid size-5 place-items-center rounded-badge text-muted hover:bg-line hover:text-fg focus-visible:opacity-100 pointer-coarse:opacity-100',
                              hoveredDay === day ? 'opacity-100' : 'opacity-0',
                            )}
                            title="Crear en este día"
                            aria-label="Crear en este día"
                          >
                            <Plus className="size-3.5" aria-hidden />
                          </Link>
                        )}
                      </div>
                    )
                  })}
                </div>

                {/* Campañas y anuncios continuos sin corte entre días */}
                <WeekSpanningBars week={week} planning={planning} baseHref={baseHref} />

                {/* Actividades y publicaciones por día */}
                <div className="relative z-[1] grid flex-1 grid-cols-7 gap-x-px">
                  {week.map((day, colIndex) => {
                    const past = day < today
                    const posts = byDay.get(day) ?? []
                    const plan = planningOf(day, planning)
                    const extra = plan.activities.length
                    // En la semana cabe todo; en el mes, publicaciones primero y el resto en "+N más".
                    const cap = weekView || posts.length + extra <= MONTH_MAX + 1 ? null : MONTH_MAX
                    const shownPosts = cap === null ? posts : posts.slice(0, cap)
                    const planMax = cap === null ? undefined : Math.max(0, cap - shownPosts.length)
                    const hidden = cap === null ? 0 : posts.length - shownPosts.length + extra - Math.min(extra, planMax ?? extra)
                    return (
                      <div
                        key={day}
                        onMouseEnter={() => setHoveredDay(day)}
                        onMouseLeave={() => setHoveredDay((cur) => (cur === day ? null : cur))}
                        onDragOver={(e) => dragging && !past && e.preventDefault()}
                        onDrop={(e) => {
                          // Sin preventDefault, Firefox abre el enlace que se soltó.
                          e.preventDefault()
                          if (!past) drop(day)
                        }}
                        className="min-w-0 space-y-1.5 px-2 pt-1 pb-2"
                      >
                        <DayPlanning day={day} rowStart={colIndex === 0} planning={planning} baseHref={baseHref} max={planMax} hideSpans />
                        {shownPosts.map((item) => <PostCard key={item.postId} item={item} baseHref={baseHref} onDrag={setDragging} />)}
                        {hidden > 0 && (
                          <Link href={weekHref.replace('__DIA__', day)} className="block rounded-ctrl px-1.5 py-0.5 text-meta text-muted hover:bg-line/40 hover:text-fg">
                            +{hidden} más
                          </Link>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="hidden text-meta text-muted sm:block">Arrastra una publicación a otro día para moverla (conserva la hora). Cada publicación se muestra en la zona horaria de su marca.</p>
    </div>
  )
}
