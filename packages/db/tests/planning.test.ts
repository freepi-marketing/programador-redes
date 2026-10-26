import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../src/types'
import { admin, signedInClient } from './helpers'

let member: SupabaseClient<Database>
let outsider: SupabaseClient<Database>
beforeAll(async () => {
  member = await signedInClient({ allowed: true })
  outsider = await signedInClient({ allowed: false })
})

async function brand() {
  const { data } = await admin.from('brands').insert({ name: `Prueba plan ${randomUUID().slice(0, 8)}` }).select('id').single()
  return data!.id
}
async function campaign(brandId: string) {
  const { data, error } = await admin
    .from('campaigns')
    .insert({ brand_id: brandId, name: 'Buen Fin', starts_on: '2026-11-13', ends_on: '2026-11-20' })
    .select('id')
    .single()
  if (error) throw error
  return data!.id
}

describe('planeación', () => {
  it('un miembro crea, edita y borra actividad, campaña, anuncio y pendientes', async () => {
    const brandId = await brand()
    const { data: c, error: ce } = await member
      .from('campaigns')
      .insert({ brand_id: brandId, name: 'Lanzamiento', starts_on: '2026-11-01', ends_on: '2026-11-30', budget_mxn: 5000 })
      .select('id')
      .single()
    expect(ce).toBeNull()
    const { data: a, error: ae } = await member
      .from('activities')
      .insert({ brand_id: brandId, campaign_id: c!.id, kind: 'junta', title: 'Arranque', starts_at: '2026-11-02T16:00:00Z', recurrence: 'weekly' })
      .select('id')
      .single()
    expect(ae).toBeNull()
    const { error: ade } = await member
      .from('ad_plans')
      .insert({ brand_id: brandId, campaign_id: c!.id, name: 'Leads', objective: 'leads', budget_mxn: 300, starts_on: '2026-11-05' })
    expect(ade).toBeNull()
    const { error: ie } = await member.from('checklist_items').insert({ activity_id: a!.id, text: 'Definir oferta' })
    expect(ie).toBeNull()
    const { error: ue } = await member.from('activities').update({ title: 'Arranque v2' }).eq('id', a!.id)
    expect(ue).toBeNull()
    const { error: de } = await member.from('activities').delete().eq('id', a!.id)
    expect(de).toBeNull()
    const { data: left } = await admin.from('checklist_items').select('id').eq('activity_id', a!.id)
    expect(left).toEqual([])
  })

  it('el equipo no puede poner otro autor', async () => {
    const brandId = await brand()
    const { data: { user } } = await member.auth.getUser()
    const spoofed = await member
      .from('campaigns')
      .insert({ brand_id: brandId, name: 'x', starts_on: '2026-11-01', ends_on: '2026-11-02', created_by: randomUUID() })
    expect(spoofed.error).not.toBeNull()
    const { data: c, error } = await member.from('campaigns').insert({ brand_id: brandId, name: 'x', starts_on: '2026-11-01', ends_on: '2026-11-02' }).select('id, created_by').single()
    expect(error).toBeNull()
    expect(c!.created_by).toBe(user!.id)
    expect((await member.from('campaigns').update({ created_by: null }).eq('id', c!.id)).error).not.toBeNull()
  })

  it('un correo con parte local larga recibe un nombre recortado', async () => {
    const email = `${'a'.repeat(70)}-${randomUUID().slice(0, 8)}@example.com`
    expect((await member.rpc('add_team_member', { p_email: email })).error).toBeNull()
    const { data } = await admin.from('team_profiles').select('display_name').eq('email', email).single()
    expect(data!.display_name).toHaveLength(60)
    expect((await member.rpc('remove_team_member', { p_email: email })).error).toBeNull()
  })

  it('alguien fuera del equipo no ve ni crea nada', async () => {
    const brandId = await brand()
    await campaign(brandId)
    const { data } = await outsider.from('campaigns').select('id').eq('brand_id', brandId)
    expect(data).toEqual([])
    const { error } = await outsider.from('activities').insert({ kind: 'tarea', title: 'x', starts_at: '2026-11-02T16:00:00Z' })
    expect(error).not.toBeNull()
  })

  it('un pendiente tiene exactamente un padre', async () => {
    const brandId = await brand()
    const campaignId = await campaign(brandId)
    const { data: a } = await admin.from('activities').insert({ brand_id: brandId, kind: 'tarea', title: 't', starts_at: '2026-11-02T16:00:00Z' }).select('id').single()
    const both = await admin.from('checklist_items').insert({ activity_id: a!.id, campaign_id: campaignId, text: 'x' })
    expect(both.error).not.toBeNull()
    const none = await admin.from('checklist_items').insert({ text: 'x' })
    expect(none.error).not.toBeNull()
  })

  it('no se puede usar una campaña de otra marca', async () => {
    const [a, b] = [await brand(), await brand()]
    const campaignOfB = await campaign(b)
    const { error } = await member.from('ad_plans').insert({ brand_id: a, campaign_id: campaignOfB, name: 'x', objective: 'traffic', budget_mxn: 1, starts_on: '2026-11-05' })
    expect(error).not.toBeNull()
    const noBrand = await member.from('activities').insert({ campaign_id: campaignOfB, kind: 'tarea', title: 'x', starts_at: '2026-11-02T16:00:00Z' })
    expect(noBrand.error).not.toBeNull()
  })

  it('al borrar la campaña, sus elementos se quedan sin campaña', async () => {
    const brandId = await brand()
    const campaignId = await campaign(brandId)
    const { data: ad } = await admin
      .from('ad_plans')
      .insert({ brand_id: brandId, campaign_id: campaignId, name: 'x', objective: 'sales', budget_mxn: 1, starts_on: '2026-11-05' })
      .select('id')
      .single()
    await admin.from('campaigns').delete().eq('id', campaignId)
    const { data } = await admin.from('ad_plans').select('brand_id, campaign_id').eq('id', ad!.id).single()
    expect(data).toEqual({ brand_id: brandId, campaign_id: null })
  })

  it('set_post_campaign liga una publicación ya publicada y rechaza otra marca', async () => {
    const [a, b] = [await brand(), await brand()]
    const campaignOfA = await campaign(a)
    const campaignOfB = await campaign(b)
    const { data: post } = await admin.from('posts').insert({ brand_id: a, base_caption: 'x' }).select('id').single()
    const { data: account } = await admin
      .from('social_accounts')
      .insert({ brand_id: a, network: 'instagram', external_id: randomUUID(), display_name: '@a' })
      .select('id')
      .single()
    await admin.from('post_targets').insert({ post_id: post!.id, brand_id: a, social_account_id: account!.id, format: 'post', status: 'published' })
    const ok = await member.rpc('set_post_campaign', { p_post_id: post!.id, p_campaign_id: campaignOfA })
    expect(ok.error).toBeNull()
    const { data: linked } = await admin.from('posts').select('campaign_id').eq('id', post!.id).single()
    expect(linked!.campaign_id).toBe(campaignOfA)
    const bad = await member.rpc('set_post_campaign', { p_post_id: post!.id, p_campaign_id: campaignOfB })
    expect(bad.error).not.toBeNull()
    const cleared = await member.rpc('set_post_campaign', { p_post_id: post!.id })
    expect(cleared.error).toBeNull()
    const denied = await outsider.rpc('set_post_campaign', { p_post_id: post!.id, p_campaign_id: campaignOfA })
    expect(denied.error).not.toBeNull()
  })

  it('equipo: agregar, renombrar, listar, quitar y no quitarse a sí mismo', async () => {
    const email = `nuevo-${randomUUID().slice(0, 8)}@example.com`
    expect((await member.rpc('add_team_member', { p_email: ` ${email.toUpperCase()} `, p_name: 'Ana' })).error).toBeNull()
    expect((await member.rpc('add_team_member', { p_email: email, p_name: 'Ana Pérez' })).error).toBeNull()
    const { data: team } = await member.rpc('list_team')
    expect(team!.find((m) => m.email === email)).toMatchObject({ display_name: 'Ana Pérez', joined: false })
    expect((await member.rpc('add_team_member', { p_email: 'no-es-correo', p_name: '' })).error).not.toBeNull()
    const { data: { user } } = await member.auth.getUser()
    expect((await member.rpc('remove_team_member', { p_email: user!.email! })).error).not.toBeNull()
    expect((await member.rpc('remove_team_member', { p_email: email })).error).toBeNull()
    const { data: gone } = await admin.from('allowed_emails').select('email').eq('email', email)
    expect(gone).toEqual([])
    expect((await outsider.rpc('add_team_member', { p_email: 'x@example.com', p_name: 'x' })).error).not.toBeNull()
    expect((await outsider.rpc('list_team')).data ?? []).toEqual([])
  })
})
