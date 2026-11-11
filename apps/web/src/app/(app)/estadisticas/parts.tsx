import { ArrowDown, ArrowUp } from 'lucide-react'
import { formatCount } from '@/lib/stats/summary'
import { cn } from '@/lib/ui/cn'
import { smoothPath } from '@/lib/stats/path'

/** Color de cada red en barras y puntos (el texto nunca lo usa). */
export const NETWORK_COLOR: Record<string, string> = { instagram: '#FF5FA8', facebook: '#5B9BFF', tiktok: '#2DD4BF', youtube: '#FF6B6B', linkedin: '#0A66C2' }

/** Tarjeta de la página: más redonda y con más aire que las filas del resto del panel. */
export function Panel({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return <section className={cn('min-w-0 rounded-[22px] border border-line bg-surface p-5', className)} {...props} />
}

export function PanelTitle({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <h2 className="text-[13.5px] font-medium text-fg-2">{children}</h2>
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
    <Panel className="p-4">
      <h2 className="text-[13.5px] font-medium text-fg-2">{label}</h2>
      <p className="mt-1.5 text-[30px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-fg">{formatCount(value)}</p>
      <div className="mt-2.5 flex h-7 items-center justify-between gap-2">
        <Delta percent={percent} />
        <Sparkline values={trend} color={percent !== null && percent < 0 ? 'var(--danger-text)' : 'var(--success-text)'} className="h-7 min-w-0 flex-1 max-w-24" />
      </div>
    </Panel>
  )
}
