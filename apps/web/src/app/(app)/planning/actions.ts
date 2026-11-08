'use server'

import { revalidatePath } from 'next/cache'
import type { z } from 'zod'
import { activitySchema, adSchema, campaignSchema, checklistSchema, type ActivityInput, type AdInput, type CampaignInput } from '@/lib/planning/schemas'
import { activityTimes } from '@/lib/planning/times'
import { TEAM_TZ } from '@/lib/time'
import { createClient } from '@/lib/supabase/server'

/** Con `id` en el error, el elemento sí quedó creado: reintentar debe editarlo, no crear otro. */
export type PlanningResult = { ok: true; id: string } | { ok: false; error: string; id?: string }

const firstError = (error: z.ZodError) => error.issues[0]?.message ?? 'Revisa los datos.'
type Parent = 'activity_id' | 'campaign_id' | 'ad_plan_id'

/**
 * Los pendientes se guardan reemplazando la lista completa del elemento: primero se insertan los nuevos
 * y solo después se borran los anteriores, así un fallo nunca deja al elemento sin sus pendientes.
 */
async function replaceChecklist(parent: Parent, id: string, items: z.output<typeof checklistSchema>): Promise<boolean> {
  const supabase = await createClient()
  const { data: old, error: readError } = await supabase.from('checklist_items').select('id').eq(parent, id)
  if (readError) return false
  if (items.length && !(await insertChecklist(parent, id, items))) return false
  if (!old?.length) return true
  const { error } = await supabase.from('checklist_items').delete().in('id', old.map((o) => o.id))
  return !error
}

async function insertChecklist(parent: Parent, id: string, items: z.output<typeof checklistSchema>): Promise<boolean> {
  const supabase = await createClient()
  const { error } = await supabase.from('checklist_items').insert(
    items.map((item, position) => ({
      activity_id: parent === 'activity_id' ? id : null,
      campaign_id: parent === 'campaign_id' ? id : null,
      ad_plan_id: parent === 'ad_plan_id' ? id : null,
      text: item.text,
      done: item.done,
      assignee: item.assignee,
      position,
    })),
  )
  return !error
}

function done(id: string): PlanningResult {
  revalidatePath('/calendar')
  return { ok: true, id }
}

export async function saveActivity(input: ActivityInput): Promise<PlanningResult> {
  const parsed = activitySchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) }
  const v = parsed.data
  const supabase = await createClient()
  let tz = TEAM_TZ
  if (v.brandId) {
    const { data: brand } = await supabase.from('brands').select('timezone').eq('id', v.brandId).maybeSingle()
    if (!brand) return { ok: false, error: 'Marca no encontrada.' }
    tz = brand.timezone
  }
  const times = activityTimes(v, tz)
  if ('error' in times) return { ok: false, error: times.error }
  const row = {
    brand_id: v.brandId, campaign_id: v.campaignId, kind: v.kind, title: v.title, starts_at: times.startsAt, ends_at: times.endsAt,
    all_day: v.allDay, recurrence: v.recurrence, recurrence_until: v.recurrence === 'none' ? null : v.recurrenceUntil,
    location: v.location, color: v.color, assignees: v.assignees, notes: v.notes,
  }
  const { data, error } = v.id
    ? await supabase.from('activities').update(row).eq('id', v.id).select('id').single()
    : await supabase.from('activities').insert(row).select('id').single()
  if (error || !data) return { ok: false, error: 'No se pudo guardar la actividad.' }
  if (!(await replaceChecklist('activity_id', data.id, v.checklist))) {
    revalidatePath('/calendar')
    return { ok: false, error: 'Se guardó la actividad, pero no sus pendientes. Vuelve a guardar para reintentar.', id: data.id }
  }
  return done(data.id)
}

export async function saveCampaign(input: CampaignInput): Promise<PlanningResult> {
  const parsed = campaignSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) }
  const v = parsed.data
  const supabase = await createClient()
  const row = {
    brand_id: v.brandId, name: v.name, objective: v.objective, starts_on: v.startsOn, ends_on: v.endsOn,
    budget_mxn: v.budget, status: v.status, color: v.color, notes: v.notes,
  }
  const { data, error } = v.id
    ? await supabase.from('campaigns').update(row).eq('id', v.id).select('id').single()
    : await supabase.from('campaigns').insert(row).select('id').single()
  if (error || !data) return { ok: false, error: 'No se pudo guardar la campaña. Si cambiaste la marca, primero quita lo que ya tiene ligado.' }
  if (!(await replaceChecklist('campaign_id', data.id, v.checklist))) {
    revalidatePath('/calendar')
    return { ok: false, error: 'Se guardó la campaña, pero no sus pendientes. Vuelve a guardar para reintentar.', id: data.id }
  }
  return done(data.id)
}

export async function saveAd(input: AdInput): Promise<PlanningResult> {
  const parsed = adSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) }
  const v = parsed.data
  const supabase = await createClient()
  const row = {
    brand_id: v.brandId, campaign_id: v.campaignId, name: v.name, objective: v.objective, budget_type: v.budgetType, budget_mxn: v.budget,
    starts_on: v.startsOn, ends_on: v.endsOn, status: v.status, ads_manager_url: v.adsManagerUrl, notes: v.notes,
    ad_account_id: v.adAccountId, meta_campaign_id: v.metaCampaignId, meta_campaign_name: v.metaCampaignName,
  }
  const { data, error } = v.id
    ? await supabase.from('ad_plans').update(row).eq('id', v.id).select('id').single()
    : await supabase.from('ad_plans').insert(row).select('id').single()
  if (error || !data) return { ok: false, error: 'No se pudo guardar el anuncio.' }
  if (!(await replaceChecklist('ad_plan_id', data.id, v.checklist))) {
    revalidatePath('/calendar')
    return { ok: false, error: 'Se guardó el anuncio, pero no sus pendientes. Vuelve a guardar para reintentar.', id: data.id }
  }
  return done(data.id)
}

async function remove(table: 'activities' | 'campaigns' | 'ad_plans', id: string): Promise<PlanningResult> {
  const supabase = await createClient()
  const { error } = await supabase.from(table).delete().eq('id', id)
  return error ? { ok: false, error: 'No se pudo borrar.' } : done(id)
}

export async function deleteActivity(id: string) {
  return remove('activities', id)
}
export async function deleteCampaign(id: string) {
  return remove('campaigns', id)
}
export async function deleteAd(id: string) {
  return remove('ad_plans', id)
}
