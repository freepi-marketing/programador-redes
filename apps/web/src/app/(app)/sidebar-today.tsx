'use client'

import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { dayPhase, longDate } from '@/lib/ui/day'

/** Sol o luna y la fecha del día, con la hora del navegador. */
export function SidebarToday({ compact }: { compact?: boolean }) {
  const [now, setNow] = useState<Date | null>(null)

  useEffect(() => {
    setNow(new Date())
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  // Antes de montar no se sabe la hora del navegador: se guarda el espacio.
  if (!now) return <div className={compact ? 'size-10' : 'h-10'} aria-hidden />

  const date = longDate(now)
  const Icon = dayPhase(now.getHours()) === 'day' ? Sun : Moon
  const icon = <Icon className={dayPhase(now.getHours()) === 'day' ? 'size-4 shrink-0 text-yellow' : 'size-4 shrink-0 text-primary-text'} aria-hidden />

  if (compact) {
    return <div className="grid size-10 place-items-center" title={date}>{icon}<span className="sr-only">{date}</span></div>
  }
  return (
    <div className="flex h-10 items-center gap-2 px-3">
      {icon}
      <p className="truncate text-group text-fg">{date}</p>
    </div>
  )
}
