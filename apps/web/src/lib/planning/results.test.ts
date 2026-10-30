import { describe, expect, it } from 'vitest'
import { accountState, adRunsInPeriod, adsSharingCampaign, costPerResult, money, moneyOrDash, plannedToDate, resultFor, spendShare, summarizeAds, sumKnown, timeAgo, type InsightTotals, type LinkedAd } from './results'

const t: InsightTotals = { spend: 900, impressions: 10000, reach: 6000, clicks: 300, linkClicks: 200, leads: 30, purchases: 3, engagements: 450 }
const now = new Date('2026-11-10T18:00:00Z')

describe('resultados', () => {
  it('el resultado depende del objetivo', () => {
    expect(resultFor('awareness', t)).toBe(6000)
    expect(resultFor('traffic', t)).toBe(200)
    expect(resultFor('engagement', t)).toBe(450)
    expect(resultFor('leads', t)).toBe(30)
    expect(resultFor('sales', t)).toBe(3)
    expect(resultFor('leads', { ...t, leads: null })).toBeNull()
  })
  it('costo por resultado', () => {
    expect(costPerResult(900, 30)).toBe(30)
    expect(costPerResult(900, 0)).toBeNull()
    expect(costPerResult(null, 30)).toBeNull()
    expect(costPerResult(900, null)).toBeNull()
  })
  it('presupuesto planeado a la fecha', () => {
    expect(plannedToDate({ budgetType: 'daily', budget: 300, startsOn: '2026-11-01', endsOn: null }, '2026-11-10')).toBe(3000)
    expect(plannedToDate({ budgetType: 'daily', budget: 300, startsOn: '2026-11-01', endsOn: '2026-11-05' }, '2026-11-10')).toBe(1500)
    expect(plannedToDate({ budgetType: 'daily', budget: 300, startsOn: '2026-11-20', endsOn: null }, '2026-11-10')).toBe(0)
    expect(plannedToDate({ budgetType: 'total', budget: 5000, startsOn: '2026-11-01', endsOn: null }, '2026-11-10')).toBe(5000)
  })
  it('moneda: pesos con símbolo, otras con su código', () => {
    expect(money(3000, 'MXN')).toBe('$3,000')
    expect(money(12.5, 'MXN')).toBe('$12.50')
    expect(money(100, 'USD')).toContain('USD')
  })
  it('sin dato se muestra guion, nunca $0', () => {
    expect(moneyOrDash(null, 'MXN')).toBe('—')
    expect(moneyOrDash(0, 'MXN')).toBe('$0')
    expect(spendShare(null, 100, 'MXN')).toBeNull()
    expect(spendShare(50, 0, 'MXN')).toBeNull()
    expect(spendShare(50, 100, 'MXN')).toBe(50)
    expect(spendShare(500, 100, 'MXN')).toBe(500)
    expect(spendShare(50, 100, 'USD')).toBeNull()
    expect(spendShare(50, 100, null)).toBeNull()
  })
  it('estado de la cuenta publicitaria', () => {
    expect(accountState({ status: 'active', tokenExpiresAt: null }, now)).toEqual({ tone: 'success', label: 'Conectada' })
    expect(accountState({ status: 'active', tokenExpiresAt: '2026-11-13T18:00:00Z' }, now)).toEqual({ tone: 'active', label: 'Vence en 3 días' })
    expect(accountState({ status: 'active', tokenExpiresAt: '2026-11-01T00:00:00Z' }, now)).toEqual({ tone: 'danger', label: 'Reconectar' })
    expect(accountState({ status: 'needs_reconnect', tokenExpiresAt: null }, now)).toEqual({ tone: 'danger', label: 'Reconectar' })
  })
  it('hace cuánto se actualizó', () => {
    expect(timeAgo(null, now)).toBe('Sin actualizar')
    expect(timeAgo('2026-11-10T17:55:00Z', now, true)).toBe('Último intento hace 5 min')
    expect(timeAgo('2026-11-10T17:55:00Z', now)).toBe('Actualizado hace 5 min')
    expect(timeAgo('2026-11-10T15:00:00Z', now)).toBe('Actualizado hace 3 h')
    expect(timeAgo('2026-11-08T18:00:00Z', now)).toBe('Actualizado hace 2 días')
  })
})

