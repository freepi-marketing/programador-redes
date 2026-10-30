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

export function accountState(a: { status: string; tokenExpiresAt: string | null }, now: Date): { tone: Tone; label: string } {
  if (a.status !== 'active') return { tone: 'danger', label: 'Reconectar' }
  if (!a.tokenExpiresAt) return { tone: 'success', label: 'Conectada' }
  const days = Math.ceil((Date.parse(a.tokenExpiresAt) - now.getTime()) / DAY_MS)
  if (days <= 0) return { tone: 'danger', label: 'Reconectar' }
  if (days <= 7) return { tone: 'active', label: `Vence en ${days} ${days === 1 ? 'día' : 'días'}` }
  return { tone: 'success', label: 'Conectada' }
}

export function timeAgo(iso: string | null, now: Date): string {
  if (!iso) return 'Sin actualizar'
  const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 60_000))
  if (minutes < 60) return `Actualizado hace ${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `Actualizado hace ${hours} h`
  const days = Math.round(hours / 24)
  return `Actualizado hace ${days} ${days === 1 ? 'día' : 'días'}`
}
