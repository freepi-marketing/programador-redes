'use client'

import { useId, useState } from 'react'
import { smoothPath } from '@/lib/stats/path'

export interface TrendPoint { value: number; label: string }

const TOP = 10
const BOTTOM = 90

/** Área con la tendencia del periodo; al pasar el mouse o el dedo muestra el día. Usa el color de `--brand`. */
export function TrendChart({ points, xLabels, summary, heightClass = 'h-44' }: {
  points: TrendPoint[]
  /** Etiquetas del eje: [posición 0–1, texto]. */
  xLabels: [number, string][]
  summary: string
  heightClass?: string
}) {
  const gradient = useId()
  const [active, setActive] = useState<number | null>(null)
  const max = Math.max(...points.map((p) => p.value), 1)
  const xOf = (i: number) => (points.length === 1 ? 50 : (i / (points.length - 1)) * 100)
  const yOf = (v: number) => BOTTOM - (v / max) * (BOTTOM - TOP)
  const coords = points.map((p, i): [number, number] => [xOf(i), yOf(p.value)])
  const line = smoothPath(coords)
  const peak = points.findIndex((p) => p.value === max)
  const shown = active ?? (max > 0 ? peak : null)

  function onPointer(event: React.PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width))
    setActive(Math.round(ratio * (points.length - 1)))
  }

  return (
    <figure className="m-0">
      <div
        role="img"
        aria-label={summary}
        onPointerMove={onPointer}
        onPointerDown={onPointer}
        onPointerLeave={() => setActive(null)}
        className={`relative touch-pan-y ${heightClass}`}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden className="absolute inset-0 size-full">
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--brand)" stopOpacity=".38" />
              <stop offset="1" stopColor="var(--brand)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[TOP, (TOP + BOTTOM) / 2].map((y) => <line key={y} x1="0" x2="100" y1={y} y2={y} stroke="var(--border)" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
          <path d={`${line} L100,100 L0,100 Z`} fill={`url(#${gradient})`} />
          <path d={line} fill="none" stroke="var(--brand)" strokeWidth="2.5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {shown !== null && (
          <>
            {active !== null && <span aria-hidden className="absolute inset-y-0 w-px bg-line-strong" style={{ left: `${xOf(shown)}%` }} />}
            <span
              aria-hidden
              className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] bg-white"
              style={{ left: `${xOf(shown)}%`, top: `${yOf(points[shown].value)}%`, borderColor: 'var(--brand)' }}
            />
            <span
              aria-hidden
              className="pointer-events-none absolute z-10 -translate-y-1/2 whitespace-nowrap rounded-ctrl border border-line bg-glass-dense px-2 py-1 font-mono text-meta text-fg shadow-pop"
              style={{ top: `${Math.max(12, yOf(points[shown].value))}%`, ...(xOf(shown) > 45 ? { right: `calc(${100 - xOf(shown)}% + 12px)` } : { left: `calc(${xOf(shown)}% + 12px)` }) }}
            >
              {points[shown].label}
            </span>
          </>
        )}
      </div>
      <div aria-hidden className="relative mt-1 h-4 font-mono text-[10px] text-muted">
        {xLabels.map(([at, text]) => (
          <span key={text} className="absolute" style={at <= 0 ? { left: 0 } : at >= 1 ? { right: 0 } : { left: `${at * 100}%`, transform: 'translateX(-50%)' }}>{text}</span>
        ))}
      </div>
    </figure>
  )
}
