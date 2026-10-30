import { describe, expect, it } from 'vitest'
import { accountState, costPerResult, money, moneyOrDash, plannedToDate, resultFor, spendShare, timeAgo, type InsightTotals } from './results'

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
    expect(spendShare(null, 100)).toBeNull()
    expect(spendShare(50, 0)).toBeNull()
    expect(spendShare(50, 100)).toBe(50)
    expect(spendShare(500, 100)).toBe(100)
  })
  it('estado de la cuenta publicitaria', () => {
    expect(accountState({ status: 'active', tokenExpiresAt: null }, now)).toEqual({ tone: 'success', label: 'Conectada' })
    expect(accountState({ status: 'active', tokenExpiresAt: '2026-11-13T18:00:00Z' }, now)).toEqual({ tone: 'active', label: 'Vence en 3 días' })
    expect(accountState({ status: 'active', tokenExpiresAt: '2026-11-01T00:00:00Z' }, now)).toEqual({ tone: 'danger', label: 'Reconectar' })
    expect(accountState({ status: 'needs_reconnect', tokenExpiresAt: null }, now)).toEqual({ tone: 'danger', label: 'Reconectar' })
  })
  it('hace cuánto se actualizó', () => {
    expect(timeAgo(null, now)).toBe('Sin actualizar')
    expect(timeAgo('2026-11-10T17:55:00Z', now)).toBe('Actualizado hace 5 min')
    expect(timeAgo('2026-11-10T15:00:00Z', now)).toBe('Actualizado hace 3 h')
    expect(timeAgo('2026-11-08T18:00:00Z', now)).toBe('Actualizado hace 2 días')
  })
})
