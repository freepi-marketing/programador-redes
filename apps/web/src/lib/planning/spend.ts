import { AD_ACCOUNT_STATUS, AD_CAMPAIGN_STATUS } from '@programador/publishers/rules'
import { dayKeyInTz, shiftDay, TEAM_TZ } from '@/lib/time'

export interface SpendAccountRow { external_id: string; name: string; brand_id: string }
export interface SpendStateRow { ad_account_external_id: string; currency: string | null; timezone_name: string | null; account_status: number | null; balance: number | null; synced_at: string | null; error: string | null }
export interface SpendCampaignRow { ad_account_external_id: string; campaign_id: string; name: string; effective_status: string; running: boolean }
export interface SpendDayRow { ad_account_external_id: string; campaign_id: string; day: string; spend: number; campaign_name: string; currency: string }
export interface SpendCapRow { ad_account_external_id: string; campaign_id: string; monthly_cap: number }
export interface SpendScanRow { ad_account_external_id: string; ads_ok: number; ads_no_id: number; ads_no_account: number; error: string | null }

export interface CampaignSpend {
  id: string
  name: string
  statusLabel: string
  running: boolean
  today: number
  month: number
  cap: number | null
  /** Porcentaje del tope; puede pasar de 100. */
  share: number | null
}

export interface AccountSpend {
  externalId: string
  name: string
  brandIds: string[]
  currency: string
  statusLabel: string
  statusMeaning: string | null
  healthy: boolean
  balance: number | null
  today: number
  week: number
  month: number
  syncedAt: string | null
  error: string | null
  adsNoAccount: number
  adsNoId: number
  scanError: string | null
  campaigns: CampaignSpend[]
}

function localToday(iso: string, tz: string | null): string {
  try {
    return dayKeyInTz(iso, tz || TEAM_TZ)
  } catch {
    return dayKeyInTz(iso, TEAM_TZ)
  }
}

/** Una cuenta en varias marcas es una sola tarjeta. Solo se muestran campañas con gasto, corriendo o con tope. */
export function buildSpendView(input: { accounts: SpendAccountRow[]; states: SpendStateRow[]; campaigns: SpendCampaignRow[]; spend: SpendDayRow[]; caps: SpendCapRow[]; scans: SpendScanRow[] }, nowIso: string, brandId: string | null): AccountSpend[] {
  const groups = new Map<string, SpendAccountRow[]>()
  for (const a of input.accounts) groups.set(a.external_id, [...(groups.get(a.external_id) ?? []), a])
  const out: AccountSpend[] = []
  for (const [externalId, rows] of groups) {
    if (brandId && !rows.some((r) => r.brand_id === brandId)) continue
    const state = input.states.find((s) => s.ad_account_external_id === externalId)
    if (!state) continue
    const today = localToday(nowIso, state.timezone_name)
    const month = today.slice(0, 7)
    const weekStart = shiftDay(today, -6)
    const days = input.spend.filter((r) => r.ad_account_external_id === externalId)
    const sum = (list: SpendDayRow[]) => list.reduce((total, r) => total + Number(r.spend), 0)
    const caps = input.caps.filter((c) => c.ad_account_external_id === externalId)
    const known = input.campaigns.filter((c) => c.ad_account_external_id === externalId)
    const ids = new Set([...known.map((c) => c.campaign_id), ...days.map((d) => d.campaign_id), ...caps.map((c) => c.campaign_id)])
    const campaigns: CampaignSpend[] = [...ids].map((id) => {
      const info = known.find((c) => c.campaign_id === id)
      const own = days.filter((d) => d.campaign_id === id)
      const monthSpend = sum(own.filter((d) => d.day.startsWith(month)))
      const capValue = caps.find((c) => c.campaign_id === id)?.monthly_cap
      const cap = capValue === undefined ? null : Number(capValue)
      return {
        id,
        name: info?.name || own[0]?.campaign_name || id,
        statusLabel: info ? AD_CAMPAIGN_STATUS[info.effective_status] ?? info.effective_status : 'Sin datos',
        running: info?.running ?? false,
        today: sum(own.filter((d) => d.day === today)),
        month: monthSpend,
        cap,
        share: cap ? Math.round((monthSpend / cap) * 100) : null,
      }
    }).filter((c) => c.month > 0 || c.running || c.cap !== null).sort((a, b) => b.month - a.month || a.name.localeCompare(b.name))
    const status = state.account_status === null ? null : AD_ACCOUNT_STATUS[state.account_status] ?? { label: `Estado ${state.account_status}`, meaning: 'Conviene revisarla en Meta.' }
    const scan = input.scans.find((s) => s.ad_account_external_id === externalId)
    out.push({
      externalId,
      name: rows[0]!.name,
      brandIds: [...new Set(rows.map((r) => r.brand_id))],
      currency: state.currency ?? 'MXN',
      statusLabel: status?.label ?? 'Sin leer',
      statusMeaning: state.account_status === 1 ? null : status?.meaning ?? null,
      healthy: state.account_status === 1,
      balance: state.balance === null ? null : Number(state.balance),
      today: sum(days.filter((d) => d.day === today)),
      week: sum(days.filter((d) => d.day >= weekStart && d.day <= today)),
      month: sum(days.filter((d) => d.day.startsWith(month))),
      syncedAt: state.synced_at,
      error: state.error,
      adsNoAccount: scan?.ads_no_account ?? 0,
      adsNoId: scan?.ads_no_id ?? 0,
      scanError: scan?.error ?? null,
      campaigns,
    })
  }
  return out.sort((a, b) => b.month - a.month || a.name.localeCompare(b.name))
}

/** Acepta "1,500.50" o "1500". null = no es un tope válido. */
export function parseCap(raw: string): number | null {
  const clean = raw.replace(/[\s$,]/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null
  const value = Number(clean)
  return value > 0 && value < 1e12 ? value : null
}

/** Con centavos: aquí se compara contra un tope y redondear engaña. */
export function exactMoney(amount: number | null, currency: string): string {
  if (amount === null) return '—'
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency, currencyDisplay: currency === 'MXN' ? 'narrowSymbol' : 'code' }).format(amount)
}
