import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { adMonitor, adsUsage, fromMinorUnits } from '../../src/meta/ad-monitor'
import { createGraphClient, DEFAULT_GRAPH_VERSION, GraphError } from '../../src/meta/graph'
import { server, useMsw } from '../msw'

useMsw()
const G = `https://graph.facebook.com/${DEFAULT_GRAPH_VERSION}`
const reader = () => adMonitor(createGraphClient(), 'T', 'act_1')

describe('unidades', () => {
  it('MXN en centavos; monedas con offset 1 sin dividir', () => {
    expect(fromMinorUnits('11881429', 'MXN')).toBe(118814.29)
    expect(fromMinorUnits('96143', 'MXN')).toBe(961.43)
    expect(fromMinorUnits('5000', 'JPY')).toBe(5000)
    expect(fromMinorUnits('5000', 'CLP')).toBe(5000)
    expect(fromMinorUnits('100', 'USD')).toBe(1)
  })
  it('sin dato queda null, nunca 0', () => {
    expect(fromMinorUnits(undefined, 'MXN')).toBeNull()
    expect(fromMinorUnits('', 'MXN')).toBeNull()
    expect(fromMinorUnits('abc', 'MXN')).toBeNull()
  })
})

describe('cuenta', () => {
  it('lee campos y convierte; spend_cap 0 es sin tope', async () => {
    let fields: string | null = null
    server.use(http.get(`${G}/act_1`, ({ request }) => {
      fields = new URL(request.url).searchParams.get('fields')
      return HttpResponse.json({ currency: 'MXN', timezone_name: 'America/Mexico_City', account_status: 3, amount_spent: '11881429', spend_cap: '0', balance: '96143' })
    }))
    expect(await reader().account()).toEqual({ currency: 'MXN', timezoneName: 'America/Mexico_City', accountStatus: 3, amountSpent: 118814.29, spendCap: null, balance: 961.43 })
    expect(fields).toBe('currency,timezone_name,account_status,amount_spent,spend_cap,balance')
  })
})

describe('gasto', () => {
  it('pide por campaña y día; spend ya viene en unidades mayores', async () => {
    let params = new URLSearchParams()
    server.use(http.get(`${G}/act_1/insights`, ({ request }) => {
      params = new URL(request.url).searchParams
      return HttpResponse.json({ data: [{ campaign_id: '9', campaign_name: 'C', spend: '134.95', account_currency: 'MXN', date_start: '2026-11-01', date_stop: '2026-11-01' }] })
    }))
    expect(await reader().campaignSpend('2026-10-25', '2026-11-01')).toEqual({ complete: true, rows: [{ campaignId: '9', campaignName: 'C', day: '2026-11-01', spend: 134.95, currency: 'MXN' }] })
    expect(params.get('level')).toBe('campaign')
    expect(params.get('time_increment')).toBe('1')
    expect(JSON.parse(params.get('time_range')!)).toEqual({ since: '2026-10-25', until: '2026-11-01' })
  })

  it('sigue la paginación sin el token de paging.next', async () => {
    const seen: (string | null)[] = []
    server.use(http.get(`${G}/act_1/insights`, ({ request }) => {
      const after = new URL(request.url).searchParams.get('after')
      seen.push(after)
      if (after) return HttpResponse.json({ data: [{ campaign_id: '2', campaign_name: 'B', spend: '2', account_currency: 'MXN', date_start: '2026-11-01' }] })
      return HttpResponse.json({ data: [{ campaign_id: '1', campaign_name: 'A', spend: '1', account_currency: 'MXN', date_start: '2026-11-01' }], paging: { next: 'https://evil.test/x?after=abc&access_token=OTRO' } })
    }))
    expect((await reader().campaignSpend('2026-11-01', '2026-11-01')).rows.map((r) => r.campaignId)).toEqual(['1', '2'])
    expect(seen).toEqual([null, 'abc'])
  })
})

describe('campañas', () => {
  it('convierte presupuestos con la moneda y dice si la lista está completa', async () => {
    server.use(http.get(`${G}/act_1/campaigns`, () => HttpResponse.json({ data: [{ id: '9', name: 'C', effective_status: 'ACTIVE', daily_budget: '50000', stop_time: '2026-12-01T00:00:00-0600' }] })))
    expect(await reader().campaigns('MXN')).toEqual({ complete: true, campaigns: [{ id: '9', name: 'C', effectiveStatus: 'ACTIVE', dailyBudget: 500, lifetimeBudget: null, stopTime: '2026-12-01T00:00:00-0600' }] })
  })
})

