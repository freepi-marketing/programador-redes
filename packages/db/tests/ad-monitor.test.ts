import { describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { admin, signedInClient } from './helpers'

const act = () => `act_${Math.floor(Math.random() * 1e12)}`

async function campaign(account: string, id = '123') {
  const { error } = await admin.from('ad_campaign_state').insert({ ad_account_external_id: account, campaign_id: id, name: 'C', effective_status: 'ACTIVE', running: true })
  expect(error).toBeNull()
}

describe('tope por campaña', () => {
  it('el equipo fija, cambia y quita; guarda quién', async () => {
    const account = act()
    await campaign(account)
    const team = await signedInClient({ allowed: true })
    expect((await team.rpc('set_ad_campaign_cap', { p_account: account, p_campaign: '123', p_cap: 1000 })).error).toBeNull()
    expect((await team.rpc('set_ad_campaign_cap', { p_account: account, p_campaign: '123', p_cap: 2000.555 })).error).toBeNull()
    const { data } = await team.from('ad_campaign_caps').select('monthly_cap, updated_by').eq('ad_account_external_id', account).single()
    expect(Number(data!.monthly_cap)).toBe(2000.56)
    expect(data!.updated_by).not.toBeNull()
    expect((await team.rpc('set_ad_campaign_cap', { p_account: account, p_campaign: '123', p_cap: null as never })).error).toBeNull()
    const { data: gone } = await team.from('ad_campaign_caps').select('campaign_id').eq('ad_account_external_id', account)
    expect(gone).toEqual([])
  })

  it('rechaza cero, negativos y campañas desconocidas', async () => {
    const account = act()
    await campaign(account)
    const team = await signedInClient({ allowed: true })
    expect((await team.rpc('set_ad_campaign_cap', { p_account: account, p_campaign: '123', p_cap: 0 })).error?.message).toContain('invalid_cap')
    expect((await team.rpc('set_ad_campaign_cap', { p_account: account, p_campaign: '123', p_cap: -5 })).error?.message).toContain('invalid_cap')
    expect((await team.rpc('set_ad_campaign_cap', { p_account: account, p_campaign: '999', p_cap: 5 })).error?.message).toContain('unknown_campaign')
  })

  it('fuera del equipo no puede', async () => {
    const account = act()
    await campaign(account)
    const outsider = await signedInClient({ allowed: false })
    expect((await outsider.rpc('set_ad_campaign_cap', { p_account: account, p_campaign: '123', p_cap: 5 })).error).not.toBeNull()
  })
})

describe('tablas de solo lectura para el equipo', () => {
  it('el equipo lee y no escribe; fuera del equipo no ve nada', async () => {
    const account = act()
    await campaign(account)
    const team = await signedInClient({ allowed: true })
    const outsider = await signedInClient({ allowed: false })
    const { data } = await team.from('ad_campaign_state').select('campaign_id').eq('ad_account_external_id', account)
    expect(data).toHaveLength(1)
    const { data: hidden } = await outsider.from('ad_campaign_state').select('campaign_id').eq('ad_account_external_id', account)
    expect(hidden).toEqual([])
    const writes = await Promise.all([
      team.from('ad_spend_daily').insert({ ad_account_external_id: account, campaign_id: '1', day: '2026-11-01', spend: 1, currency: 'MXN' }),
      team.from('ad_account_state').insert({ ad_account_external_id: account, currency: 'MXN', timezone_name: 'UTC', account_status: 1 }),
      team.from('ad_campaign_caps').insert({ ad_account_external_id: account, campaign_id: '123', monthly_cap: 5 }),
      team.from('ad_post_links').insert({ ad_account_external_id: account, ad_id: '1', mapping: 'ok' }),
    ])
    for (const w of writes) expect(w.error).not.toBeNull()
  })
})

describe('avisos', () => {
  it('acepta los tipos nuevos', async () => {
    for (const kind of ['ad_baseline', 'ad_summary', 'ad_cap', 'ad_plan_budget', 'ad_account_problem', 'ad_campaign_stopped']) {
      const entity = randomUUID()
      expect((await admin.from('notifications_sent').insert({ kind, entity })).error).toBeNull()
      await admin.from('notifications_sent').delete().eq('kind', kind).eq('entity', entity)
    }
  })

  it('el comentario pendiente de un anuncio trae su nombre; el orgánico no', async () => {
    const { data: brand } = await admin.from('brands').insert({ name: `Prueba A ${randomUUID().slice(0, 8)}` }).select('id').single()
    const { data: acc } = await admin.from('social_accounts').insert({ brand_id: brand!.id, network: 'facebook', external_id: randomUUID(), display_name: 'P' }).select('id').single()
    const base = { social_account_id: acc!.id, brand_id: brand!.id, published_at: new Date().toISOString() }
    await admin.from('comment_posts').insert([{ ...base, external_post_id: 'ad', is_ad: true, ad_name: 'Anuncio Uno' }, { ...base, external_post_id: 'org', is_ad: false, ad_name: null }])
    const c = { social_account_id: acc!.id, brand_id: brand!.id, commented_at: new Date().toISOString() }
    await admin.from('post_comments').insert([{ ...c, external_comment_id: 'c-ad', external_post_id: 'ad' }, { ...c, external_comment_id: 'c-org', external_post_id: 'org' }])
    const { data } = await admin.from('telegram_pending_comments').select('entity, ad_name').eq('brand', (await admin.from('brands').select('name').eq('id', brand!.id).single()).data!.name)
    const byEnd = new Map((data ?? []).map((r) => [r.entity!.split(':').at(-1), r.ad_name]))
    expect(byEnd.get('c-ad')).toBe('Anuncio Uno')
    expect(byEnd.get('c-org')).toBeNull()
    await admin.from('brands').delete().eq('id', brand!.id)
  })
})
