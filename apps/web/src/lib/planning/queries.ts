import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { loadBrands } from '@/lib/posts/queries'
import { TEAM_TZ } from '@/lib/time'
import { NEUTRAL_COLOR, type ActivityKind, type AdBudgetType, type AdObjective, type AdStatus, type CampaignStatus, type Recurrence } from './constants'
import type { ChecklistRow } from './form-values'
import type { InsightTotals } from './results'
import { occurrences } from './times'

import { parseTeamRole, type TeamRole } from '@/lib/auth/roles'

export interface TeamMember { email: string; name: string; joined: boolean; role: TeamRole }

export async function loadTeam(): Promise<TeamMember[]> {
  const supabase = await createClient()
  const { data } = await supabase.rpc('list_team')
  return (data ?? []).map((m) => ({
    email: m.email,
    name: m.display_name,
    joined: m.joined,
    role: parseTeamRole(m.role) ?? 'admin',
  }))
}

export interface CampaignOption { id: string; brand_id: string; name: string }

export async function loadCampaignOptions(brandId?: string): Promise<CampaignOption[]> {
  const supabase = await createClient()
  let query = supabase.from('campaigns').select('id, brand_id, name').order('starts_on', { ascending: false }).limit(200)
  if (brandId) query = query.eq('brand_id', brandId)
  const { data } = await query
  return data ?? []
}

type Parent = 'activity_id' | 'campaign_id' | 'ad_plan_id'
async function loadChecklist(column: Parent, id: string): Promise<ChecklistRow[]> {
  const supabase = await createClient()
  const { data } = await supabase.from('checklist_items').select('id, text, done, assignee').eq(column, id).order('position')
  return data ?? []
}

const ACTIVITY_COLUMNS = 'id, brand_id, campaign_id, kind, title, starts_at, ends_at, all_day, recurrence, recurrence_until, location, color, assignees, notes'
export interface ActivityRow {
  id: string; brand_id: string | null; campaign_id: string | null; kind: ActivityKind; title: string; starts_at: string; ends_at: string | null
  all_day: boolean; recurrence: Recurrence; recurrence_until: string | null; location: string; color: string | null; assignees: string[]; notes: string
}

export async function loadActivity(id: string): Promise<{ activity: ActivityRow; checklist: ChecklistRow[]; tz: string } | null> {
  const supabase = await createClient()
  const { data } = await supabase.from('activities').select(ACTIVITY_COLUMNS).eq('id', id).maybeSingle()
  if (!data) return null
  const activity = data as ActivityRow
  let tz = TEAM_TZ
  if (activity.brand_id) {
    const { data: brand } = await supabase.from('brands').select('timezone').eq('id', activity.brand_id).maybeSingle()
    tz = brand?.timezone ?? TEAM_TZ
  }
  return { activity, checklist: await loadChecklist('activity_id', id), tz }
}

export interface AdAccountOption { id: string; brand_id: string; name: string; currency: string; status: string }

export async function loadAdAccountOptions(): Promise<AdAccountOption[]> {
  const supabase = await createClient()
  const { data } = await supabase.from('ad_accounts').select('id, brand_id, name, currency, status').order('name')
  return data ?? []
}

export interface LinkedAd { id: string; name: string; meta_campaign_id: string }

export async function loadLinkedAds(): Promise<LinkedAd[]> {
  const supabase = await createClient()
  const { data } = await supabase.from('ad_plans').select('id, name, meta_campaign_id').not('meta_campaign_id', 'is', null)
  return (data ?? []) as LinkedAd[]
}

export interface AdResults {
  currency: string
  totals: InsightTotals | null
  daily: { day: string; spend: number | null }[]
  syncedAt: string | null
  requestedAt: string | null
  error: string | null
}

const INSIGHT_COLUMNS = 'spend, impressions, reach, clicks, link_clicks, leads, purchases, engagements'
type NumericCell = number | string | null
type TotalsCells = { spend: NumericCell; impressions: NumericCell; reach: NumericCell; clicks: NumericCell; link_clicks: NumericCell; leads: NumericCell; purchases: NumericCell; engagements: NumericCell }

