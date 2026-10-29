import Link from 'next/link'
import { formatBytes } from '@/lib/media/format'
import { FREE_BYTES, usageLevel } from '@/lib/media/usage'
import { cn } from '@/lib/ui/cn'

const COLOR = { success: 'bg-success-text', active: 'bg-yellow', danger: 'bg-danger-text' } as const

/** Espacio usado de todas las marcas, al fondo del menú. */
export function StorageMeter({ bytes, compact }: { bytes: number; compact?: boolean }) {
  const level = usageLevel(bytes)
  const color = COLOR[level.tone as keyof typeof COLOR] ?? COLOR.success
  const label = `Espacio: ${formatBytes(bytes)} de ${formatBytes(FREE_BYTES)}`

  if (compact) {
    return (
      <Link href="/brands" title={label} aria-label={label} className="grid size-10 place-items-center rounded-ctrl hover:bg-line/40">
        <span className={cn('size-2 rounded-full', color)} aria-hidden />
      </Link>
    )
  }
  return (
    <Link href="/brands" title={level.note} className="block rounded-chip border border-line bg-surface-2 p-2.5 hover:border-line-strong">
      <div className="flex items-baseline justify-between gap-2">
        <p className="eyebrow">Espacio</p>
        <p className="text-meta text-muted"><span className="font-semibold text-fg">{formatBytes(bytes)}</span> de {formatBytes(FREE_BYTES)}</p>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-line" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={level.percent} aria-label="Espacio usado del límite gratis">
        <div className={cn('h-full rounded-full', color)} style={{ width: `${Math.max(level.percent, bytes ? 1 : 0)}%` }} />
      </div>
    </Link>
  )
}
