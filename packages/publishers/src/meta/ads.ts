import type { GraphClient } from './graph'

interface Paged<T> {
  data: T[]
  paging?: { next?: string; cursors?: { after?: string } }
}

/** Recorre todas las páginas (máximo 20) de una lista de Graph. */
async function all<T>(fetchPage: (after: string | undefined) => Promise<Paged<T>>): Promise<T[]> {
  const out: T[] = []
  let after: string | undefined
  for (let i = 0; i < 20; i++) {
    const page = await fetchPage(after)
    out.push(...page.data)
    after = page.paging?.next ? page.paging.cursors?.after : undefined
    if (!after) break
  }
  return out
}

export interface MetaAdAccount {
  id: string
  name: string
  currency: string
  /** account_status 1 = activa. */
  active: boolean
}

export async function listAdAccounts(client: GraphClient, userToken: string): Promise<MetaAdAccount[]> {
  const rows = await all((after) =>
    client.get<Paged<{ id: string; name: string; currency: string; account_status: number }>>('me/adaccounts', {
      fields: 'id,name,currency,account_status', limit: 100, after, access_token: userToken,
    }),
  )
  return rows.map((a) => ({ id: a.id, name: a.name || a.id, currency: a.currency, active: a.account_status === 1 }))
}

export interface MetaCampaign {
  id: string
  name: string
  status: string
  objective: string
}

export async function listCampaigns(client: GraphClient, userToken: string, adAccountId: string): Promise<MetaCampaign[]> {
  const rows = await all((after) =>
    client.get<Paged<{ id: string; name: string; effective_status: string; objective: string }>>(`${adAccountId}/campaigns`, {
      fields: 'id,name,effective_status,objective', limit: 200, after, access_token: userToken,
    }),
  )
  return rows.map((c) => ({ id: c.id, name: c.name, status: c.effective_status, objective: c.objective }))
}

/** Una campaña con lo necesario para crear una pauta. Montos en unidad mínima de la moneda (como los da Meta). */
export interface MetaCampaignDetails {
  id: string
  name: string
  status: string
  startTime: string | null
  stopTime: string | null
  dailyBudget: string | null
  lifetimeBudget: string | null
  /** Gasto de toda la vida de la campaña, en unidades mayores; null si Meta no dio fila. */
  spend: number | null
}

const positive = (v: string | undefined) => (v && v !== '0' ? v : null)
const sumMinor = (values: (string | null)[]) => {
  const present = values.filter((v): v is string => v !== null)
  return present.length ? String(present.reduce((t, v) => t + Number(v), 0)) : null
}

/**
 * El presupuesto y el fin pueden estar en la campaña o en sus conjuntos de anuncios: si la campaña no los tiene,
 * se suman los de los conjuntos vivos y el fin es el último (solo si todos tienen fin).
 */
export async function getCampaignDetails(client: GraphClient, token: string, campaignId: string): Promise<MetaCampaignDetails> {
  type AdSet = { start_time?: string; end_time?: string; daily_budget?: string; lifetime_budget?: string; effective_status?: string }
  const [c, insights, adsets] = await Promise.all([
    client.get<{ id: string; name: string; effective_status: string; start_time?: string; stop_time?: string; daily_budget?: string; lifetime_budget?: string }>(campaignId, {
      fields: 'id,name,effective_status,start_time,stop_time,daily_budget,lifetime_budget', access_token: token,
    }),
    client.get<{ data: { spend?: string }[] }>(`${campaignId}/insights`, { fields: 'spend', date_preset: 'maximum', access_token: token }),
    all((after) => client.get<Paged<AdSet>>(`${campaignId}/adsets`, { fields: 'start_time,end_time,daily_budget,lifetime_budget,effective_status', limit: 100, after, access_token: token })),
  ])
  const live = adsets.filter((a) => a.effective_status !== 'DELETED' && a.effective_status !== 'ARCHIVED')
  const ends = live.map((a) => a.end_time ?? null)
  const adsetEnd = live.length && ends.every((e) => e !== null) ? ends.reduce((max, e) => (Date.parse(e!) > Date.parse(max!) ? e : max)) : null
  const campaignBudget = positive(c.daily_budget) ?? positive(c.lifetime_budget)
  const spend = insights.data[0]?.spend
  return {
    id: c.id, name: c.name, status: c.effective_status, startTime: c.start_time ?? null, stopTime: c.stop_time ?? adsetEnd,
    // "0" es "sin presupuesto en la campaña": entonces va en los conjuntos.
    dailyBudget: campaignBudget ? positive(c.daily_budget) : sumMinor(live.map((a) => positive(a.daily_budget))),
    lifetimeBudget: campaignBudget ? positive(c.lifetime_budget) : sumMinor(live.map((a) => positive(a.lifetime_budget))),
    spend: spend === undefined || !Number.isFinite(Number(spend)) ? null : Number(spend),
  }
}

/** Sin fila no hay dato. En una fila, acción ausente = 0; gasto, alcance o impresiones ausentes o no numéricos = null. */
export interface InsightRow {
  /** Día (diarios) o null (totales del rango). */
  day: string | null
  spend: number | null
  impressions: number | null
  reach: number | null
  clicks: number | null
  linkClicks: number | null
  leads: number | null
  purchases: number | null
  engagements: number | null
}

interface RawInsight {
  date_start: string
  date_stop: string
  spend?: string
  impressions?: string
  reach?: string
  clicks?: string
  inline_link_clicks?: string
  actions?: { action_type: string; value: string }[]
}

const num = (value: string | undefined): number | null => {
  if (value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

/** Toma el primer tipo de acción presente: los agregados ('lead', 'purchase') ya incluyen los específicos. */
function action(actions: RawInsight['actions'], types: string[]): number | null {
  // Meta omite las acciones en cero: en una fila devuelta, ausente es 0. Sin fila, no hay dato.
  for (const type of types) {
    const found = actions?.find((a) => a.action_type === type)
    if (found) return num(found.value)
  }
  return 0
}

export function parseInsight(r: RawInsight, daily: boolean): InsightRow {
  return {
    day: daily ? r.date_start : null,
    spend: num(r.spend),
    impressions: num(r.impressions),
    reach: num(r.reach),
    clicks: num(r.clicks),
    linkClicks: r.inline_link_clicks === undefined ? 0 : num(r.inline_link_clicks),
    leads: action(r.actions, ['lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead']),
    purchases: action(r.actions, ['purchase', 'omni_purchase', 'offsite_conversion.fb_pixel_purchase']),
    engagements: action(r.actions, ['post_engagement', 'page_engagement']),
  }
}

/** Insights de una campaña entre dos días (YYYY-MM-DD), por día o en un solo total. */
export async function fetchCampaignInsights(client: GraphClient, userToken: string, campaignId: string, since: string, until: string, daily: boolean): Promise<InsightRow[]> {
  const rows = await all((after) =>
    client.get<Paged<RawInsight>>(`${campaignId}/insights`, {
      fields: 'spend,impressions,reach,clicks,inline_link_clicks,actions',
      time_range: JSON.stringify({ since, until }),
      time_increment: daily ? 1 : 'all_days',
      limit: 100,
      after,
      access_token: userToken,
    }),
  )
  return rows.map((r) => parseInsight(r, daily))
}
