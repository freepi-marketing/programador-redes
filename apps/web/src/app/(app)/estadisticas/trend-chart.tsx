'use client'

import { useId, useState } from 'react'
import { smoothPath } from '@/lib/stats/path'
import { cn } from '@/lib/ui/cn'

export interface TrendPoint { value: number; label: string }

const TOP = 12
const BOTTOM = 90

/** Gráfica de tendencia interactiva con vista Curva (spline) o Barras (píldoras CSS sin deformación). Usa `--brand`. */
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
  if (!points.length) return null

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
    setActive(
      mode === 'bars'
        ? Math.min(points.length - 1, Math.floor(ratio * points.length))
        : Math.round(ratio * (points.length - 1)),
    )
  }

  const shownX = shown === null
    ? 50
    : mode === 'bars'
      ? ((shown + 0.5) / points.length) * 100
      : xOf(shown)
  const shownTop = shown === null ? 20 : Math.min(82, Math.max(14, yOf(points[shown].value) - 6))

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
                  style={{ left: `${shownX}%`, borderColor: 'var(--brand)' }}
                />
                <span
                  aria-hidden
                  className="absolute size-7 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-20"
                  style={{ left: `${shownX}%`, top: `${yOf(points[shown].value)}%`, backgroundColor: 'var(--brand)' }}
                />
                <span
                  aria-hidden
                  className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-surface shadow-sm"
                  style={{ left: `${shownX}%`, top: `${yOf(points[shown].value)}%`, backgroundColor: 'var(--brand)' }}
                />
              </>
            )}
          </>
        ) : (
          <div className="relative h-full">
            <div aria-hidden className="pointer-events-none absolute inset-x-0 top-[12%] border-t border-dashed border-line" />
            <div aria-hidden className="pointer-events-none absolute inset-x-0 top-[51%] border-t border-dashed border-line" />
            <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-[10%] border-t border-dashed border-line" />
            <div className={cn('absolute inset-x-0 top-[12%] bottom-[10%] flex items-stretch', points.length > 45 ? 'gap-0.5' : 'gap-1')}>
              {points.map((p, i) => {
                const pct = p.value > 0 ? Math.max(6, Math.round((p.value / max) * 100)) : 0
                const isHighlighted = shown === i || (shown === null && i === peak)
                return (
                  <div key={i} className="relative z-[1] flex h-full min-w-0 flex-1 items-end justify-center">
                    <span
                      aria-hidden
                      className="w-full max-w-[18px] rounded-full transition-all"
                      style={{
                        height: `${pct}%`,
                        minHeight: p.value > 0 ? '8px' : '4px',
                        backgroundColor: isHighlighted ? 'var(--brand)' : 'var(--text)',
                        opacity: isHighlighted ? 1 : p.value > 0 ? 0.24 : 0.14,
                      }}
                    />
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {shown !== null && (
          <span
            aria-hidden
            className="pointer-events-none absolute z-10 -translate-y-1/2 whitespace-nowrap rounded-full bg-fg px-3 py-1 font-mono text-[11px] font-medium text-bg shadow-pop"
            style={{
              top: `${shownTop}%`,
              ...(shownX > 48
                ? { right: `calc(${100 - shownX}% + 12px)` }
                : { left: `calc(${shownX}% + 12px)` }),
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