/** Number(null) daría 0: lo que no vino sigue en null. */
const numeric = (v: NumericCell) => (v === null ? null : Number(v))
const toTotals = (r: TotalsCells): InsightTotals => ({
  spend: numeric(r.spend), impressions: numeric(r.impressions), reach: numeric(r.reach), clicks: numeric(r.clicks),
  linkClicks: numeric(r.link_clicks), leads: numeric(r.leads), purchases: numeric(r.purchases), engagements: numeric(r.engagements),
})
/** Una relación anidada puede llegar como objeto o como arreglo según los tipos generados. */
const one = <T,>(value: T | T[] | null | undefined): T | null => (Array.isArray(value) ? (value[0] ?? null) : (value ?? null))
const rowTotals = (value: TotalsCells | TotalsCells[] | null | undefined) => {
  const row = one(value)
  return row ? toTotals(row) : null
}

async function loadAdResults(ad: AdRow): Promise<AdResults | null> {
  if (!ad.meta_campaign_id || !ad.ad_account_id) return null
  const supabase = await createClient()
  const [account, totals, daily] = await Promise.all([
    supabase.from('ad_accounts').select('currency').eq('id', ad.ad_account_id).maybeSingle(),
    supabase.from('ad_insights_totals').select(INSIGHT_COLUMNS).eq('ad_plan_id', ad.id).maybeSingle(),
    supabase.from('ad_insights_daily').select('day, spend').eq('ad_plan_id', ad.id).order('day'),
  ])
  return {
    currency: account.data?.currency ?? 'MXN',
    totals: totals.data ? toTotals(totals.data) : null,
    daily: (daily.data ?? []).map((d) => ({ day: d.day, spend: numeric(d.spend) })),
    syncedAt: ad.insights_synced_at,
    requestedAt: ad.insights_requested_at,
    error: ad.insights_error,
  }
}

const CAMPAIGN_COLUMNS = 'id, brand_id, name, objective, starts_on, ends_on, budget_mxn, status, color, notes'
export interface CampaignRow {
  id: string; brand_id: string; name: string; objective: string; starts_on: string; ends_on: string; budget_mxn: number | null
  status: CampaignStatus; color: string | null; notes: string
}
export interface CampaignContents {
  posts: { id: string; caption: string; scheduledAt: string | null }[]
  activities: { id: string; title: string; startsAt: string }[]
  ads: { id: string; name: string; startsOn: string; budgetMxn: number; budgetType: AdBudgetType; objective: AdObjective; totals: InsightTotals | null; currency: string | null }[]
}

export async function loadCampaign(id: string): Promise<{ campaign: CampaignRow; checklist: ChecklistRow[]; contents: CampaignContents } | null> {
  const supabase = await createClient()
  const { data } = await supabase.from('campaigns').select(CAMPAIGN_COLUMNS).eq('id', id).maybeSingle()
  if (!data) return null
  const [checklist, posts, activities, ads] = await Promise.all([
    loadChecklist('campaign_id', id),
    supabase.from('posts').select('id, base_caption, scheduled_at').eq('campaign_id', id).is('deleted_at', null).order('scheduled_at'),
    supabase.from('activities').select('id, title, starts_at').eq('campaign_id', id).order('starts_at'),
    supabase.from('ad_plans').select('id, name, starts_on, budget_mxn, budget_type, objective, ad_insights_totals(spend, impressions, reach, clicks, link_clicks, leads, purchases, engagements), ad_accounts(currency)').eq('campaign_id', id).order('starts_on'),
  ])
  return {
    campaign: { ...(data as CampaignRow), budget_mxn: data.budget_mxn === null ? null : Number(data.budget_mxn) },
    checklist,
    contents: {
      posts: (posts.data ?? []).map((p) => ({ id: p.id, caption: p.base_caption, scheduledAt: p.scheduled_at })),
      activities: (activities.data ?? []).map((a) => ({ id: a.id, title: a.title, startsAt: a.starts_at })),
      ads: (ads.data ?? []).map((a) => ({ id: a.id, name: a.name, startsOn: a.starts_on, budgetMxn: Number(a.budget_mxn), budgetType: a.budget_type, objective: a.objective, totals: rowTotals(a.ad_insights_totals), currency: one(a.ad_accounts)?.currency ?? null })),
    },
  }
}

