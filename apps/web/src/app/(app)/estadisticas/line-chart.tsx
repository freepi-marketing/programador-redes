'use client'

import { useId, useState } from 'react'
import { smoothPath } from '@/lib/stats/path'

export interface LinePoint { x: number; y: number; label: string }

const TOP = 10
const BOTTOM = 90
const LEFT = 2
const RIGHT = 98

/** Línea curva spline con degradado rosa Freeleads, halo activo y tooltip flotante tipo píldora. */
export function LineChart({ points, yMin, yMax, yMinLabel, yMaxLabel, xStart, xEnd, summary, heightClass = 'h-32' }: {
  points: LinePoint[]
  yMin: number
  yMax: number
  yMinLabel: string
  yMaxLabel: string
  xStart: string
  xEnd: string
  summary: string
  heightClass?: string
}) {
  const gradient = useId()
  const [active, setActive] = useState<number | null>(null)
  if (!points.length) return null
  const x0 = points[0].x
  const xSpan = points[points.length - 1].x - x0 || 1
  const ySpan = yMax - yMin || 1
  const xOf = (p: LinePoint) => LEFT + ((p.x - x0) / xSpan) * (RIGHT - LEFT)
  const yOf = (p: LinePoint) => (yMax === yMin ? 50 : BOTTOM - ((p.y - yMin) / ySpan) * (BOTTOM - TOP))
  const coords = points.map((p): [number, number] => [xOf(p), yOf(p)])
  const line = smoothPath(coords)
  const firstX = coords[0][0]
  const lastX = coords[coords.length - 1][0]
  const last = points[points.length - 1]
  const shown = active === null ? null : points[active]

  function onPointer(event: React.PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const percent = ((event.clientX - box.left) / box.width) * 100
    let nearest = 0
    points.forEach((p, i) => { if (Math.abs(xOf(p) - percent) < Math.abs(xOf(points[nearest]) - percent)) nearest = i })
    setActive(nearest)
  }

  return (
    <figure className="m-0 flex gap-2.5">
      <div aria-hidden className={`relative w-10 shrink-0 font-mono text-[10px] text-muted ${heightClass}`}>
        <span className="absolute right-0 -translate-y-1/2" style={{ top: `${TOP}%` }}>{yMaxLabel}</span>
        <span className="absolute right-0 -translate-y-1/2" style={{ top: `${BOTTOM}%` }}>{yMinLabel}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div
          role="img"
          aria-label={summary}
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          onPointerLeave={() => setActive(null)}
          className={`relative touch-pan-y ${heightClass}`}
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden className="absolute inset-0 size-full overflow-visible">
            <defs>
              <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--fl-pink)" stopOpacity=".28" />
                <stop offset="100%" stopColor="var(--fl-pink)" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[TOP, (TOP + BOTTOM) / 2, BOTTOM].map((y) => (
              <line key={y} x1="0" x2="100" y1={y} y2={y} stroke="var(--border)" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
            ))}
            <path d={`${line} L${lastX},${BOTTOM} L${firstX},${BOTTOM} Z`} fill={`url(#${gradient})`} />
            <path
              d={line}
              fill="none"
              stroke="var(--fl-pink)"
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {shown && (
            <span
              aria-hidden
              className="absolute inset-y-0 border-l border-dashed border-pink/60"
              style={{ left: `${xOf(shown)}%` }}
            />
          )}
          <span
            aria-hidden
            className="absolute size-6 -translate-x-1/2 -translate-y-1/2 rounded-full bg-pink/20"
            style={{ left: `${xOf(shown ?? last)}%`, top: `${yOf(shown ?? last)}%` }}
          />
          <span
            aria-hidden
            className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-[2.5px] border-surface bg-pink shadow-sm"
            style={{ left: `${xOf(shown ?? last)}%`, top: `${yOf(shown ?? last)}%` }}
          />
          {shown && (
            <span
              aria-hidden
              className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-full bg-fg px-3 py-1 text-meta font-medium text-bg shadow-pop"
              style={xOf(shown) > 50 ? { right: `${100 - xOf(shown) + 3}%` } : { left: `${xOf(shown) + 3}%` }}
            >
              {shown.label}
            </span>
          )}
        </div>
        <div aria-hidden className="mt-1.5 flex justify-between font-mono text-[10px] text-muted">
          <span>{xStart}</span>
          <span>{xEnd}</span>
        </div>
      </div>
    </figure>
  )
}
