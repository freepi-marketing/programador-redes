'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/ui/cn'
import { localDayKey, monthCells, monthTitle } from '@/lib/ui/day'
import { loadPostDaysAction } from './actions'

const WEEKDAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
const ARROW = 'grid size-6 place-items-center rounded-badge text-muted hover:bg-line/40 hover:text-fg'

interface Month { year: number; month: number }
const keyOf = (m: Month, brandId: string | null) => `${m.year}-${m.month}-${brandId ?? ''}`

/** Calendario chico del menú: hoy en rosa y un punto en los días con publicaciones. */
export function MiniCalendar({ initialMonth, initialDays, brandId }: { initialMonth: Month; initialDays: string[]; brandId: string | null }) {
  const [view, setView] = useState<Month>(initialMonth)
  const [today, setToday] = useState<string | null>(null)
  const [days, setDays] = useState<Record<string, string[]>>({ [keyOf(initialMonth, null)]: initialDays })
  const key = keyOf(view, brandId)

  // El mes y el día de hoy salen del navegador, después de montar.
  useEffect(() => {
    const now = new Date()
    setToday(localDayKey(now))
    setView({ year: now.getFullYear(), month: now.getMonth() + 1 })
  }, [])

  useEffect(() => {
    if (days[key]) return
    let alive = true
    loadPostDaysAction(view.year, view.month, brandId).then((result) => {
      if (alive) setDays((prev) => ({ ...prev, [key]: result }))
    })
    return () => { alive = false }
  }, [key, days, view, brandId])

  const marked = new Set(days[key] ?? [])
  const step = (delta: number) => {
    const d = new Date(view.year, view.month - 1 + delta, 1)
    setView({ year: d.getFullYear(), month: d.getMonth() + 1 })
  }
  const hrefOf = (day: string) => `/calendar?vista=semana&dia=${day}${brandId ? `&marca=${brandId}` : ''}`

  return (
    <div className="px-1 pb-2">
      <div className="flex items-center justify-between px-2 pb-1.5">
        <p className="text-group text-fg">{monthTitle(view.year, view.month)}</p>
        <div className="flex gap-0.5">
          <button type="button" onClick={() => step(-1)} aria-label="Mes anterior" title="Mes anterior" className={ARROW}><ChevronLeft className="size-3.5" aria-hidden /></button>
          <button type="button" onClick={() => step(1)} aria-label="Mes siguiente" title="Mes siguiente" className={ARROW}><ChevronRight className="size-3.5" aria-hidden /></button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center">
        {WEEKDAYS.map((d, i) => <span key={i} className="eyebrow py-1">{d}</span>)}
        {monthCells(view.year, view.month).map((c) => {
          const isToday = c.key === today
          return (
            <Link
              key={c.key}
              href={hrefOf(c.key)}
              aria-label={marked.has(c.key) ? `${c.key}, con publicaciones` : c.key}
              className="group flex h-[30px] flex-col items-center gap-px"
            >
              <span
                className={cn(
                  'grid size-6 place-items-center rounded-full text-meta tabular-nums',
                  isToday ? 'bg-pink font-semibold text-white' : c.inMonth ? 'text-fg-2 group-hover:bg-line/60 group-hover:text-fg' : 'text-muted/60 group-hover:bg-line/60',
                )}
              >
                {c.day}
              </span>
              <span className={cn('size-1 rounded-full', marked.has(c.key) && 'bg-yellow')} aria-hidden />
            </Link>
          )
        })}
      </div>
    </div>
  )
}
