import { ArrowDown, ArrowUp } from 'lucide-react'
import { formatCount } from '@/lib/stats/summary'
import { cn } from '@/lib/ui/cn'
import { smoothPath } from '@/lib/stats/path'

/** Color de cada red en barras y puntos (el texto nunca lo usa). */
export const NETWORK_COLOR: Record<string, string> = { instagram: '#FF5FA8', facebook: '#5B9BFF', tiktok: '#14F1C9', youtube: '#FF6B6B', linkedin: '#0A66C2' }

/** Tarjeta de la página: Bento muy redondeada y con profundidad real en claro y oscuro. */
export function Panel({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return <section className={cn('min-w-0 rounded-[26px] border border-line bg-surface p-5 shadow-[var(--card-shadow)]', className)} {...props} />
}

export function PanelTitle({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <h2 className="font-display text-[13px] font-semibold text-fg">{children}</h2>
      {aside && <div className="text-meta text-muted">{aside}</div>}
    </div>
  )
}

/** Cambio contra el periodo anterior. Sin dato, no se muestra nada. */
export function Delta({ percent, className }: { percent: number | null; className?: string }) {
  if (percent === null) return null
  const flat = percent === 0
  const up = percent > 0
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-medium tabular-nums', flat ? 'bg-surface-2 text-fg-2' : up ? 'bg-success-soft text-success-text' : 'bg-danger-soft text-danger-text', className)}>
      {!flat && (up ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />)}
      {flat ? 'igual' : `${Math.abs(percent)} %`}
      <span className="sr-only"> contra el periodo anterior</span>
    </span>
  )
}

/** Mini tendencia sin ejes. `fill` agrega el área debajo. */
export function Sparkline({ values, color = 'var(--success-text)', fill = false, className }: { values: number[]; color?: string; fill?: boolean; className?: string }) {
  if (values.length < 2) return null
  const lo = Math.min(...values)
  const span = Math.max(...values) - lo || 1
  const points = values.map((v, i): [number, number] => [(i / (values.length - 1)) * 100, 27 - ((v - lo) / span) * 24])
  const line = smoothPath(points)
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden className={className}>
      {fill && <path d={`${line} L100,30 L0,30 Z`} fill={color} opacity=".14" />}
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export function Kpi({ label, value, percent, trend }: { label: string; value: number | null; percent: number | null; trend: number[] }) {
  return (
    <Panel className="p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[12.5px] font-normal text-muted">{label}</h2>
        <Delta percent={percent} />
      </div>
      <div className="mt-3 flex items-end justify-between gap-2">
        <p className="font-display min-w-0 truncate text-[20px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-fg xl:text-[22px]">{formatCount(value)}</p>
        <Sparkline values={trend} fill color={percent !== null && percent < 0 ? 'var(--danger-text)' : percent !== null && percent > 0 ? 'var(--success-text)' : 'var(--fl-pink)'} className="h-8 min-w-0 shrink-0 w-16 sm:w-20" />
      </div>
    </Panel>
  )
}
