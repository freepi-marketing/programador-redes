import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { loadBrands } from '@/lib/posts/queries'
import { TEAM_TZ } from '@/lib/time'
import { NEUTRAL_COLOR, type ActivityKind, type AdBudgetType, type AdObjective, type AdStatus, type CampaignStatus, type Recurrence } from './constants'
import type { ChecklistRow } from './form-values'
import { occurrences } from './times'

export interface TeamMember { email: string; name: string; joined: boolean }

export async function loadTeam(): Promise<TeamMember[]> {
  const supabase = await createClient()
  const { data } = await supabase.rpc('list_team')
  return (data ?? []).map((m) => ({ email: m.email, name: m.display_name, joined: m.joined }))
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

const CAMPAIGN_COLUMNS = 'id, brand_id, name, objective, starts_on, ends_on, budget_mxn, status, color, notes'
export interface CampaignRow {
  id: string; brand_id: string; name: string; objective: string; starts_on: string; ends_on: string; budget_mxn: number | null
  status: CampaignStatus; color: string | null; notes: string
}
export interface CampaignContents {
  posts: { id: string; caption: string; scheduledAt: string | null }[]
  activities: { id: string; title: string; startsAt: string }[]
  ads: { id: string; name: string; startsOn: string; budgetMxn: number; budgetType: AdBudgetType }[]
}

export async function loadCampaign(id: string): Promise<{ campaign: CampaignRow; checklist: ChecklistRow[]; contents: CampaignContents } | null> {
  const supabase = await createClient()
  const { data } = await supabase.from('campaigns').select(CAMPAIGN_COLUMNS).eq('id', id).maybeSingle()
  if (!data) return null
  const [checklist, posts, activities, ads] = await Promise.all([
    loadChecklist('campaign_id', id),
    supabase.from('posts').select('id, base_caption, scheduled_at').eq('campaign_id', id).order('scheduled_at'),
    supabase.from('activities').select('id, title, starts_at').eq('campaign_id', id).order('starts_at'),
    supabase.from('ad_plans').select('id, name, starts_on, budget_mxn, budget_type').eq('campaign_id', id).order('starts_on'),
  ])
  return {
    campaign: { ...(data as CampaignRow), budget_mxn: data.budget_mxn === null ? null : Number(data.budget_mxn) },
    checklist,
    contents: {
      posts: (posts.data ?? []).map((p) => ({ id: p.id, caption: p.base_caption, scheduledAt: p.scheduled_at })),
      activities: (activities.data ?? []).map((a) => ({ id: a.id, title: a.title, startsAt: a.starts_at })),
      ads: (ads.data ?? []).map((a) => ({ id: a.id, name: a.name, startsOn: a.starts_on, budgetMxn: Number(a.budget_mxn), budgetType: a.budget_type })),
    },
  }
}

const AD_COLUMNS = 'id, brand_id, campaign_id, name, objective, budget_type, budget_mxn, starts_on, ends_on, status, ads_manager_url, notes'
export interface AdRow {
  id: string; brand_id: string; campaign_id: string | null; name: string; objective: AdObjective; budget_type: AdBudgetType; budget_mxn: number
  starts_on: string; ends_on: string | null; status: AdStatus; ads_manager_url: string; notes: string
}

export async function loadAd(id: string): Promise<{ ad: AdRow; checklist: ChecklistRow[] } | null> {
  const supabase = await createClient()
  const { data } = await supabase.from('ad_plans').select(AD_COLUMNS).eq('id', id).maybeSingle()
  if (!data) return null
  return { ad: { ...(data as AdRow), budget_mxn: Number(data.budget_mxn) }, checklist: await loadChecklist('ad_plan_id', id) }
}

export interface ActivityOccurrence { id: string; kind: ActivityKind; title: string; startsAt: string; allDay: boolean; color: string; tz: string }
export interface CampaignBar { id: string; name: string; color: string; startsOn: string; endsOn: string }
export interface AdChip { id: string; name: string; startsOn: string; budgetMxn: number; budgetType: AdBudgetType; status: AdStatus }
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
    let q = supabase.from('ad_plans').select('id, name, starts_on, budget_mxn, budget_type, status').gte('starts_on', opts.fromDay).lte('starts_on', opts.toDay)
    if (opts.brandId) q = q.eq('brand_id', opts.brandId)
    const { data } = await q
    return (data ?? []).map((a) => ({ id: a.id, name: a.name, startsOn: a.starts_on, budgetMxn: Number(a.budget_mxn), budgetType: a.budget_type, status: a.status }))
  }

  const [activities, campaigns, ads] = await Promise.all([
    opts.include.activities ? activitiesQuery() : [],
    opts.include.campaigns ? campaignsQuery() : [],
    opts.include.ads ? adsQuery() : [],
  ])
  return { activities, campaigns, ads }
}
