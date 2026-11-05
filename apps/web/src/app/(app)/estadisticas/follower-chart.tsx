import { NetworkIcon } from '@/components/ui/network-icon'
import { Card } from '@/components/ui'
import { followersDelta, followersSummary, formatCount, formatDay, formatDelta, type FollowerPoint } from '@/lib/stats/summary'
import type { Network } from '@programador/publishers/rules'
import { LineChart } from './line-chart'

/** Una curva por cuenta, cada una con su escala: 200 y 50,000 seguidores no se leen en el mismo eje. */
export function FollowerChart({ name, network, series }: { name: string; network: Network; series: FollowerPoint[] }) {
  const current = series.at(-1)?.followers ?? null
  const delta = followersDelta(series)
  const values = series.map((p) => p.followers)
  return (
    <Card className="space-y-2 px-3 py-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1.5 text-group text-fg">
          <NetworkIcon network={network} className="size-3.5 shrink-0 self-center text-fg-2" />
          <span className="truncate">{name}</span>
        </p>
        <p className="shrink-0 text-meta text-muted">
          <span className="font-mono text-group tabular-nums text-fg">{formatCount(current)}</span>
          {delta !== null && <> · {formatDelta(delta)}</>}
        </p>
      </div>
      {series.length < 2 ? (
        <p className="py-2 text-center text-body text-muted">La curva crece desde hoy</p>
      ) : (
        <LineChart
          points={series.map((p) => ({ x: Date.parse(p.day), y: p.followers, label: `${formatDay(p.day)} · ${formatCount(p.followers)}` }))}
          yMin={Math.min(...values)}
          yMax={Math.max(...values)}
          yMinLabel={compact(Math.min(...values))}
          yMaxLabel={compact(Math.max(...values))}
          xStart={formatDay(series[0].day)}
          xEnd={formatDay(series[series.length - 1].day)}
          summary={`${name}: ${followersSummary(series)}`}
        />
      )}
    </Card>
  )
}

const COMPACT = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const compact = (value: number) => COMPACT.format(value)
