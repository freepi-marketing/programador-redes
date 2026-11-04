import { describe, expect, it } from 'vitest'
import { clientBalances, commission, defaultPeriod, inPeriod, pautaBalance, pautaStatus, reportCsv, runningBalances, suggestedBudget, totals, type Pauta } from './calc'

const pauta = (extra: Partial<Pauta> = {}): Pauta => ({
  id: 'p1', brandId: 'seal', client: 'SEAL', color: null, name: 'SEAL NOV', platform: 'meta', internal: false, price: 2000, commissionPct: 20, budget: 1600,
  startsOn: '2026-11-01', endsOn: '2026-11-10', manualCost: null, cancelled: false, paid: false, paidOn: null, imported: false, cost: 1500, currency: 'MXN',
  campaigns: 1, running: true, createdAt: '2026-11-01T00:00:00Z', ...extra,
})

describe('pautas', () => {
  it('estado por fechas y por campañas', () => {
    expect(pautaStatus(pauta(), '2026-10-31')).toBe('por_activar')
    expect(pautaStatus(pauta(), '2026-11-10')).toBe('activa')
    expect(pautaStatus(pauta(), '2026-11-11')).toBe('concluida')
    expect(pautaStatus(pauta({ endsOn: null, running: false }), '2026-11-05')).toBe('pausada')
    expect(pautaStatus(pauta({ endsOn: null, campaigns: 0, running: null }), '2026-11-05')).toBe('activa')
    expect(pautaStatus(pauta({ cancelled: true }), '2026-11-05')).toBe('cancelada')
    expect(pautaStatus(pauta({ startsOn: null }), '2026-11-05')).toBe('sin_fecha')
  })
  it('comisión y saldo de la pauta; las internas no tienen', () => {
    expect(commission(pauta())).toBe(400)
    // Lo que se pasa va al saldo, no a la comisión.
    expect(commission(pauta({ cost: 1900 }))).toBe(400)
    expect(commission(pauta({ budget: null }))).toBe(500)
    expect(pautaBalance(pauta())).toBe(100)
    expect(pautaBalance(pauta({ cost: 1700 }))).toBe(-100)
    expect(commission(pauta({ internal: true }))).toBeNull()
    expect(pautaBalance(pauta({ internal: true }))).toBe(0)
    expect(pautaBalance(pauta({ cancelled: true }))).toBe(0)
  })
  it('el saldo se arrastra por cliente, en orden de inicio', () => {
    const list = [
      pauta({ id: 'b', startsOn: '2026-12-01', cost: 1700, createdAt: '2026-11-02' }),
      pauta({ id: 'a' }),
      pauta({ id: 'x', brandId: null, client: 'Turquesa', cost: 1000 }),
    ]
    expect(runningBalances(list).get('a')).toBe(100)
    expect(runningBalances(list).get('b')).toBe(0)
    expect(clientBalances(list).get('seal')).toBe(0)
    expect(clientBalances(list).get('legacy:Turquesa')).toBe(600)
  })
  it('presupuesto sugerido suma el saldo a favor y resta lo que se pasó', () => {
    expect(suggestedBudget(2000, 20, 0)).toBe(1600)
    expect(suggestedBudget(2000, 20, 746.21)).toBe(2346.21)
    expect(suggestedBudget(2000, 20, -100)).toBe(1500)
    expect(suggestedBudget(1500, null, 0)).toBe(1500)
  })
  it('totales sin canceladas, separando lo interno y lo pendiente de cobro', () => {
    const t = totals([pauta(), pauta({ id: 'p2', paid: true, cost: 1000 }), pauta({ id: 'i', internal: true, cost: 300 }), pauta({ id: 'c', cancelled: true }), pauta({ id: 'old', imported: true, cost: 2000 })])
    expect(t).toEqual({ count: 4, charged: 6000, cost: 4800, commission: 1200, internal: 300, unpaid: 2000 })
  })
  it('periodo por fecha de inicio y CSV con comillas cuando hace falta', () => {
    expect(inPeriod([pauta(), pauta({ id: 'p2', startsOn: '2026-12-01' })], '2026-11-01', '2026-11-30').map((p) => p.id)).toEqual(['p1'])
    const csv = reportCsv([pauta({ name: 'SEAL, "NOV"' })])
    expect(csv.startsWith('﻿Tipo,Pauta')).toBe(true)
    expect(csv).toContain('Cliente,"SEAL, ""NOV""",SEAL,Meta,2026-11-01,2026-11-10,2000,1600,1500,400,100,No')
  })
  it('el periodo por defecto es el trimestre en curso', () => {
    expect(defaultPeriod('2026-11-04')).toEqual({ from: '2026-10-01', to: '2026-12-31' })
    expect(defaultPeriod('2026-02-10')).toEqual({ from: '2026-01-01', to: '2026-03-31' })
  })
})
