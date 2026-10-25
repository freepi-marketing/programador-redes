'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { NETWORK_LABEL } from '@/lib/posts/formats'
import { STATUS_CLASS, STATUS_LABEL } from '@/lib/posts/status'
import type { CalendarItem } from '@/lib/posts/queries'
import { dayKeyInTz, timeInTz } from '@/lib/time'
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
    <div className="space-y-2">
      {error && <p className="rounded-md bg-red-50 p-2 text-sm text-red-700">{error}</p>}
      <div className={`grid grid-cols-7 gap-px overflow-hidden rounded-lg border bg-gray-200 ${pending ? 'opacity-60' : ''}`}>
        {WEEKDAYS.map((d) => <div key={d} className="bg-gray-50 p-1 text-center text-xs font-medium text-gray-600">{d}</div>)}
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
              className={`min-h-28 space-y-1 bg-white p-1 ${outside ? 'bg-gray-50 text-gray-400' : ''} ${currentMonth === null ? 'min-h-72' : ''}`}
            >
              <div className="flex items-center justify-between">
                <span className={`text-xs ${day === today ? 'rounded-full bg-black px-1.5 text-white' : ''}`}>{Number(day.slice(8))}</span>
                {newPostBrandId && !past && (
                  <Link href={`/brands/${newPostBrandId}/posts/new?dia=${day}`} className="text-xs text-gray-400 hover:text-black" title="Nueva publicación">+</Link>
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
                    className="block rounded border-l-4 bg-gray-50 px-1 py-0.5 text-xs hover:bg-gray-100"
                    style={{ borderLeftColor: item.brand.color }}
                    title={item.caption}
                  >
                    <div className="flex items-center gap-1">
                      <span className="font-medium">{timeInTz(item.scheduledAt, item.brand.timezone)}</span>
                      <span className="truncate text-gray-600">{item.caption || item.brand.name}</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-0.5">
                      {item.targets.map((t, i) => (
                        <span key={i} className={`rounded px-1 ${STATUS_CLASS[t.status]}`} title={`${t.accountName}: ${STATUS_LABEL[t.status]}`}>
                          {NETWORK_LABEL[t.network].slice(0, 2)}
                        </span>
                      ))}
                    </div>
                  </Link>
                )
              })}
            </div>
          )
        })}
      </div>
      <p className="text-xs text-gray-500">Arrastra una publicación a otro día para moverla (conserva la hora). Cada publicación se muestra en la zona horaria de su marca.</p>
    </div>
  )
}
