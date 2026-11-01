import { describe, expect, it } from 'vitest'
import { buildSpendView, exactMoney, parseCap } from './spend'

const nowIso = '2026-11-15T18:00:00Z'
const state = (extra = {}) => ({ ad_account_external_id: 'act_1', currency: 'MXN', timezone_name: 'America/Mexico_City', account_status: 1, balance: 961.43, synced_at: nowIso, error: null, ...extra })
const day = (campaign: string, d: string, spend: number) => ({ ad_account_external_id: 'act_1', campaign_id: campaign, day: d, spend, campaign_name: `C${campaign}`, currency: 'MXN' })
const campaign = (id: string, extra = {}) => ({ ad_account_external_id: 'act_1', campaign_id: id, name: `Campaña ${id}`, effective_status: 'ACTIVE', running: true, ...extra })
const accounts = [{ external_id: 'act_1', name: 'Freepi Ads', brand_id: 'b1' }, { external_id: 'act_1', name: 'Freepi Ads', brand_id: 'b2' }, { external_id: 'act_1', name: 'Freepi Ads', brand_id: 'b3' }]
const base = { accounts, states: [state()], campaigns: [], spend: [], caps: [], scans: [] }

describe('buildSpendView', () => {
  it('una cuenta en tres marcas es una sola, con el total sin repetir', () => {
    const view = buildSpendView({ ...base, spend: [day('9', '2026-11-15', 100)] }, nowIso, null)
    expect(view).toHaveLength(1)
    expect(view[0]!.brandIds).toEqual(['b1', 'b2', 'b3'])
    expect(view[0]!.today).toBe(100)
  })
  it('hoy, 7 días y mes en la zona de la cuenta', () => {
    const spend = [day('9', '2026-11-15', 100), day('9', '2026-11-09', 10), day('9', '2026-11-08', 1), day('9', '2026-10-31', 1000)]
    const [a] = buildSpendView({ ...base, spend }, nowIso, null)
    expect([a!.today, a!.week, a!.month]).toEqual([100, 110, 111])
    const late = buildSpendView({ ...base, spend: [day('9', '2026-11-15', 5)] }, '2026-11-16T02:00:00Z', null)[0]!
    expect(late.today).toBe(5)
  })
  it('filtro de marca: la muestra si alguna fila es de esa marca', () => {
    expect(buildSpendView(base, nowIso, 'b2')).toHaveLength(1)
    expect(buildSpendView(base, nowIso, 'otra')).toEqual([])
  })
  it('campañas sin plan ligado también; tope con avance; ordena por gasto', () => {
    const [a] = buildSpendView({
      ...base,
      campaigns: [campaign('1'), campaign('2'), campaign('vieja', { running: false, effective_status: 'PAUSED' })],
      spend: [day('1', '2026-11-15', 300), day('2', '2026-11-10', 900), day('archivada', '2026-11-01', 5)],
      caps: [{ ad_account_external_id: 'act_1', campaign_id: '2', monthly_cap: 1000 }],
    }, nowIso, null)
    expect(a!.campaigns.map((c) => c.id)).toEqual(['2', '1', 'archivada'])
    expect(a!.campaigns[0]).toMatchObject({ month: 900, today: 0, cap: 1000, share: 90, statusLabel: 'Activa' })
    expect(a!.campaigns[1]).toMatchObject({ today: 300, cap: null, share: null })
    expect(a!.campaigns[2]).toMatchObject({ name: 'Carchivada', statusLabel: 'Sin datos' })
  })
  it('un tope rebasado pasa de 100', () => {
    const [a] = buildSpendView({ ...base, campaigns: [campaign('1')], spend: [day('1', '2026-11-15', 1500)], caps: [{ ad_account_external_id: 'act_1', campaign_id: '1', monthly_cap: 1000 }] }, nowIso, null)
    expect(a!.campaigns[0]!.share).toBe(150)
  })
  it('estado de la cuenta en palabras y anuncios sin cuenta conectada', () => {
    const [a] = buildSpendView({ ...base, states: [state({ account_status: 3 })], scans: [{ ad_account_external_id: 'act_1', ads_ok: 1, ads_no_id: 2, ads_no_account: 4, error: 'Meta no dejó leer 1 anuncio.' }] }, nowIso, null)
    expect(a).toMatchObject({ statusLabel: 'Pago pendiente', healthy: false, adsNoAccount: 4, adsNoId: 2, scanError: 'Meta no dejó leer 1 anuncio.' })
    expect(a!.statusMeaning).toContain('pago')
  })
  it('sin lectura todavía no aparece', () => {
    expect(buildSpendView({ ...base, states: [] }, nowIso, null)).toEqual([])
  })
})

describe('parseCap', () => {
  it('acepta positivos con formato común', () => {
    expect(parseCap('1500')).toBe(1500)
    expect(parseCap('1,500.50')).toBe(1500.5)
    expect(parseCap(' $20 ')).toBe(20)
  })
  it('rechaza cero, negativos y texto', () => {
    for (const raw of ['0', '-5', '', 'abc', '1.234', '1e5']) expect(parseCap(raw)).toBeNull()
  })
})

describe('exactMoney', () => {
  it('con centavos y moneda; sin dato, raya', () => {
    expect(exactMoney(1500.5, 'MXN')).toBe('$1,500.50')
    expect(exactMoney(10, 'USD')).toContain('USD')
    expect(exactMoney(null, 'MXN')).toBe('—')
  })
})
