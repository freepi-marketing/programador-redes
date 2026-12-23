'use client'

import { useId, useState } from 'react'
import { smoothPath } from '@/lib/stats/path'
import { cn } from '@/lib/ui/cn'

export interface TrendPoint { value: number; label: string }

const TOP = 12
const BOTTOM = 90

/** Gráfica de tendencia interactiva con vista Curva (spline) o Barras (píldoras con pico destacado). Usa `--brand`. */
export function TrendChart({ points, xLabels, summary, heightClass = 'h-48' }: {
  points: TrendPoint[]
  /** Etiquetas del eje: [posición 0–1, texto]. */
  xLabels: [number, string][]
  summary: string
  heightClass?: string
}) {
  const gradient = useId()
  const [mode, setMode] = useState<'spline' | 'bars'>('spline')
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

  // En barras, si hay muchos días agrupamos visualmente en máx. 18 barras píldora o mostramos todas compactas.
  const barSlot = points.length > 0 ? 100 / points.length : 100
  const barWidth = Math.min(5.2, Math.max(1.4, barSlot * 0.56))

  return (
    <figure className="m-0 space-y-2.5">
      <div className="flex justify-end">
        <div className="inline-flex rounded-full border border-line bg-surface-2 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setMode('spline')}
            className={cn(
              'cursor-pointer rounded-full px-2.5 py-0.5 transition',
              mode === 'spline' ? 'bg-surface font-medium text-fg shadow-xs' : 'text-muted hover:text-fg',
            )}
          >
            Curva
          </button>
          <button
            type="button"
            onClick={() => setMode('bars')}
            className={cn(
              'cursor-pointer rounded-full px-2.5 py-0.5 transition',
              mode === 'bars' ? 'bg-surface font-medium text-fg shadow-xs' : 'text-muted hover:text-fg',
            )}
          >
            Barras
          </button>
        </div>
      </div>

      <div
        role="img"
        aria-label={summary}
        onPointerMove={onPointer}
        onPointerDown={onPointer}
        onPointerLeave={() => setActive(null)}
        className={`relative touch-pan-y ${heightClass}`}
      >
        {mode === 'spline' ? (
          <>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden className="absolute inset-0 size-full overflow-visible">
              <defs>
                <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--brand)" stopOpacity=".34" />
                  <stop offset="100%" stopColor="var(--brand)" stopOpacity="0" />
                </linearGradient>
              </defs>
              {[TOP, (TOP + BOTTOM) / 2, BOTTOM].map((y) => (
                <line key={y} x1="0" x2="100" y1={y} y2={y} stroke="var(--border)" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
              ))}
              <path d={`${line} L100,${BOTTOM} L0,${BOTTOM} Z`} fill={`url(#${gradient})`} />
              <path d={line} fill="none" stroke="var(--brand)" strokeWidth="2.8" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </svg>
            {shown !== null && (
              <>
                <span
                  aria-hidden
                  className="absolute inset-y-0 border-l border-dashed opacity-55"
                  style={{ left: `${xOf(shown)}%`, borderColor: 'var(--brand)' }}
                />
                <span
                  aria-hidden
                  className="absolute size-7 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-20"
                  style={{ left: `${xOf(shown)}%`, top: `${yOf(points[shown].value)}%`, backgroundColor: 'var(--brand)' }}
                />
                <span
                  aria-hidden
                  className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-surface shadow-sm"
                  style={{ left: `${xOf(shown)}%`, top: `${yOf(points[shown].value)}%`, backgroundColor: 'var(--brand)' }}
                />
              </>
            )}
          </>
        ) : (
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden className="absolute inset-0 size-full">
            {[TOP, (TOP + BOTTOM) / 2, BOTTOM].map((y) => (
              <line key={y} x1="0" x2="100" y1={y} y2={y} stroke="var(--border)" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
            ))}
            {points.map((p, i) => {
              const h = Math.max(4, ((p.value / max) * (BOTTOM - TOP)))
              const cx = (i + 0.5) * barSlot
              const isHighlighted = shown === i || (shown === null && i === peak)
              return (
                <rect
                  key={i}
                  x={cx - barWidth / 2}
                  y={BOTTOM - h}
                  width={barWidth}
                  height={h}
                  rx={barWidth / 2}
                  fill={isHighlighted ? 'var(--brand)' : 'var(--text)'}
                  opacity={isHighlighted ? 1 : 0.22}
                />
              )
            })}
          </svg>
        )}

        {shown !== null && (
          <span
            aria-hidden
            className="pointer-events-none absolute z-10 -translate-y-1/2 whitespace-nowrap rounded-full bg-fg px-3 py-1 font-mono text-[11px] font-medium text-bg shadow-pop"
            style={{
              top: `${Math.max(12, yOf(points[shown].value) - 6)}%`,
              ...(xOf(shown) > 48
                ? { right: `calc(${100 - xOf(shown)}% + 12px)` }
                : { left: `calc(${xOf(shown)}% + 12px)` }),
            }}
          >
            {points[shown].label}
          </span>
        )}
      </div>

      <div aria-hidden className="relative h-4 font-mono text-[10px] text-muted">
        {xLabels.map(([at, text]) => (
          <span key={text} className="absolute" style={at <= 0 ? { left: 0 } : at >= 1 ? { right: 0 } : { left: `${at * 100}%`, transform: 'translateX(-50%)' }}>{text}</span>
        ))}
      </div>
    </figure>
  )
}
