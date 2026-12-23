'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/ui/cn'
import { dayKeyDate, localDayKey, longDate, monthCells, monthTitle } from '@/lib/ui/day'
import { loadPostDaysAction } from './actions'

const WEEKDAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
const ARROW = 'grid size-7 place-items-center rounded-full border border-line bg-surface text-fg-2 transition hover:border-line-strong hover:text-fg'

interface Month { year: number; month: number }
const keyOf = (m: Month, brandId: string | null) => `${m.year}-${m.month}-${brandId ?? ''}`

/** Calendario Bento del menú lateral: semanas en píldora, hoy en rosa Freeleads y puntos en días con publicaciones. */
export function MiniCalendar({ initialMonth, initialDays, brandId }: { initialMonth: Month; initialDays: string[]; brandId: string | null }) {
  const [view, setView] = useState<Month>(initialMonth)
  const [today, setToday] = useState<string | null>(null)
  const [days, setDays] = useState<Record<string, string[]>>({ [keyOf(initialMonth, null)]: initialDays })
  const [seenInitial, setSeenInitial] = useState(initialDays)
  const key = keyOf(view, brandId)

  if (seenInitial !== initialDays) {
    setSeenInitial(initialDays)
    setDays({ [keyOf(initialMonth, null)]: initialDays })
  }

  useEffect(() => {
    const now = new Date()
    setToday(localDayKey(now))
    setView({ year: now.getFullYear(), month: now.getMonth() + 1 })
  }, [])

  useEffect(() => {
    if (days[key]) return
    let alive = true
    loadPostDaysAction(view.year, view.month, brandId)
      .then((result) => {
        if (alive) setDays((prev) => ({ ...prev, [key]: result }))
      })
      .catch(() => {})
    return () => { alive = false }
  }, [key, days, view, brandId])

  const marked = new Set(days[key] ?? [])
  const step = (delta: number) => {
    const d = new Date(view.year, view.month - 1 + delta, 1)
    setView({ year: d.getFullYear(), month: d.getMonth() + 1 })
  }
  const hrefOf = (day: string) => `/calendar?vista=semana&dia=${day}${brandId ? `&marca=${brandId}` : ''}`

  const allCells = monthCells(view.year, view.month)
  const weeks: (typeof allCells)[] = []
  for (let i = 0; i < allCells.length; i += 7) weeks.push(allCells.slice(i, i + 7))

  return (
    <div className="mb-2 rounded-[22px] border border-line bg-surface-2 p-2">
      <div className="flex items-center justify-between gap-1 pb-2">
        <button type="button" onClick={() => step(-1)} aria-label="Mes anterior" title="Mes anterior" className={ARROW}>
          <ChevronLeft className="size-3.5" aria-hidden />
        </button>
        <p className="font-display truncate text-[11px] font-semibold text-fg">{monthTitle(view.year, view.month)}</p>
        <button type="button" onClick={() => step(1)} aria-label="Mes siguiente" title="Mes siguiente" className={ARROW}>
          <ChevronRight className="size-3.5" aria-hidden />
        </button>
      </div>
      <div className="mb-1 grid grid-cols-7 text-center">
        {WEEKDAYS.map((d, i) => <span key={i} className="py-0.5 text-[10px] font-medium text-muted">{d}</span>)}
      </div>
      <div className="space-y-0.5">
        {weeks.map((week, wIdx) => {
          const isCurrentWeek = Boolean(today && week.some((c) => c.key === today))
          return (
            <div key={wIdx} className={cn('grid grid-cols-7 items-center rounded-full px-0.5 py-0.5', isCurrentWeek && 'bg-surface')}>
              {week.map((c) => {
                const isToday = c.key === today
                const hasPosts = marked.has(c.key)
                return (
                  <Link
                    key={c.key}
                    href={hrefOf(c.key)}
                    aria-label={hasPosts ? `${longDate(dayKeyDate(c.key))}, con publicaciones` : longDate(dayKeyDate(c.key))}
                    aria-current={isToday ? 'date' : undefined}
                    className={cn(
                      'relative mx-auto grid size-6 place-items-center rounded-full text-[10.5px] leading-none tabular-nums transition',
                      isToday
                        ? 'bg-pink-strong font-semibold text-white shadow-[0_3px_10px_rgba(240,77,161,0.45)]'
                        : c.inMonth
                          ? 'text-fg hover:bg-surface hover:ring-1 hover:ring-line-strong'
                          : 'text-muted/50 hover:bg-surface/60',
                    )}
                  >
                    <span className={hasPosts ? '-translate-y-[1.5px]' : undefined}>{c.day}</span>
                    {hasPosts && (
                      <span
                        aria-hidden
                        className={cn('absolute bottom-[2.5px] size-[3.5px] rounded-full', isToday ? 'bg-white' : 'bg-pink')}
                      />
                    )}
                  </Link>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}
