import Link from 'next/link'
import type { MetaQuotaSnapshot } from '@/lib/posts/days'
import { TEAM_TZ } from '@/lib/time'
import { cn } from '@/lib/ui/cn'

const fmtTime = (iso: string) =>
  new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: TEAM_TZ }).format(new Date(iso))

/** Cuota en vivo de la Meta App (X-App-Usage) y cola de DMs, al fondo del menú junto a Espacio. */
export function MetaQuotaMeter({ quota, compact }: { quota: MetaQuotaSnapshot; compact?: boolean }) {
  const paused = Boolean(quota.pausedUntil && Date.parse(quota.pausedUntil) > Date.now())
  const pct = paused ? Math.max(quota.peakPct, 100) : quota.peakPct
  const color = paused || pct >= 85 ? 'bg-danger-text' : pct >= 60 ? 'bg-yellow' : 'bg-success-text'
  const detail = [
    `Cuota Meta: ${quota.peakPct}% (llamadas ${quota.callCount}% · CPU ${quota.totalCpuTime}% · tiempo ${quota.totalTime}%)`,
    paused && quota.pausedUntil ? `Pausada hasta ${fmtTime(quota.pausedUntil)}` : null,
    quota.queuedDms > 0 ? `${quota.queuedDms} DMs en cola` : null,
  ].filter(Boolean).join(' · ')

  if (compact) {
    return (
      <Link href="/conexiones" title={detail} aria-label={detail} className="grid size-10 place-items-center rounded-ctrl hover:bg-line/40">
        <span className={cn('size-2 rounded-full', color)} aria-hidden />
      </Link>
    )
  }

  return (
    <Link href="/conexiones" title={detail} className="block rounded-chip border border-line bg-surface-2 p-2.5 hover:border-line-strong">
      <div className="flex items-baseline justify-between gap-2">
        <p className="eyebrow">Cuota Meta</p>
        <p className="text-meta text-muted">
          {paused && quota.pausedUntil ? (
            <span className="font-semibold text-danger-text">Pausa {fmtTime(quota.pausedUntil)}</span>
          ) : (
            <><span className="font-semibold text-fg">{quota.peakPct}%</span> usado</>
          )}
        </p>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-line" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Uso de cuota de Meta">
        <div className={cn('h-full rounded-full transition-all', color)} style={{ width: `${Math.max(pct, pct > 0 ? 2 : 0)}%` }} />
      </div>
      {quota.queuedDms > 0 && (
        <p className="mt-1.5 text-badge text-muted">
          {quota.queuedDms} {quota.queuedDms === 1 ? 'DM en cola' : 'DMs en cola'}
        </p>
      )}
    </Link>
  )
}
