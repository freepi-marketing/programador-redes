import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { admin, signedInClient } from './helpers'

let team: Awaited<ReturnType<typeof signedInClient>>
let brandId: string
const account = `act_${randomUUID().slice(0, 8)}`

beforeAll(async () => {
  team = await signedInClient({ allowed: true })
  const { data } = await admin.from('brands').insert({ name: `Prueba P ${randomUUID().slice(0, 8)}` }).select('id').single()
  brandId = data!.id
  await admin.from('ad_campaign_state').insert([
    { ad_account_external_id: account, campaign_id: 'c1', name: 'Uno', effective_status: 'ACTIVE', running: true },
    { ad_account_external_id: account, campaign_id: 'c2', name: 'Dos', effective_status: 'PAUSED', running: false },
  ])
  await admin.from('ad_spend_daily').insert([
    { ad_account_external_id: account, campaign_id: 'c1', day: '2026-11-01', spend: 100, currency: 'MXN' },
    { ad_account_external_id: account, campaign_id: 'c1', day: '2099-01-01', spend: 50, currency: 'MXN' },
    { ad_account_external_id: account, campaign_id: 'c2', day: '2026-11-02', spend: 30, currency: 'MXN' },
    { ad_account_external_id: account, campaign_id: 'c1', day: '2026-10-31', spend: 999, currency: 'MXN' },
  ])
})

const data = (extra: Record<string, unknown> = {}) => ({ brand_id: brandId, name: 'SEAL NOV', platform: 'meta', price: 2000, commission_pct: 20, budget: 1600, starts_on: '2026-11-01', ends_on: '2026-11-03', ...extra })
const both = [{ account, campaign: 'c1' }, { account, campaign: 'c2' }]
const cost = async (id: string) => (await admin.from('pauta_costs').select('*').eq('pauta_id', id).single()).data!

describe('pautas', () => {
  it('suma el gasto de sus campañas solo entre inicio y fin', async () => {
    const { data: id, error } = await team.rpc('save_pauta', { p_id: null, p_data: data(), p_campaigns: both })
    expect(error).toBeNull()
    const c = await cost(id!)
    expect(Number(c.cost)).toBe(130)
    expect(c.campaigns).toBe(2)
    expect(c.running).toBe(true)
  })

  it('el costo manual manda y editar reemplaza las campañas', async () => {
    const { data: id } = await team.rpc('save_pauta', { p_id: null, p_data: data(), p_campaigns: both })
    // Sin fin cuenta hasta hoy; con fin, hasta el fin.
    await team.rpc('save_pauta', { p_id: id, p_data: data({ ends_on: null }), p_campaigns: [{ account, campaign: 'c1' }] })
    expect(Number((await cost(id!)).cost)).toBe(100)
    await team.rpc('save_pauta', { p_id: id, p_data: data({ ends_on: '2099-12-31' }), p_campaigns: [{ account, campaign: 'c1' }] })
    expect(Number((await cost(id!)).cost)).toBe(150)
    await team.rpc('save_pauta', { p_id: id, p_data: data({ manual_cost: 10 }), p_campaigns: [] })
    const c = await cost(id!)
    expect(Number(c.cost)).toBe(10)
    expect(c.campaigns).toBe(0)
  })

  it('las internas no guardan comisión y cambiar el presupuesto marca la fecha', async () => {
    const { data: id } = await team.rpc('save_pauta', { p_id: null, p_data: data({ internal: true }), p_campaigns: [] })
    const before = (await admin.from('pautas').select('commission_pct, budget_changed_at').eq('id', id!).single()).data!
    expect(before.commission_pct).toBeNull()
    expect(before.budget_changed_at).toBeNull()
    await team.rpc('save_pauta', { p_id: id, p_data: data({ internal: true, budget: 1700 }), p_campaigns: [] })
    expect((await admin.from('pautas').select('budget_changed_at').eq('id', id!).single()).data!.budget_changed_at).not.toBeNull()
  })

  it('las importadas de clientes viejos se ven pero no se editan ni se borran', async () => {
    const { data: legacy } = await admin.from('pautas').insert({ legacy_client: 'Cliente viejo', name: 'X', platform: 'meta', price: 1, imported: true }).select('id').single()
    expect((await team.from('pautas').select('id').eq('id', legacy!.id)).data).toHaveLength(1)
    const { error } = await team.rpc('save_pauta', { p_id: legacy!.id, p_data: data(), p_campaigns: [] })
    expect(error).not.toBeNull()
    await team.from('pautas').delete().eq('id', legacy!.id)
    expect((await admin.from('pautas').select('id').eq('id', legacy!.id)).data).toHaveLength(1)
  })

  it('alguien fuera del equipo no ve ni guarda pautas', async () => {
    const outsider = await signedInClient({ allowed: false })
    expect((await outsider.from('pautas').select('id')).data).toEqual([])
    const { error } = await outsider.rpc('save_pauta', { p_id: null, p_data: data(), p_campaigns: [] })
    expect(error).not.toBeNull()
  })

  it('cambiar fechas o campañas pide releer el gasto en Meta', async () => {
    const { data: id } = await team.rpc('save_pauta', { p_id: null, p_data: data(), p_campaigns: [{ account, campaign: 'c1' }] })
    const synced = async () => (await admin.from('pautas').select('spend_synced_at').eq('id', id!).single()).data!.spend_synced_at
    const mark = () => admin.from('pautas').update({ spend_synced_at: new Date().toISOString() }).eq('id', id!)
    await mark()
    expect(await synced()).not.toBeNull()
    await team.rpc('save_pauta', { p_id: id, p_data: data({ name: 'Otro nombre' }), p_campaigns: [{ account, campaign: 'c1' }] })
    // Guardar vuelve a ligar las campañas: también pide releer.
    expect(await synced()).toBeNull()
    await mark()
    await admin.from('pautas').update({ ends_on: '2026-11-04' }).eq('id', id!)
    expect(await synced()).toBeNull()
  })
})
