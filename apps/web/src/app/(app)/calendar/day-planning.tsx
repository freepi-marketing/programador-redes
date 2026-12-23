import Link from 'next/link'
import { Megaphone } from 'lucide-react'
import { mxn } from '@/lib/planning/constants'
import type { PlanningCalendar } from '@/lib/planning/queries'
import { dayKeyInTz, timeInTz } from '@/lib/time'
import { cn } from '@/lib/ui/cn'
import { KIND_ICON } from '../planning/activity-modal'

/** Lo de un día: campañas y anuncios activos ese día, y actividades del día. */
export function planningOf(day: string, planning: PlanningCalendar) {
  return {
    bars: planning.campaigns.filter((c) => c.startsOn <= day && day <= c.endsOn),
    activities: planning.activities
      .filter((a) => dayKeyInTz(a.startsAt, a.tz) === day)
      .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.startsAt.localeCompare(b.startsAt)),
    ads: planning.ads
      .filter((a) => (a.endsOn ? a.startsOn <= day && day <= a.endsOn : a.status === 'active' ? a.startsOn <= day : a.startsOn === day))
      .sort((a, b) => a.startsOn.localeCompare(b.startsOn) || a.name.localeCompare(b.name)),
  }
}

/** Campañas (barra), actividades y anuncios de un día. `max` limita actividades y anuncios (las barras siempre van). */
export function DayPlanning({ day, rowStart, planning, baseHref, max }: { day: string; rowStart: boolean; planning: PlanningCalendar; baseHref: string; max?: number }) {
  const all = planningOf(day, planning)
  const bars = all.bars
  const activities = max === undefined ? all.activities : all.activities.slice(0, max)
  const ads = max === undefined ? all.ads : all.ads.slice(0, Math.max(0, max - activities.length))
  if (!bars.length && !activities.length && !ads.length) return null

  return (
    <>
      {bars.map((c) => (
        <Link
          key={c.id}
          href={`${baseHref}&campana=${c.id}`}
          scroll={false}
          title={c.name}
          className={cn(
            'block truncate py-0.5 text-badge text-fg',
            c.startsOn === day ? 'ml-0 rounded-l-badge pl-1.5' : '-ml-1.5 pl-3',
            c.endsOn === day ? 'mr-0 rounded-r-badge' : '-mr-1.5',
          )}
          style={{ backgroundColor: `${c.color}2E`, boxShadow: c.startsOn === day ? `inset 3px 0 0 ${c.color}` : undefined }}
        >
          {c.startsOn === day || rowStart ? c.name : ' '}
        </Link>
      ))}
      {activities.map((a) => {
        const Icon = KIND_ICON[a.kind]
        return (
          <Link
            key={`${a.id}-${a.startsAt}`}
            href={`${baseHref}&actividad=${a.id}`}
            scroll={false}
            title={a.title}
            className="flex items-center gap-1 rounded-[9px] border border-line bg-bg px-2 py-1 text-meta text-fg-2 hover:border-line-strong"
          >
            <Icon className="size-3 shrink-0" style={{ color: a.color }} aria-hidden />
            {!a.allDay && <span className="font-mono text-fg">{timeInTz(a.startsAt, a.tz)}</span>}
            <span className="truncate">{a.title}</span>
          </Link>
        )
      })}
      {ads.map((a) => (
        <Link
          key={a.id}
          href={`${baseHref}&anuncio=${a.id}`}
          scroll={false}
          title={a.endsOn ? `${a.name} (${a.startsOn} → ${a.endsOn})` : a.name}
          className="flex items-center gap-1 rounded-[9px] border border-line bg-bg px-2 py-1 text-meta text-fg-2 hover:border-line-strong"
        >
          <Megaphone className="size-3 shrink-0 text-active-text" aria-hidden />
          <span className="truncate">{a.name}</span>
          <span className="ml-auto shrink-0 font-mono text-fg">{mxn(a.budgetMxn)}{a.budgetType === 'daily' ? '/d' : ''}</span>
        </Link>
      ))}
    </>
  )
}
