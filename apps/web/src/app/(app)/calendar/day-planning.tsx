import Link from 'next/link'
import { Megaphone } from 'lucide-react'
import { mxn } from '@/lib/planning/constants'
import type { PlanningCalendar } from '@/lib/planning/queries'
import { dayKeyInTz, timeInTz } from '@/lib/time'
import { cn } from '@/lib/ui/cn'
import { KIND_ICON } from '../planning/activity-modal'

/** Campañas (barra), actividades y anuncios de un día de la cuadrícula. */
export function DayPlanning({ day, rowStart, planning, baseHref }: { day: string; rowStart: boolean; planning: PlanningCalendar; baseHref: string }) {
  const bars = planning.campaigns.filter((c) => c.startsOn <= day && day <= c.endsOn)
  const activities = planning.activities
    .filter((a) => dayKeyInTz(a.startsAt, a.tz) === day)
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.startsAt.localeCompare(b.startsAt))
  const ads = planning.ads.filter((a) => a.startsOn === day)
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
            className="flex items-center gap-1 rounded-ctrl border border-line bg-bg px-1.5 py-1 text-meta text-fg-2 hover:border-line-strong"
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
          title={a.name}
          className="flex items-center gap-1 rounded-ctrl border border-line bg-bg px-1.5 py-1 text-meta text-fg-2 hover:border-line-strong"
        >
          <Megaphone className="size-3 shrink-0 text-active-text" aria-hidden />
          <span className="truncate">{a.name}</span>
          <span className="ml-auto shrink-0 font-mono text-fg">{mxn(a.budgetMxn)}{a.budgetType === 'daily' ? '/d' : ''}</span>
        </Link>
      ))}
    </>
  )
}
