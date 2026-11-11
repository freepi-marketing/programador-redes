import { BrandDot, Card } from '@/components/ui'
import { formatBytes } from '@/lib/media/format'
import { FREE_BYTES, usageLevel } from '@/lib/media/usage'
import { cn } from '@/lib/ui/cn'
import { TONE_CLASS } from '@/lib/ui/tone'

const BAR = { success: 'bg-success-text', active: 'bg-active-text', danger: 'bg-danger-text' } as const

export function StorageUsage({ rows }: { rows: { name: string; color: string; bytes: number; files: number }[] }) {
  const total = rows.reduce((sum, r) => sum + r.bytes, 0)
  const level = usageLevel(total)
  return (
    <Card className="space-y-3 rounded-[22px] p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="eyebrow">Espacio usado</p>
        <p className="text-body text-fg"><span className="text-group">{formatBytes(total)}</span> <span className="text-muted">de {formatBytes(FREE_BYTES)} gratis</span></p>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-line" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={level.percent} aria-label="Espacio usado del límite gratis">
        <div className={cn('h-full rounded-full', BAR[level.tone as keyof typeof BAR])} style={{ width: `${Math.max(level.percent, total ? 1 : 0)}%` }} />
      </div>
      <p className={cn('inline-block rounded-ctrl px-2 py-0.5 text-meta', TONE_CLASS[level.tone])}>{level.note}</p>
      {rows.some((r) => r.bytes) && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {rows.filter((r) => r.bytes).map((r) => (
            <li key={r.name} className="flex items-center gap-1.5 text-meta text-fg-2">
              <BrandDot color={r.color} />
              {r.name} · {formatBytes(r.bytes)} · {r.files} {r.files === 1 ? 'archivo' : 'archivos'}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