const linked = (over: Partial<LinkedAd> = {}): LinkedAd => ({
  objective: 'leads', budgetType: 'daily', budget: 100, startsOn: '2026-11-01', endsOn: null, currency: 'MXN', today: '2026-11-10', totals: t, ...over,
})

describe('resumen de anuncios ligados', () => {
  it('corre en el periodo si se cruza con los últimos N días', () => {
    expect(adRunsInPeriod({ startsOn: '2026-11-01', endsOn: null }, 7, '2026-11-10')).toBe(true)
    expect(adRunsInPeriod({ startsOn: '2026-11-11', endsOn: null }, 7, '2026-11-10')).toBe(false)
    expect(adRunsInPeriod({ startsOn: '2026-10-01', endsOn: '2026-11-03' }, 7, '2026-11-10')).toBe(false)
    expect(adRunsInPeriod({ startsOn: '2026-10-01', endsOn: '2026-11-04' }, 7, '2026-11-10')).toBe(true)
  })
  it('suma gasto, planeado, alcance y clics', () => {
    const s = summarizeAds([linked(), linked({ totals: { ...t, spend: 100, reach: null, clicks: 1 } })])
    expect(s).toMatchObject({ currency: 'MXN', spend: 1000, planned: 2000, reach: 6000, clicks: 301 })
  })
  it('resultados por objetivo, cada uno con su costo: no se mezclan peras con manzanas', () => {
    const s = summarizeAds([linked(), linked({ objective: 'traffic' }), linked({ totals: { ...t, spend: 300, leads: 10 } })])
    expect(s.results).toEqual([
      { objective: 'leads', result: 40, cost: 30 },
      { objective: 'traffic', result: 200, cost: 4.5 },
    ])
  })
  it('un anuncio sin resultado no entra al costo del objetivo', () => {
    const s = summarizeAds([linked({ totals: { ...t, spend: 300, leads: 10 } }), linked({ totals: { ...t, spend: 500, leads: null } })])
    expect(s.results).toEqual([{ objective: 'leads', result: 10, cost: 30 }])
  })
  it('sin datos todo es null, nunca 0, y lo planeado solo cuenta anuncios con datos', () => {
    const nulls: InsightTotals = { spend: null, impressions: null, reach: null, clicks: null, linkClicks: null, leads: null, purchases: null, engagements: null }
    expect(summarizeAds([linked({ totals: nulls })])).toMatchObject({ spend: null, reach: null, clicks: null, results: [] })
    expect(summarizeAds([linked({ totals: null })])).toMatchObject({ spend: null, planned: 0, results: [] })
  })
  it('con monedas distintas no se suma dinero', () => {
    const s = summarizeAds([linked(), linked({ currency: 'USD' })])
    expect(s).toMatchObject({ currency: null, spend: null, reach: 12000 })
    expect(s.results).toEqual([{ objective: 'leads', result: 60, cost: null }])
  })
  it('otro anuncio ligado a la misma campaña de Meta', () => {
    const ads = [{ id: 'a', name: 'A', meta_campaign_id: '9' }, { id: 'b', name: 'B', meta_campaign_id: '9' }, { id: 'c', name: 'C', meta_campaign_id: '8' }]
    expect(adsSharingCampaign(ads, 'a', '9').map((x) => x.id)).toEqual(['b'])
    expect(adsSharingCampaign(ads, 'a', '')).toEqual([])
  })
  it('sumKnown ignora null', () => {
    expect(sumKnown([1, null, 2])).toBe(3)
    expect(sumKnown([null])).toBeNull()
  })
})
