import { describe, expect, it } from 'vitest'
import { brandLocalToUtc, dayKeyInTz, monthGrid, publishNowLocal, shiftDay, timeInTz, utcToBrandLocal, weekDays } from './time'

describe('zona de la marca ↔ UTC', () => {
  it('publicar ahora queda siempre en el futuro, en la hora de la marca', () => {
    const now = new Date('2026-10-31T16:00:59.000Z')
    expect(publishNowLocal(now, 'America/Mexico_City')).toBe('2026-10-31T10:02')
    expect(Date.parse(brandLocalToUtc(publishNowLocal(now, 'America/Mexico_City'), 'America/Mexico_City'))).toBeGreaterThan(now.getTime())
  })
  it('convierte la hora local de la marca a UTC', () => {
    expect(new Date(brandLocalToUtc('2026-10-30T10:00', 'America/Mexico_City')).toISOString()).toBe('2026-10-30T16:00:00.000Z')
    expect(new Date(brandLocalToUtc('2026-07-01T10:00', 'Europe/Madrid')).toISOString()).toBe('2026-07-01T08:00:00.000Z')
  })
  it('y de regreso, para llenar el editor', () => {
    expect(utcToBrandLocal('2026-10-30T16:00:00.000Z', 'America/Mexico_City')).toBe('2026-10-30T10:00')
  })
  it('día y hora en la zona de la marca', () => {
    expect(dayKeyInTz('2026-10-31T03:00:00.000Z', 'America/Mexico_City')).toBe('2026-10-30')
    expect(timeInTz('2026-10-31T03:05:00.000Z', 'America/Mexico_City')).toBe('21:05')
  })
})

describe('cuadrícula del calendario', () => {
  it('el mes empieza en lunes y trae 6 semanas', () => {
    const grid = monthGrid(2026, 10)
    expect(grid).toHaveLength(42)
    expect(grid[0]).toBe('2026-09-28')
    expect(grid[3]).toBe('2026-10-01')
    expect(grid[41]).toBe('2026-11-08')
  })
  it('la semana va de lunes a domingo', () => {
    expect(weekDays('2026-10-29')).toEqual(['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01'])
  })
  it('mueve días', () => {
    expect(shiftDay('2026-10-31', 1)).toBe('2026-11-01')
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28')
  })
})
