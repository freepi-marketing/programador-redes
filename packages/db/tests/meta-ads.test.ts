import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../src/types'
import { upsertAdAccount } from '../src/ad-accounts'
import { readSecret } from '../src/vault'
import { admin, signedInClient } from './helpers'

let member: SupabaseClient<Database>
beforeAll(async () => {
  member = await signedInClient({ allowed: true })
})

async function brand() {
  const { data } = await admin.from('brands').insert({ name: `Prueba ads ${randomUUID().slice(0, 8)}` }).select('id').single()
  return data!.id
}
const account = (brandId: string) =>
  upsertAdAccount(admin, { brandId, externalId: `act_${Date.now()}${Math.floor(Math.random() * 1000)}`, name: 'Cuenta', currency: 'MXN', accessToken: 'TOKEN-1', tokenExpiresAt: new Date(Date.now() + 86400000) })
async function adPlan(brandId: string, extra: Record<string, unknown> = {}) {
  const { data, error } = await admin
    .from('ad_plans')
    .insert({ brand_id: brandId, name: 'Leads', objective: 'leads', budget_mxn: 300, starts_on: '2026-11-01', ...extra })
    .select('id')
    .single()
  if (error) throw error
  return data!.id
}

describe('cuentas publicitarias y resultados', () => {
  it('upsertAdAccount crea y reconecta sin duplicar, reemplazando el secreto', async () => {
    const brandId = await brand()
    const externalId = `act_${Date.now()}`
    const first = await upsertAdAccount(admin, { brandId, externalId, name: 'A', currency: 'MXN', accessToken: 'T1', tokenExpiresAt: null })
    const { data: before } = await admin.from('ad_accounts').select('access_token_secret_id').eq('id', first).single()
    const second = await upsertAdAccount(admin, { brandId, externalId, name: 'A2', currency: 'MXN', accessToken: 'T2', tokenExpiresAt: null })
    expect(second).toBe(first)
    const { data: after } = await admin.from('ad_accounts').select('name, access_token_secret_id, status').eq('id', first).single()
    expect(after).toMatchObject({ name: 'A2', status: 'active' })
    expect(await readSecret(admin, after!.access_token_secret_id)).toBe('T2')
    expect(await readSecret(admin, before!.access_token_secret_id)).toBeNull()
  })

  it('el equipo lee la cuenta sin el id del secreto y no puede escribir', async () => {
    const brandId = await brand()
    await account(brandId)
    const { data, error } = await member.from('ad_accounts').select('id, name, currency, status').eq('brand_id', brandId)
    expect(error).toBeNull()
    expect(data).toHaveLength(1)
    const secret = await member.from('ad_accounts').select('access_token_secret_id').eq('brand_id', brandId)
    expect(secret.error).not.toBeNull()
    const insert = await member.from('ad_accounts').insert({ brand_id: brandId, external_id: 'act_1', name: 'x', currency: 'MXN', access_token_secret_id: randomUUID() })
    expect(insert.error).not.toBeNull()
  })

  it('los resultados son de solo lectura para el equipo', async () => {
    const brandId = await brand()
    const adId = await adPlan(brandId)
    const { error } = await admin.from('ad_insights_daily').insert({ ad_plan_id: adId, day: '2026-11-01', spend: 100 })
    expect(error).toBeNull()
    const { data } = await member.from('ad_insights_daily').select('spend').eq('ad_plan_id', adId)
    expect(data).toEqual([{ spend: 100 }])
    const write = await member.from('ad_insights_totals').insert({ ad_plan_id: adId, date_start: '2026-11-01', date_stop: '2026-11-02' })
    expect(write.error).not.toBeNull()
  })

  it('un anuncio no puede usar la cuenta publicitaria de otra marca', async () => {
    const [a, b] = [await brand(), await brand()]
    const accountOfB = await account(b)
    const adId = await adPlan(a)
    const { error } = await member.from('ad_plans').update({ ad_account_id: accountOfB, meta_campaign_id: '123' }).eq('id', adId)
    expect(error).not.toBeNull()
  })

  it('cambiar la campaña de Meta borra los resultados viejos', async () => {
    const brandId = await brand()
    const accountId = await account(brandId)
    const adId = await adPlan(brandId, { ad_account_id: accountId, meta_campaign_id: '111' })
    await admin.from('ad_insights_daily').insert({ ad_plan_id: adId, day: '2026-11-01', spend: 5 })
    await admin.from('ad_insights_totals').insert({ ad_plan_id: adId, date_start: '2026-11-01', date_stop: '2026-11-01', spend: 5 })
    await admin.from('ad_plans').update({ insights_synced_at: new Date().toISOString() }).eq('id', adId)
    const { error } = await member.from('ad_plans').update({ meta_campaign_id: '222', meta_campaign_name: 'Otra' }).eq('id', adId)
    expect(error).toBeNull()
    expect((await admin.from('ad_insights_daily').select('day').eq('ad_plan_id', adId)).data).toEqual([])
    expect((await admin.from('ad_insights_totals').select('ad_plan_id').eq('ad_plan_id', adId)).data).toEqual([])
    expect((await admin.from('ad_plans').select('insights_synced_at').eq('id', adId).single()).data!.insights_synced_at).toBeNull()
  })

  it('al quitar la cuenta, el anuncio se queda sin cuenta y el secreto se borra', async () => {
    const brandId = await brand()
    const accountId = await account(brandId)
    const { data: acc } = await admin.from('ad_accounts').select('access_token_secret_id').eq('id', accountId).single()
    const adId = await adPlan(brandId, { ad_account_id: accountId, meta_campaign_id: '111' })
    await admin.from('ad_accounts').delete().eq('id', accountId)
    const { data } = await admin.from('ad_plans').select('ad_account_id, meta_campaign_id, meta_campaign_name').eq('id', adId).single()
    expect(data!.ad_account_id).toBeNull()
    expect(data!.meta_campaign_id).toBeNull()
    expect(await readSecret(admin, acc!.access_token_secret_id)).toBeNull()
  })

  it('sin cuenta, el anuncio sigue editable', async () => {
    const brandId = await brand()
    const accountId = await account(brandId)
    const adId = await adPlan(brandId, { ad_account_id: accountId, meta_campaign_id: '111', meta_campaign_name: 'C' })
    await admin.from('ad_accounts').delete().eq('id', accountId)
    const { error } = await member.from('ad_plans').update({ name: 'Otro nombre' }).eq('id', adId)
    expect(error).toBeNull()
    const { data } = await admin.from('ad_plans').select('meta_campaign_name').eq('id', adId).single()
    expect(data!.meta_campaign_name).toBeNull()
  })

  it('reconectar la cuenta limpia el error y pide sincronizar sus anuncios', async () => {
    const brandId = await brand()
    const externalId = `act_${Date.now()}9`
    const accountId = await upsertAdAccount(admin, { brandId, externalId, name: 'A', currency: 'MXN', accessToken: 'T1', tokenExpiresAt: null })
    const adId = await adPlan(brandId, { ad_account_id: accountId, meta_campaign_id: '111', insights_error: 'Reconecta', insights_synced_at: new Date().toISOString() })
    await upsertAdAccount(admin, { brandId, externalId, name: 'A', currency: 'MXN', accessToken: 'T2', tokenExpiresAt: null })
    const { data } = await admin.from('ad_plans').select('insights_error, insights_synced_at').eq('id', adId).single()
    expect(data).toEqual({ insights_error: null, insights_synced_at: null })
  })

  it('una métrica sin dato queda en null, nunca en 0', async () => {
    const brandId = await brand()
    const adId = await adPlan(brandId)
    await admin.from('ad_insights_daily').insert({ ad_plan_id: adId, day: '2026-11-01' })
    await admin.from('ad_insights_totals').insert({ ad_plan_id: adId, date_start: '2026-11-01', date_stop: '2026-11-01' })
    const { data: daily } = await admin.from('ad_insights_daily').select('spend, leads').eq('ad_plan_id', adId).single()
    const { data: totals } = await admin.from('ad_insights_totals').select('reach, purchases').eq('ad_plan_id', adId).single()
    expect(daily).toEqual({ spend: null, leads: null })
    expect(totals).toEqual({ reach: null, purchases: null })
  })

  it('el equipo puede pedir "actualizar ahora"', async () => {
    const brandId = await brand()
    const adId = await adPlan(brandId)
    const { error } = await member.from('ad_plans').update({ insights_requested_at: new Date().toISOString() }).eq('id', adId)
    expect(error).toBeNull()
  })
})
