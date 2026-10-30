import { describe, expect, it } from 'vitest'
import { localDay, startOfLocalDay, statsWindow } from '../../src/stats/window'
import { sanitize } from '../../src/stats/sanitize'
import { businessUsage } from '../../src/stats/graph-reader'

describe('statsWindow', () => {
  it('usa el día de la marca, no el de UTC', () => {
    // 03:00 UTC del 1 de noviembre todavía es 31 de octubre en México (UTC-6).
    const w = statsWindow(new Date('2026-11-01T03:00:00Z'), 'America/Mexico_City')
    expect(w.today).toBe('2026-10-31')
    expect(w.days.map((d) => d.day)).toEqual(['2026-10-30', '2026-10-29'])
    expect(w.days[0]!.since).toBe(Date.parse('2026-10-30T06:00:00Z') / 1000)
    expect(w.days[0]!.until).toBe(Date.parse('2026-10-31T06:00:00Z') / 1000)
    expect(statsWindow(new Date('2026-11-01T03:00:00Z'), 'Europe/Madrid').today).toBe('2026-11-01')
  })

  it('respeta el cambio de horario', () => {
    expect(startOfLocalDay('2026-11-01', 'America/New_York').toISOString()).toBe('2026-11-01T04:00:00.000Z')
    expect(startOfLocalDay('2026-11-02', 'America/New_York').toISOString()).toBe('2026-11-02T05:00:00.000Z')
    expect(localDay(new Date('2026-11-02T04:59:00Z'), 'America/New_York')).toBe('2026-11-01')
  })
})

describe('sanitize', () => {
  it('quita el token exacto y cualquier access_token', () => {
    expect(sanitize('fallo con ABC123 en x?access_token=OTRO&a=1 y access_token=ZZZ', 'ABC123')).toBe('fallo con *** en x?access_token=***&a=1 y access_token=***')
    expect(sanitize('sin token')).toBe('sin token')
  })
})

describe('businessUsage', () => {
  it('toma el mayor porcentaje y tolera lo ilegible', () => {
    expect(businessUsage(JSON.stringify({ 1: [{ type: 'pages', call_count: 10, total_cputime: 80, total_time: 5 }] }))).toBe(80)
    expect(businessUsage('no json')).toBe(0)
    expect(businessUsage(null)).toBe(0)
  })
})