const AD_COLUMNS = 'id, brand_id, campaign_id, name, objective, budget_type, budget_mxn, starts_on, ends_on, status, ads_manager_url, notes, ad_account_id, meta_campaign_id, meta_campaign_name, insights_synced_at, insights_requested_at, insights_error'
export interface AdRow {
  id: string; brand_id: string; campaign_id: string | null; name: string; objective: AdObjective; budget_type: AdBudgetType; budget_mxn: number
  starts_on: string; ends_on: string | null; status: AdStatus; ads_manager_url: string; notes: string
  ad_account_id: string | null; meta_campaign_id: string | null; meta_campaign_name: string | null
  insights_synced_at: string | null; insights_requested_at: string | null; insights_error: string | null
}

export async function loadAd(id: string): Promise<{ ad: AdRow; checklist: ChecklistRow[]; results: AdResults | null } | null> {
  const supabase = await createClient()
  const { data } = await supabase.from('ad_plans').select(AD_COLUMNS).eq('id', id).maybeSingle()
  if (!data) return null
  const ad: AdRow = { ...(data as AdRow), budget_mxn: Number(data.budget_mxn) }
  const [checklist, results] = await Promise.all([loadChecklist('ad_plan_id', id), loadAdResults(ad)])
  return { ad, checklist, results }
}

export interface ActivityOccurrence { id: string; kind: ActivityKind; title: string; startsAt: string; allDay: boolean; color: string; tz: string }
export interface CampaignBar { id: string; name: string; color: string; startsOn: string; endsOn: string }
export interface AdChip { id: string; name: string; startsOn: string; endsOn: string | null; budgetMxn: number; budgetType: AdBudgetType; status: AdStatus }
export interface PlanningCalendar { activities: ActivityOccurrence[]; campaigns: CampaignBar[]; ads: AdChip[] }

/**
 * Planeación visible en el calendario. fromIso/toIso: rango UTC (con margen); fromDay/toDay: días de la cuadrícula.
 * Con marca filtrada, las actividades sin marca se siguen viendo.
 */
export async function loadPlanning(opts: {
  fromIso: string; toIso: string; fromDay: string; toDay: string; brandId?: string
  include: { activities: boolean; campaigns: boolean; ads: boolean }
}): Promise<PlanningCalendar> {
  const supabase = await createClient()
  const brands = new Map((await loadBrands()).map((b) => [b.id, b]))
  const brandColor = (id: string | null) => (id ? brands.get(id)?.color : undefined) ?? NEUTRAL_COLOR

  const activitiesQuery = async () => {
    let q = supabase
      .from('activities')
      .select('id, brand_id, kind, title, starts_at, all_day, recurrence, recurrence_until, color')
      .lt('starts_at', opts.toIso)
      .or(`recurrence.neq.none,starts_at.gte.${opts.fromIso}`)
    if (opts.brandId) q = q.or(`brand_id.eq.${opts.brandId},brand_id.is.null`)
    const { data } = await q
    return (data ?? []).flatMap((a) => {
      const tz = (a.brand_id && brands.get(a.brand_id)?.timezone) || TEAM_TZ
      return occurrences({ startsAt: a.starts_at, recurrence: a.recurrence, recurrenceUntil: a.recurrence_until }, opts.fromIso, opts.toIso, tz).map((startsAt) => ({
        id: a.id, kind: a.kind, title: a.title, startsAt, allDay: a.all_day, color: a.color ?? brandColor(a.brand_id), tz,
      }))
    })
  }
  const campaignsQuery = async () => {
    let q = supabase.from('campaigns').select('id, brand_id, name, color, starts_on, ends_on').lte('starts_on', opts.toDay).gte('ends_on', opts.fromDay)
    if (opts.brandId) q = q.eq('brand_id', opts.brandId)
    const { data } = await q
    return (data ?? []).map((c) => ({ id: c.id, name: c.name, color: c.color ?? brandColor(c.brand_id), startsOn: c.starts_on, endsOn: c.ends_on }))
  }
  const adsQuery = async () => {
    let q = supabase
      .from('ad_plans')
      .select('id, name, starts_on, ends_on, budget_mxn, budget_type, status')
      .lte('starts_on', opts.toDay)
      .or(`ends_on.gte.${opts.fromDay},and(ends_on.is.null,starts_on.gte.${opts.fromDay}),and(ends_on.is.null,status.eq.active)`)
    if (opts.brandId) q = q.eq('brand_id', opts.brandId)
    const { data } = await q
    return (data ?? []).map((a) => ({ id: a.id, name: a.name, startsOn: a.starts_on, endsOn: a.ends_on, budgetMxn: Number(a.budget_mxn), budgetType: a.budget_type, status: a.status }))
  }

  const [activities, campaigns, ads] = await Promise.all([
    opts.include.activities ? activitiesQuery() : [],
    opts.include.campaigns ? campaignsQuery() : [],
    opts.include.ads ? adsQuery() : [],
  ])
  return { activities, campaigns, ads }
}

