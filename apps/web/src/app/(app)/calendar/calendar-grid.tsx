'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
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
import { DayPlanning } from './day-planning'

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const MOVABLE = ['draft', 'scheduled', 'pending_approval', 'failed', 'expired', 'paused']

export function CalendarGrid({ days, items, currentMonth, today, baseHref, planning }: {
  days: string[]
  items: CalendarItem[]
  currentMonth: string | null // 'YYYY-MM' en vista mensual; null en semanal
  today: string
  /** URL actual del calendario (con '?'); se le agregan los parámetros de la ventana. */
  baseHref: string
  planning: PlanningCalendar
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
            {days.map((day, index) => {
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
                      <span className={cn('grid h-5 min-w-5 place-items-center rounded-full px-1 text-meta', day === today ? 'bg-today font-semibold text-white' : outside ? 'text-muted' : 'text-fg-2')}>
                        {Number(day.slice(8))}
                      </span>
                    )}
                    {!past && (
                      <Link
                        href={`${baseHref}&crear=1&fecha=${day}`}
                        scroll={false}
                        className="ml-auto grid size-5 place-items-center rounded-badge text-muted opacity-0 hover:bg-line hover:text-fg group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                        title="Crear en este día"
                        aria-label="Crear en este día"
                      >
                        <Plus className="size-3.5" aria-hidden />
                      </Link>
                    )}
                  </div>
                  <DayPlanning day={day} rowStart={index % 7 === 0} planning={planning} baseHref={baseHref} />
                  {(byDay.get(day) ?? []).map((item) => {
                    const movable = item.targets.every((t) => MOVABLE.includes(t.status))
                    return (
                      <Link
                        key={item.postId}
                        href={movable ? `${baseHref}&editar=${item.postId}` : `/posts/${item.postId}`}
                        scroll={false}
                        draggable={movable}
                        onDragStart={() => setDragging(item.postId)}
                        onDragEnd={() => setDragging(null)}
                        className={cn('relative block overflow-hidden rounded-ctrl border border-line bg-surface-2 px-1.5 pb-1 pt-1.5 hover:border-line-strong', movable && 'cursor-grab active:cursor-grabbing')}
                        title={item.caption || item.title || undefined}
                      >
                        <span aria-hidden className="absolute inset-x-0 top-0 h-[3px]" style={{ background: item.brand.color }} />
                        <div className="flex items-center gap-1.5">
                          {item.thumbUrl && <img src={item.thumbUrl} alt="" draggable={false} className="size-6 shrink-0 rounded-badge object-cover" />}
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
