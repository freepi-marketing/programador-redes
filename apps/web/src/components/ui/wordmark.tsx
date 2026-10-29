'use client'

import { useId } from 'react'
import { Send } from 'lucide-react'

/** "planner" en minúsculas, trazado como con pluma: rosa con brillos blancos (oscuro) o rosa pálido (claro). */
export function Wordmark({ compact }: { compact?: boolean }) {
  const id = `wm-${useId().replace(/:/g, '')}`
  return (
    <span className="flex items-center gap-2">
      <span className="grid size-8 shrink-0 place-items-center rounded-ctrl bg-[linear-gradient(160deg,#FFD6EA,#F04DA1_65%,#C2287A)] text-white shadow-[inset_0_-2px_0_rgba(0,0,0,.18),inset_0_2px_0_rgba(255,255,255,.45)]">
        <Send className="size-4" aria-hidden />
      </span>
      {!compact && (
        <svg viewBox="12 4 124 62" className="h-11 w-auto overflow-visible" role="img" aria-label="Planner">
          <defs>
            <linearGradient id={id} x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" style={{ stopColor: 'var(--wm-1)' }} />
              <stop offset=".3" style={{ stopColor: 'var(--wm-2)' }} />
              <stop offset=".55" style={{ stopColor: 'var(--wm-3)' }} />
              <stop offset=".8" style={{ stopColor: 'var(--wm-4)' }} />
              <stop offset="1" style={{ stopColor: 'var(--wm-5)' }} />
            </linearGradient>
          </defs>
          <text x="75" y="42" textAnchor="middle" fill={`url(#${id})`} stroke={`url(#${id})`} className="wordmark-text">planner</text>
        </svg>
      )}
    </span>
  )
}