export interface AdStatsAccount { id: string; brand_id: string; name: string; status: string; token_expires_at: string | null }
export interface AdStatsRow {
  id: string; brandId: string; name: string; objective: AdObjective; budgetType: AdBudgetType; budget: number; startsOn: string; endsOn: string | null
  currency: string; campaignName: string | null; syncedAt: string | null; error: string | null; totals: InsightTotals | null
}

/** Cuentas publicitarias y anuncios ligados, para la pestaña Anuncios de Estadísticas. */
export async function loadAdStats(): Promise<{ accounts: AdStatsAccount[]; ads: AdStatsRow[] }> {
  const supabase = await createClient()
  const [accounts, ads] = await Promise.all([
    supabase.from('ad_accounts').select('id, brand_id, name, status, token_expires_at').order('name'),
    supabase
      .from('ad_plans')
      .select(`id, brand_id, name, objective, budget_type, budget_mxn, starts_on, ends_on, meta_campaign_name, insights_synced_at, insights_error, ad_insights_totals(${INSIGHT_COLUMNS}), ad_accounts(currency)`)
      .not('meta_campaign_id', 'is', null)
      .not('ad_account_id', 'is', null)
      .order('starts_on', { ascending: false }),
  ])
  if (accounts.error) throw new Error(accounts.error.message)
  if (ads.error) throw new Error(ads.error.message)
  return {
    accounts: accounts.data ?? [],
    ads: (ads.data ?? []).map((a) => ({
      id: a.id, brandId: a.brand_id, name: a.name, objective: a.objective, budgetType: a.budget_type, budget: Number(a.budget_mxn), startsOn: a.starts_on, endsOn: a.ends_on,
      currency: one(a.ad_accounts)?.currency ?? 'MXN', campaignName: a.meta_campaign_name, syncedAt: a.insights_synced_at, error: a.insights_error, totals: rowTotals(a.ad_insights_totals),
    })),
  }
}

const SPEND_PAGE = 1000

/** Gasto reciente de todas las cuentas: solo lectura. */
export async function loadAdSpend() {
  const supabase = await createClient()
  const from = new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10)
  const [accounts, states, campaigns, caps, scans] = await Promise.all([
    supabase.from('ad_accounts').select('external_id, name, brand_id').order('created_at'),
    supabase.from('ad_account_state').select('ad_account_external_id, currency, timezone_name, account_status, balance, synced_at, error'),
    supabase.from('ad_campaign_state').select('ad_account_external_id, campaign_id, name, effective_status, running'),
    supabase.from('ad_campaign_caps').select('ad_account_external_id, campaign_id, monthly_cap'),
    supabase.from('ad_post_scans').select('ad_account_external_id, ads_ok, ads_no_id, ads_no_account, error'),
  ])
  for (const result of [accounts, states, campaigns, caps, scans]) if (result.error) throw new Error(result.error.message)
  const spend = []
  for (let page = 0; page < 10; page++) {
    const { data, error } = await supabase.from('ad_spend_daily').select('ad_account_external_id, campaign_id, day, spend, campaign_name, currency').gte('day', from).order('day').order('campaign_id').range(page * SPEND_PAGE, (page + 1) * SPEND_PAGE - 1)
    if (error) throw new Error(error.message)
    spend.push(...(data ?? []))
    if ((data ?? []).length < SPEND_PAGE) break
  }
  return { accounts: accounts.data ?? [], states: states.data ?? [], campaigns: campaigns.data ?? [], caps: caps.data ?? [], scans: scans.data ?? [], spend }
}
