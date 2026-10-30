'use client'

import { useState } from 'react'

export interface LinePoint { x: number; y: number; label: string }

// La línea vive entre estos porcentajes para que el trazo y el punto final no se corten.
const TOP = 8
const BOTTOM = 92
const LEFT = 2
const RIGHT = 98

/** Línea de una sola serie con cursor y detalle al pasar el dedo o el mouse. */
export function LineChart({ points, yMin, yMax, yMinLabel, yMaxLabel, xStart, xEnd, summary, heightClass = 'h-28' }: {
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
  const [active, setActive] = useState<number | null>(null)
  const x0 = points[0].x
  const xSpan = points[points.length - 1].x - x0 || 1
  const ySpan = yMax - yMin || 1
  const xOf = (p: LinePoint) => LEFT + ((p.x - x0) / xSpan) * (RIGHT - LEFT)
  // Serie plana: al centro, no pegada al piso.
  const yOf = (p: LinePoint) => (yMax === yMin ? 50 : BOTTOM - ((p.y - yMin) / ySpan) * (BOTTOM - TOP))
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
    <figure className="m-0 flex gap-2">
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
            {[TOP, BOTTOM].map((y) => (
              <line key={y} x1="0" x2="100" y1={y} y2={y} stroke="var(--border)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            ))}
            <polyline
              points={points.map((p) => `${xOf(p)},${yOf(p)}`).join(' ')}
              fill="none"
              stroke="var(--fl-pink)"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {shown && <span aria-hidden className="absolute inset-y-0 w-px bg-line-strong" style={{ left: `${xOf(shown)}%` }} />}
          <span
            aria-hidden
            className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-pink"
            style={{ left: `${xOf(shown ?? last)}%`, top: `${yOf(shown ?? last)}%` }}
          />
          {shown && (
            <span
              aria-hidden
              className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-ctrl border border-line bg-glass-dense px-2 py-1 text-meta text-fg shadow-pop"
              style={xOf(shown) > 50 ? { right: `${100 - xOf(shown) + 2}%` } : { left: `${xOf(shown) + 2}%` }}
            >
              {shown.label}
            </span>
          )}
        </div>
        <div aria-hidden className="mt-1 flex justify-between font-mono text-[10px] text-muted">
          <span>{xStart}</span>
          <span>{xEnd}</span>
        </div>
      </div>
    </figure>
  )
}
