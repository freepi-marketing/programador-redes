'use client'

import { useEffect, useState } from 'react'
import { longDate } from '@/lib/ui/day'

/** La fecha de hoy con la hora del navegador (se calcula al montar para no chocar con el servidor). */
export function TodayDate() {
  const [now, setNow] = useState<Date | null>(null)

  useEffect(() => {
    setNow(new Date())
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  return <span className="inline-block min-h-[1lh] min-w-40">{now ? longDate(now) : ''}</span>
}
