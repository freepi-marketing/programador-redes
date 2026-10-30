'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { RefreshCw } from 'lucide-react'
import { Button, Card, Notice } from '@/components/ui'
import type { AdBudgetType, AdObjective } from '@/lib/planning/constants'
import type { AdResults } from '@/lib/planning/queries'
import { costPerResult, money, moneyOrDash, plannedToDate, RESULT_LABEL, resultFor, spendShare, timeAgo } from '@/lib/planning/results'
import { formatCount } from '@/lib/stats/summary'
import { requestInsightsSync } from './meta-actions'

const POLL_MS = 5_000
const POLL_LIMIT_MS = 2 * 60_000

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="space-y-0.5 p-3">
      <p className="eyebrow">{label}</p>
      <p className="text-stat text-fg">{value}</p>
      {hint && <p className="text-meta text-muted">{hint}</p>}
    </Card>
  )
}

export function AdResultsPanel({ adId, objective, budget, results, nowIso, today }: {
  adId: string
  objective: AdObjective
  budget: { budgetType: AdBudgetType; budget: number; startsOn: string; endsOn: string | null }
  results: AdResults
  nowIso: string
  /** Hoy en la zona de la marca. */
  today: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const now = new Date(nowIso)
  const notStarted = budget.startsOn > today
  const waiting = !notStarted && results.requestedAt !== null && (results.syncedAt === null || Date.parse(results.requestedAt) > Date.parse(results.syncedAt))
  const t = results.totals
  const planned = plannedToDate(budget, today)
  const pct = t ? spendShare(t.spend, planned, results.currency) : null
  const result = t ? resultFor(objective, t) : null
  const cpr = t ? costPerResult(t.spend, result) : null
  const days = results.daily
  const maxDay = Math.max(1, ...days.map((d) => d.spend ?? 0))

  // El worker atiende la petición en su siguiente vuelta: la ventana se refresca sola un rato.
  useEffect(() => {
    if (!waiting) return
    const poll = setInterval(() => router.refresh(), POLL_MS)
    const stop = setTimeout(() => clearInterval(poll), POLL_LIMIT_MS)
    return () => {
      clearInterval(poll)
      clearTimeout(stop)
    }
  }, [waiting, router])

  function refresh() {
    setError(null)
    start(async () => {
      const r = await requestInsightsSync(adId)
      if (r.error) setError(r.error)
      router.refresh()
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-meta text-muted">{notStarted ? 'El anuncio todavía no empieza' : waiting ? 'Actualizando…' : timeAgo(results.syncedAt, now, results.error !== null)}</span>
        {!notStarted && <Button size="sm" className="ml-auto" disabled={pending || waiting} onClick={refresh}><RefreshCw aria-hidden />Actualizar ahora</Button>}
      </div>
      {results.error && <Notice>{results.error}</Notice>}
      {error && <Notice>{error}</Notice>}
      {results.currency !== 'MXN' && <Notice tone="active">La cuenta publicitaria usa {results.currency}; el presupuesto planeado está en MXN.</Notice>}
      {!t ? (
        <p className="text-body text-muted">Todavía no hay resultados.{waiting || notStarted ? '' : ' Usa "Actualizar ahora" o espera la próxima sincronización.'}</p>
      ) : (
        <>
          <Card className="space-y-2 p-3">
            <div className="flex items-baseline justify-between gap-2">
              <p className="eyebrow">Gastado vs. planeado a la fecha</p>
              <p className="font-mono text-meta text-muted">{pct === null ? '—' : `${pct}%`}</p>
            </div>
            <p className="text-stat text-fg">{moneyOrDash(t.spend, results.currency)} <span className="text-body text-muted">de {money(planned, 'MXN')}</span></p>
            {pct !== null && (
              <div className="h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="Gastado contra planeado" aria-valuenow={Math.min(100, pct)} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full bg-pink" style={{ width: `${Math.min(100, pct)}%` }} />
              </div>
            )}
          </Card>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Kpi label={RESULT_LABEL[objective]} value={formatCount(result)} />
            <Kpi label="Costo por resultado" value={moneyOrDash(cpr, results.currency)} />
            <Kpi label="Alcance" value={formatCount(t.reach)} />
            <Kpi label="Impresiones" value={formatCount(t.impressions)} />
            <Kpi label="Clics" value={formatCount(t.clicks)} hint={t.linkClicks === null ? undefined : `${formatCount(t.linkClicks)} al enlace`} />
            <Kpi label="Frecuencia" value={t.impressions !== null && t.reach ? (t.impressions / t.reach).toFixed(2) : '—'} />
          </div>
          {days.length > 0 && (
            <Card className="space-y-2 p-3">
              <p className="eyebrow">Gasto por día</p>
              <div className="flex h-28 items-end gap-0.5" role="img" aria-label={`Gasto por día del ${days[0].day} al ${days[days.length - 1].day}`}>
                {days.map((d) => (
                  <div key={d.day} className="flex-1 rounded-t-[3px] bg-pink/70 hover:bg-pink" style={{ height: `${d.spend === null ? 0 : Math.max(2, (d.spend / maxDay) * 100)}%` }} title={`${d.day}: ${moneyOrDash(d.spend, results.currency)}`} />
                ))}
              </div>
              <div className="flex justify-between font-mono text-meta text-muted">
                <span>{days[0].day}</span>
                <span>{days[days.length - 1].day}</span>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  )
}
