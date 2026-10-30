import { shiftDay } from '@/lib/time'
import type { Tone } from '@/lib/ui/tone'
import type { AdBudgetType, AdObjective } from './constants'

/** Lo que Meta no entregó queda en null, nunca en 0. */
export interface InsightTotals {
  spend: number | null
  impressions: number | null
  reach: number | null
  clicks: number | null
  linkClicks: number | null
  leads: number | null
  purchases: number | null
  engagements: number | null
}

export const RESULT_LABEL: Record<AdObjective, string> = {
  awareness: 'Alcance',
  traffic: 'Clics al enlace',
  engagement: 'Interacciones',
  leads: 'Clientes potenciales',
  sales: 'Compras',
}

export function resultFor(objective: AdObjective, t: InsightTotals): number | null {
  switch (objective) {
    case 'awareness': return t.reach
    case 'traffic': return t.linkClicks
    case 'engagement': return t.engagements
    case 'leads': return t.leads
    case 'sales': return t.purchases
  }
}

export function costPerResult(spend: number | null, result: number | null): number | null {
  return spend !== null && result !== null && result > 0 ? spend / result : null
}

const DAY_MS = 86_400_000
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)

/** Lo que se debería haber gastado hasta hoy según el plan. */
export function plannedToDate(b: { budgetType: AdBudgetType; budget: number; startsOn: string; endsOn: string | null }, today: string): number {
  if (b.budgetType === 'total') return b.budget
  if (today < b.startsOn) return 0
  const end = b.endsOn && b.endsOn < today ? b.endsOn : today
  return b.budget * (daysBetween(b.startsOn, end) + 1)
}

export function money(amount: number, currency: string): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency,
    currencyDisplay: currency === 'MXN' ? 'narrowSymbol' : 'code',
    minimumFractionDigits: Number.isInteger(amount) || amount >= 100 ? 0 : 2,
    maximumFractionDigits: amount >= 100 ? 0 : 2,
  }).format(amount)
}

/** Suma ignorando null; si no hay ningún dato, null (nunca 0). */
export function sumKnown(values: (number | null)[]): number | null {
  const known = values.filter((v): v is number => v !== null)
  return known.length ? known.reduce((a, b) => a + b, 0) : null
}

export const moneyOrDash = (amount: number | null, currency: string): string => (amount === null ? '—' : money(amount, currency))

/** Porcentaje gastado de lo planeado. El plan está en MXN: con otra moneda no se compara. La barra se topa aparte. */
export function spendShare(spend: number | null, planned: number, currency: string | null): number | null {
  return currency === 'MXN' && spend !== null && planned > 0 ? Math.round((spend / planned) * 100) : null
}

/** Otros anuncios ligados a la misma campaña de Meta: su gasto contaría dos veces. */
export function adsSharingCampaign<T extends { id: string; meta_campaign_id: string }>(ads: T[], adId: string, metaCampaignId: string): T[] {
  return metaCampaignId ? ads.filter((a) => a.meta_campaign_id === metaCampaignId && a.id !== adId) : []
}

export function accountState(a: { status: string; tokenExpiresAt: string | null }, now: Date): { tone: Tone; label: string } {
  if (a.status !== 'active') return { tone: 'danger', label: 'Reconectar' }
  if (!a.tokenExpiresAt) return { tone: 'success', label: 'Conectada' }
  const days = Math.ceil((Date.parse(a.tokenExpiresAt) - now.getTime()) / DAY_MS)
  if (days <= 0) return { tone: 'danger', label: 'Reconectar' }
  if (days <= 7) return { tone: 'active', label: `Vence en ${days} ${days === 1 ? 'día' : 'días'}` }
  return { tone: 'success', label: 'Conectada' }
}

export function timeAgo(iso: string | null, now: Date, failed = false): string {
  if (!iso) return 'Sin actualizar'
  const prefix = failed ? 'Último intento' : 'Actualizado'
  const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 60_000))
  if (minutes < 60) return `${prefix} hace ${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${prefix} hace ${hours} h`
  const days = Math.round(hours / 24)
  return `${prefix} hace ${days} ${days === 1 ? 'día' : 'días'}`
}

export function adRunsInPeriod(ad: { startsOn: string; endsOn: string | null }, days: number, today: string): boolean {
  return ad.startsOn <= today && (!ad.endsOn || ad.endsOn >= shiftDay(today, -(days - 1)))
}

export interface LinkedAd {
  objective: AdObjective
  budgetType: AdBudgetType
  budget: number
  startsOn: string
  endsOn: string | null
  currency: string
  /** Hoy en la zona de la marca del anuncio. */
  today: string
  totals: InsightTotals | null
}

export interface AdsSummary {
  /** null con monedas distintas: el dinero no se suma. */
  currency: string | null
  spend: number | null
  planned: number
  reach: number | null
  clicks: number | null
  /** Uno por objetivo: alcance y compras no se pueden sumar entre sí. */
  results: { objective: AdObjective; result: number; cost: number | null }[]
}

export function summarizeAds(ads: LinkedAd[]): AdsSummary {
  const withData = ads.filter((a): a is LinkedAd & { totals: InsightTotals } => a.totals !== null)
  const currencies = new Set(withData.map((a) => a.currency))
  const currency = currencies.size > 1 ? null : ([...currencies][0] ?? 'MXN')
  const byObjective = new Map<AdObjective, { result: number; spend: number | null }>()
  for (const ad of withData) {
    const result = resultFor(ad.objective, ad.totals)
    if (result === null) continue
    const seen = byObjective.get(ad.objective)
    byObjective.set(ad.objective, { result: (seen?.result ?? 0) + result, spend: sumKnown([seen?.spend ?? null, ad.totals.spend]) })
  }
  return {
    currency,
    spend: currency === null ? null : sumKnown(withData.map((a) => a.totals.spend)),
    planned: withData.reduce((total, a) => total + plannedToDate(a, a.today), 0),
    reach: sumKnown(withData.map((a) => a.totals.reach)),
    clicks: sumKnown(withData.map((a) => a.totals.clicks)),
    results: [...byObjective].map(([objective, { result, spend }]) => ({ objective, result, cost: currency === null ? null : costPerResult(spend, result) })),
  }
}
