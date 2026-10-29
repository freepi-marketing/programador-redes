import { describe, expect, it } from 'vitest'
import { dayKeyDate, dayPhase, gridRangeIso, longDate, monthCells, monthTitle } from './day'

describe('dayPhase', () => {
  it('sol de 6:00 a 18:59 y luna el resto', () => {
    expect(dayPhase(5)).toBe('night')
    expect(dayPhase(6)).toBe('day')
    expect(dayPhase(18)).toBe('day')
    expect(dayPhase(19)).toBe('night')
  })
})

describe('longDate', () => {
  it('día de la semana con mayúscula, día y mes', () => {
    expect(longDate(new Date(2026, 9, 28))).toBe('Miércoles 28 de octubre')
  })
})

describe('monthTitle', () => {
  it('mes con mayúscula y año', () => {
    expect(monthTitle(2026, 10)).toBe('Octubre 2026')
  })
})

describe('monthCells', () => {
  it('semanas de lunes a domingo con los días de fuera del mes', () => {
    const cells = monthCells(2026, 10) // octubre 2026 empieza en jueves
    expect(cells).toHaveLength(35)
    expect(cells[0]).toEqual({ key: '2026-09-28', day: 28, inMonth: false })
    expect(cells[3]).toEqual({ key: '2026-10-01', day: 1, inMonth: true })
    expect(cells[34]).toEqual({ key: '2026-11-01', day: 1, inMonth: false })
  })
})

describe('gridRangeIso', () => {
  it('cubre toda la cuadrícula con un día de más a cada lado', () => {
    expect(gridRangeIso(2026, 10)).toEqual({ from: '2026-09-27T00:00:00.000Z', to: '2026-11-03T00:00:00.000Z' })
  })
})

describe('dayKeyDate', () => {
  it('medianoche local del día de la clave', () => {
    const d = dayKeyDate('2026-10-28')
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 9, 28, 0])
    expect(longDate(dayKeyDate('2026-10-28'))).toBe('Miércoles 28 de octubre')
  })
})
