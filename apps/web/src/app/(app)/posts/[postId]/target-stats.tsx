import type { TargetStats as Stats } from '@/lib/stats/queries'
import { formatCount, formatPercent, formatWatchTime, parseRetention, timeAgo } from '@/lib/stats/summary'
import { RetentionChart } from './retention-chart'

export function TargetStats({ stats, now }: { stats: Stats; now: number }) {
  const numbers = [
    ['Vistas', formatCount(stats.views)],
    ['Alcance', formatCount(stats.reach)],
    ['Me gusta', formatCount(stats.likes)],
    ['Comentarios', formatCount(stats.comments)],
    ['Guardados', formatCount(stats.saves)],
    ['Compartidos', formatCount(stats.shares)],
    ['Clics', formatCount(stats.clicks)],
    ['Tiempo promedio', formatWatchTime(stats.avg_watch_ms)],
    ['Vista completa', formatPercent(stats.completion_rate)],
  ]
  const curve = parseRetention(stats.retention)
  return (
    <div className="space-y-3 border-t border-line pt-2.5">
      <p className="text-meta text-muted">Estadísticas · actualizado {timeAgo(stats.synced_at, now)}</p>
      <dl className="grid grid-cols-3 gap-x-3 gap-y-2 sm:grid-cols-5 lg:grid-cols-9">
        {numbers.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="truncate text-meta text-muted">{label}</dt>
            <dd className="text-group text-fg">{value}</dd>
          </div>
        ))}
      </dl>
      {curve && <RetentionChart curve={curve} />}
    </div>
  )
}