describe('anuncios', () => {
  const raw = { id: 'a1', name: 'Uno', effective_status: 'ACTIVE', created_time: '2026-10-01T00:00:00+0000', creative: { effective_object_story_id: '55_77', effective_instagram_media_id: 'm1', source_instagram_media_id: 'org1', instagram_user_id: 'ig1' } }

  it('solo activos; el medio de origen manda para no duplicar el orgánico', async () => {
    let params = new URLSearchParams()
    server.use(http.get(`${G}/act_1/ads`, ({ request }) => { params = new URL(request.url).searchParams; return HttpResponse.json({ data: [raw] }) }))
    expect(await reader().activeAds()).toEqual([{ adId: 'a1', name: 'Uno', effectiveStatus: 'ACTIVE', createdTime: '2026-10-01T00:00:00+0000', storyId: '55_77', instagramMediaId: 'org1', instagramUserId: 'ig1' }])
    expect(params.get('effective_status')).toBe('["ACTIVE"]')
  })

  it('creativo sin ids queda en null', async () => {
    server.use(http.get(`${G}/act_1/ads`, () => HttpResponse.json({ data: [{ id: 'a2', name: 'Historia', effective_status: 'ACTIVE', creative: {} }] })))
    expect((await reader().activeAds())[0]).toMatchObject({ storyId: null, instagramMediaId: null, instagramUserId: null })
  })

  it('si Meta rechaza los campos no confirmados, reintenta con los confirmados', async () => {
    const asked: string[] = []
    server.use(http.get(`${G}/act_1/ads`, ({ request }) => {
      const fields = new URL(request.url).searchParams.get('fields')!
      asked.push(fields)
      if (fields.includes('instagram_user_id')) return HttpResponse.json({ error: { code: 100, message: '(#100) Tried accessing nonexisting field (instagram_user_id)' } }, { status: 400 })
      return HttpResponse.json({ data: [{ id: 'a1', name: 'U', effective_status: 'ACTIVE', creative: { effective_instagram_media_id: 'm1' } }] })
    }))
    const r = reader()
    expect((await r.activeAds())[0]!.instagramMediaId).toBe('m1')
    await r.activeAds()
    expect(asked.filter((f) => f.includes('instagram_user_id'))).toHaveLength(1)
    expect(asked).toHaveLength(3)
  })

  it('un error de token no se reintenta', async () => {
    server.use(http.get(`${G}/act_1/ads`, () => HttpResponse.json({ error: { code: 190, message: 'x' } }, { status: 400 })))
    await expect(reader().activeAds()).rejects.toBeInstanceOf(GraphError)
  })

  it('anuncios con gasto en 30 días: ignora los de cero', async () => {
    let params = new URLSearchParams()
    server.use(http.get(`${G}/act_1/insights`, ({ request }) => { params = new URL(request.url).searchParams; return HttpResponse.json({ data: [{ ad_id: 'a1', spend: '5' }, { ad_id: 'a2', spend: '0' }] }) }))
    expect(await reader().adsWithRecentSpend()).toEqual(['a1'])
    expect(params.get('level')).toBe('ad')
    expect(params.get('date_preset')).toBe('last_30d')
  })

  it('pide por ids de 50 en 50', async () => {
    const sizes: number[] = []
    server.use(http.get(`${G}/`, ({ request }) => {
      const ids = new URL(request.url).searchParams.get('ids')!.split(',')
      sizes.push(ids.length)
      return HttpResponse.json(Object.fromEntries(ids.map((id) => [id, { id, name: id, effective_status: 'PAUSED', creative: {} }])))
    }))
    const { ads } = await reader().adsByIds(Array.from({ length: 60 }, (_, i) => `a${i}`))
    expect(ads).toHaveLength(60)
    expect(sizes).toEqual([50, 10])
  })
})

describe('anuncios por id con fallas', () => {
  const raw = (id: string) => ({ id, name: id, effective_status: 'PAUSED', creative: {} })
  const bad = (code: number, message = 'no existe') => HttpResponse.json({ error: { code, message } }, { status: 400 })

  it('un id malo se aísla y los demás se leen', async () => {
    server.use(
      http.get(`${G}/`, ({ request }) => {
        const ids = new URL(request.url).searchParams.get('ids')!.split(',')
        return ids.includes('malo') ? bad(100) : HttpResponse.json(Object.fromEntries(ids.map((id) => [id, raw(id)])))
      }),
      http.get(`${G}/malo`, () => bad(100)),
      http.get(`${G}/a3`, () => HttpResponse.json(raw('a3'))),
    )
    const result = await reader().adsByIds(['a1', 'a2', 'a3', 'malo'])
    expect(result.ads.map((a) => a.adId).sort()).toEqual(['a1', 'a2', 'a3'])
    expect(result.failed).toEqual(['malo'])
    expect(result.stopped).toBe(false)
  })

  it('un 100 que no habla de campos no se toma como rechazo de campos', async () => {
    const asked: string[] = []
    server.use(http.get(`${G}/act_1/ads`, ({ request }) => { asked.push(new URL(request.url).searchParams.get('fields')!); return bad(100, 'Invalid parameter') }))
    await expect(reader().activeAds()).rejects.toBeInstanceOf(GraphError)
    expect(asked).toHaveLength(1)
  })

  it('10/200 sobre un lote se detiene sin partir', async () => {
    let calls = 0
    server.use(http.get(`${G}/`, () => { calls++; return bad(200, 'sin permiso') }))
    const result = await reader().adsByIds(['a1', 'a2', 'a3', 'a4'])
    expect(calls).toBe(1)
    expect(result).toEqual({ ads: [], failed: [], stopped: true })
  })
})

describe('uso', () => {
  const res = (headers: Record<string, string>) => new Response(null, { headers })
  it('toma el mayor de los encabezados de anuncios', () => {
    expect(adsUsage(res({}))).toBe(0)
    expect(adsUsage(res({ 'x-ad-account-usage': JSON.stringify({ acc_id_util_pct: 80 }) }))).toBe(80)
    expect(adsUsage(res({ 'x-fb-ads-insights-throttle': JSON.stringify({ app_id_util_pct: 10, acc_id_util_pct: 90 }) }))).toBe(90)
    expect(adsUsage(res({ 'x-business-use-case-usage': JSON.stringify({ a: [{ call_count: 77 }] }), 'x-ad-account-usage': 'mal' }))).toBe(77)
  })
  it('marca overQuota al pasar de 75', async () => {
    server.use(http.get(`${G}/act_1/ads`, () => HttpResponse.json({ data: [] }, { headers: { 'x-ad-account-usage': JSON.stringify({ acc_id_util_pct: 76 }) } })))
    const r = reader()
    expect(r.overQuota()).toBe(false)
    await r.activeAds()
    expect(r.overQuota()).toBe(true)
  })
})
