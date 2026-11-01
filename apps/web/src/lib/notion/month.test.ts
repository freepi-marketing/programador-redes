import { describe, expect, it } from 'vitest'
import { isMonth, monthLabel, monthRange, shiftMonth } from './month'

describe('mes', () => {
  it('valida el formato', () => {
    expect(isMonth('2026-11')).toBe(true)
    expect(isMonth('2026-13')).toBe(false)
    expect(isMonth('2026-1')).toBe(false)
    expect(isMonth('x')).toBe(false)
  })

  it('da el primer y último día, con bisiesto', () => {
    expect(monthRange('2026-11')).toEqual({ first: '2026-11-01', last: '2026-11-30' })
    expect(monthRange('2028-02')).toEqual({ first: '2028-02-01', last: '2028-02-29' })
  })

  it('avanza y retrocede cruzando el año', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
  })

  it('nombra el mes', () => {
    expect(monthLabel('2026-11')).toBe('Noviembre 2026')
  })
})
