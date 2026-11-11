'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { CalendarClock, Plus } from 'lucide-react'
import { Badge, ButtonLink, EmptyState } from '@/components/ui'
import { NetworkIcon } from '@/components/ui/network-icon'
import { NETWORK_LABEL } from '@/lib/posts/formats'
import type { Network } from '@programador/publishers/rules'
import { STATUS_LABEL, STATUS_TONE, type TargetStatus } from '@/lib/posts/status'
import { dayKeyInTz, timeInTz } from '@/lib/time'
import { localDayKey } from '@/lib/ui/day'
import { timelineRange, topPercent } from '@/lib/ui/timeline'

export interface TimelineEntry {
  kind: 'post' | 'activity'
  key: string
  startsAt: string
  title: string
  color: string
  href: string
  /** Zona de la marca (o del equipo): para el día de las actividades de todo el día. */
  tz: string
  allDay: boolean
  targets: { network: Network; status: TargetStatus; accountName: string }[]
}

const HEIGHT = 720
const ITEM_PX = 44
const pad = (n: number) => String(n).padStart(2, '0')
const minuteOf = (d: Date) => d.getHours() * 60 + d.getMinutes()
const hhmm = (min: number) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`

/** Agenda del día del navegador en línea de tiempo vertical, con la línea de "ahora". */
export function DayTimeline({ entries, newPostHref }: { entries: TimelineEntry[]; newPostHref: string }) {
  const [now, setNow] = useState<Date | null>(null)

  useEffect(() => {
    setNow(new Date())
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  // Antes de montar no se sabe el día del navegador: se guarda el espacio.
  if (!now) return <div className="rounded-[22px] border border-line bg-surface" style={{ height: HEIGHT }} aria-hidden />

  const today = localDayKey(now)
  const allDay = entries.filter((e) => e.allDay && dayKeyInTz(e.startsAt, e.tz) === today)
  const timed = entries
    .filter((e) => !e.allDay && localDayKey(new Date(e.startsAt)) === today)
    .map((e) => ({ ...e, min: minuteOf(new Date(e.startsAt)) }))
    .sort((a, b) => a.min - b.min)

  if (!allDay.length && !timed.length) {
    return (
      <EmptyState
        title="Hoy no hay nada programado"
        body="Lo que programes para hoy aparece aquí, con tu hora."
        action={<ButtonLink href={newPostHref} variant="primary" scroll={false}><Plus aria-hidden />Nueva publicación</ButtonLink>}
      />
    )
  }

  const nowMin = minuteOf(now)
  const range = timelineRange(timed.map((e) => e.min))
  const showNow = nowMin >= range.startMin && nowMin <= range.endMin
  const hours = Array.from({ length: (range.endMin - range.startMin) / 60 + 1 }, (_, i) => range.startMin + i * 60)

  // Carriles: si dos elementos se enciman, el segundo va a un lado.
  const pxOf = (min: number) => (topPercent(min, range) / 100) * HEIGHT
  const laneEnds: number[] = []
  const placed = timed.map((e) => {
    const top = pxOf(e.min)
    let lane = laneEnds.findIndex((end) => end <= top)
    if (lane === -1) lane = laneEnds.length
    laneEnds[lane] = top + ITEM_PX
    return { ...e, top, lane }
  })
  const lanes = Math.max(1, laneEnds.length)

  return (
    <div className="space-y-2">
      {allDay.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {allDay.map((e) => (
            <li key={e.key}>
              <Link href={e.href} className="flex items-center gap-1.5 rounded-ctrl border border-line bg-surface-2 px-2 py-1 text-meta text-fg-2 hover:border-line-strong">
                <CalendarClock className="size-3.5 shrink-0" style={{ color: e.color }} aria-hidden />
                <span className="eyebrow">Todo el día</span>
                <span className="truncate text-fg">{e.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="rounded-[22px] border border-line bg-surface px-4 py-5">
        <div className="relative ml-12" style={{ height: HEIGHT }}>
          {hours.map((h) => (
            <div key={h} className="absolute inset-x-0 border-t border-line" style={{ top: `${topPercent(h, range)}%` }}>
              <span className="eyebrow absolute -left-12 -translate-y-1/2">{hhmm(h)}</span>
            </div>
          ))}

          {placed.map((e) => (
            <Link
              key={e.key}
              href={e.href}
              scroll={false}
              title={e.kind === 'post' ? `${e.title} · ${timeInTz(e.startsAt, e.tz)} hora de la marca` : e.title}
              className="absolute z-10 flex items-center gap-2 overflow-hidden rounded-ctrl border border-line bg-surface-2 pl-3 pr-2 hover:border-line-strong"
              style={{ top: e.top, height: ITEM_PX - 4, left: `calc(${(e.lane / lanes) * 100}% + 8px)`, width: `calc(${100 / lanes}% - 12px)` }}
            >
              <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: e.color }} />
              {e.kind === 'activity' && <CalendarClock className="size-3.5 shrink-0" style={{ color: e.color }} aria-hidden />}
              <span className="font-mono text-meta text-fg">{hhmm(e.min)}</span>
              <span className="min-w-0 flex-1 truncate text-meta text-fg-2">{e.title}</span>
              {e.targets.length > 0 && (
                <span className="sr-only shrink-0 gap-0.5 sm:not-sr-only sm:flex">
                  {e.targets.map((t, i) => (
                    <Badge key={i} size="xs" tone={STATUS_TONE[t.status]} title={`${t.accountName}: ${STATUS_LABEL[t.status]}`}>
                      <NetworkIcon network={t.network} className="size-3.5" />
                      <span className="sr-only">{NETWORK_LABEL[t.network]}: {STATUS_LABEL[t.status]}</span>
                    </Badge>
                  ))}
                </span>
              )}
            </Link>
          ))}

          {showNow && (
            <div className="pointer-events-none absolute inset-x-0 z-20 -translate-y-1/2" style={{ top: `${topPercent(nowMin, range)}%` }} aria-label={`Ahora, ${hhmm(nowMin)}`}>
              <div className="relative h-0.5 bg-pink">
                <span className="absolute -left-1 top-1/2 size-2.5 -translate-y-1/2 rounded-full bg-pink" />
              </div>
              <span className="absolute -left-12 top-1/2 -translate-y-1/2 rounded-badge bg-pink-strong px-1 font-mono text-badge text-white">{hhmm(nowMin)}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
