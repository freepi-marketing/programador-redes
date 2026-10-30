import { shiftDay, utcToBrandLocal } from '@/lib/time'
import type { ActivityKind, AdBudgetType, AdObjective, AdStatus, CampaignStatus, Recurrence } from './constants'

/** Pendiente en el formulario (key estable para React). */
export interface ChecklistDraft {
  key: string
  text: string
  done: boolean
  assignee: string | null
}

export interface ActivityForm {
  id: string
  kind: ActivityKind
  title: string
  date: string
  allDay: boolean
  startTime: string
  endTime: string
  recurrence: Recurrence
  recurrenceUntil: string
  brandId: string
  campaignId: string
  location: string
  color: string
  assignees: string[]
  notes: string
  checklist: ChecklistDraft[]
}

export interface CampaignForm {
  id: string
  brandId: string
  name: string
  objective: string
  startsOn: string
  endsOn: string
  budget: string
  status: CampaignStatus
  color: string
  notes: string
  checklist: ChecklistDraft[]
}

export interface AdForm {
  id: string
  brandId: string
  campaignId: string
  name: string
  objective: AdObjective
  budgetType: AdBudgetType
  budget: string
  startsOn: string
  endsOn: string
  status: AdStatus
  adsManagerUrl: string
  adAccountId: string
  metaCampaignId: string
  metaCampaignName: string
  notes: string
  checklist: ChecklistDraft[]
}

export interface ChecklistRow {
  id: string
  text: string
  done: boolean
  assignee: string | null
}

const toDrafts = (rows: ChecklistRow[]): ChecklistDraft[] => rows.map((r) => ({ key: r.id, text: r.text, done: r.done, assignee: r.assignee }))

export function newActivityForm(date: string, brandId: string): ActivityForm {
  return {
    id: '', kind: 'junta', title: '', date, allDay: false, startTime: '10:00', endTime: '11:00', recurrence: 'none', recurrenceUntil: '',
    brandId, campaignId: '', location: '', color: '', assignees: [], notes: '', checklist: [],
  }
}

export function activityToForm(
  a: {
    id: string; brand_id: string | null; campaign_id: string | null; kind: ActivityKind; title: string; starts_at: string; ends_at: string | null
    all_day: boolean; recurrence: Recurrence; recurrence_until: string | null; location: string; color: string | null; assignees: string[]; notes: string
  },
  checklist: ChecklistRow[],
  tz: string,
): ActivityForm {
  const start = utcToBrandLocal(a.starts_at, tz)
  const end = a.ends_at ? utcToBrandLocal(a.ends_at, tz) : ''
  return {
    id: a.id, kind: a.kind, title: a.title, date: start.slice(0, 10), allDay: a.all_day,
    startTime: a.all_day ? '10:00' : start.slice(11, 16), endTime: end ? end.slice(11, 16) : '',
    recurrence: a.recurrence, recurrenceUntil: a.recurrence_until ?? '', brandId: a.brand_id ?? '', campaignId: a.campaign_id ?? '',
    location: a.location, color: a.color ?? '', assignees: a.assignees, notes: a.notes, checklist: toDrafts(checklist),
  }
}

export function newCampaignForm(date: string, brandId: string): CampaignForm {
  return { id: '', brandId, name: '', objective: '', startsOn: date, endsOn: shiftDay(date, 6), budget: '', status: 'planned', color: '', notes: '', checklist: [] }
}

export function campaignToForm(
  c: { id: string; brand_id: string; name: string; objective: string; starts_on: string; ends_on: string; budget_mxn: number | null; status: CampaignStatus; color: string | null; notes: string },
  checklist: ChecklistRow[],
): CampaignForm {
  return {
    id: c.id, brandId: c.brand_id, name: c.name, objective: c.objective, startsOn: c.starts_on, endsOn: c.ends_on,
    budget: c.budget_mxn === null ? '' : String(c.budget_mxn), status: c.status, color: c.color ?? '', notes: c.notes, checklist: toDrafts(checklist),
  }
}

export function newAdForm(date: string, brandId: string): AdForm {
  return {
    id: '', brandId, campaignId: '', name: '', objective: 'leads', budgetType: 'daily', budget: '', startsOn: date, endsOn: '',
    status: 'planned', adsManagerUrl: '', adAccountId: '', metaCampaignId: '', metaCampaignName: '', notes: '', checklist: [],
  }
}

export function adToForm(
  a: {
    id: string; brand_id: string; campaign_id: string | null; name: string; objective: AdObjective; budget_type: AdBudgetType; budget_mxn: number
    starts_on: string; ends_on: string | null; status: AdStatus; ads_manager_url: string; notes: string
    ad_account_id: string | null; meta_campaign_id: string | null; meta_campaign_name: string | null
  },
  checklist: ChecklistRow[],
): AdForm {
  return {
    id: a.id, brandId: a.brand_id, campaignId: a.campaign_id ?? '', name: a.name, objective: a.objective, budgetType: a.budget_type,
    budget: String(a.budget_mxn), startsOn: a.starts_on, endsOn: a.ends_on ?? '', status: a.status, adsManagerUrl: a.ads_manager_url,
    adAccountId: a.ad_account_id ?? '', metaCampaignId: a.ad_account_id ? (a.meta_campaign_id ?? '') : '', metaCampaignName: a.ad_account_id ? (a.meta_campaign_name ?? '') : '',
    notes: a.notes, checklist: toDrafts(checklist),
  }
}
