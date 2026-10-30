import { formatPercent, retentionSummary, type RetentionPoint } from '@/lib/stats/summary'
import { LineChart } from '../../estadisticas/line-chart'

/** Porcentaje que sigue viendo el video en cada segundo. */
export function RetentionChart({ curve }: { curve: RetentionPoint[] }) {
  const summary = retentionSummary(curve)
  const top = Math.max(1, ...curve.map((p) => p.share))
  return (
    <div className="space-y-1.5">
      <p className="eyebrow">Retención del video</p>
      <LineChart
        points={curve.map((p) => ({ x: p.sec, y: p.share, label: `Segundo ${p.sec} · ${formatPercent(p.share)}` }))}
        yMin={0}
        yMax={top}
        yMinLabel="0%"
        yMaxLabel={formatPercent(top)}
        xStart={`${curve[0].sec} s`}
        xEnd={`${curve[curve.length - 1].sec} s`}
        summary={`Curva de retención. ${summary}`}
        heightClass="h-32"
      />
      <p className="text-meta text-muted">{summary}</p>
    </div>
  )
}
