import { describe, expect, it } from 'vitest'
import type { MetaCampaignDetails } from '@programador/publishers'
import { guessBrand, pautaFromMeta } from './from-meta'

const details = (extra: Partial<MetaCampaignDetails> = {}): MetaCampaignDetails => ({
  id: '9', name: 'SEAL - VISAS - NOV', status: 'ACTIVE', startTime: '2026-11-01T10:00:00-0600', stopTime: '2026-11-11T00:00:00-0600',
  dailyBudget: null, lifetimeBudget: '160000', spend: 523.4, ...extra,
})

describe('pauta desde Meta', () => {
  it('fechas en la zona de la cuenta; un fin a medianoche cuenta como el día anterior', () => {
    expect(pautaFromMeta(details(), 'MXN', 'America/Mexico_City')).toEqual({ name: 'SEAL - VISAS - NOV', startsOn: '2026-11-01', endsOn: '2026-11-10', budget: 1600, daily: null, spend: 523.4 })
    expect(pautaFromMeta(details({ stopTime: '2026-11-10T18:00:00-0600' }), 'MXN', null).endsOn).toBe('2026-11-10')
  })
  it('presupuesto diario por los días si tiene fin; sin fin no hay total', () => {
    expect(pautaFromMeta(details({ lifetimeBudget: null, dailyBudget: '20000' }), 'MXN', 'America/Mexico_City').budget).toBe(2000)
    expect(pautaFromMeta(details({ lifetimeBudget: null, dailyBudget: '20000', stopTime: null }), 'MXN', 'America/Mexico_City')).toMatchObject({ budget: null, endsOn: null, daily: 200 })
    expect(pautaFromMeta(details({ lifetimeBudget: null }), 'MXN', null).budget).toBeNull()
  })
  it('marca por el nombre, entre las marcas de la cuenta', () => {
    const brands = [{ id: 'seal', name: 'SEAL Internacional' }, { id: 'fby', name: 'Freeby' }, { id: 'fl', name: 'Freeleads' }, { id: 'fp', name: 'Freepi' }]
    const all = ['seal', 'fby', 'fl', 'fp']
    expect(guessBrand('SEAL - CAMP - VISA', brands, all)).toBe('seal')
    expect(guessBrand('FBY - CAMP - PEQUES', brands, all)).toBe('fby')
    expect(guessBrand('FREELEADS - RECON - JUN', brands, all)).toBe('fl')
    expect(guessBrand('META - AGOSTO - VISAS', brands, all)).toBeNull()
    expect(guessBrand('Campaña nueva', brands, ['fl'])).toBe('fl')
    expect(guessBrand('SEAL - VISAS', brands, ['fl'])).toBe('fl')
  })
})
