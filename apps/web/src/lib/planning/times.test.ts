import { describe, expect, it } from 'vitest'
import { activityTimes, addMinutesToTime, occurrences } from './times'

describe('horas de la planeación', () => {
  it('convierte fecha y hora local a UTC', () => {
    expect(activityTimes({ date: '2026-11-16', allDay: false, startTime: '10:00', endTime: '11:30' }, 'America/Mexico_City'))
      .toEqual({ startsAt: '2026-11-16T16:00:00.000Z', endsAt: '2026-11-16T17:30:00.000Z' })
  })
  it('todo el día empieza a medianoche local y no tiene fin', () => {
    expect(activityTimes({ date: '2026-11-16', allDay: true, startTime: '10:00', endTime: '11:00' }, 'America/Mexico_City'))
      .toEqual({ startsAt: '2026-11-16T06:00:00.000Z', endsAt: null })
  })
  it('rechaza un fin antes del inicio', () => {
    expect(activityTimes({ date: '2026-11-16', allDay: false, startTime: '10:00', endTime: '09:00' }, 'America/Mexico_City'))
      .toEqual({ error: 'La hora de fin es antes del inicio.' })
  })
  it('atajos de duración sin pasar de 23:59', () => {
    expect(addMinutesToTime('10:00', 30)).toBe('10:30')
    expect(addMinutesToTime('10:45', 120)).toBe('12:45')
    expect(addMinutesToTime('23:30', 60)).toBe('23:59')
  })
  it('sin repetición: solo si cae en el rango', () => {
    const a = { startsAt: '2026-11-16T16:00:00.000Z', recurrence: 'none' as const, recurrenceUntil: null }
    expect(occurrences(a, '2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z', 'America/Mexico_City')).toEqual(['2026-11-16T16:00:00.000Z'])
    expect(occurrences(a, '2026-12-01T00:00:00Z', '2027-01-01T00:00:00Z', 'America/Mexico_City')).toEqual([])
  })
  it('semanal conserva la hora local aunque cambie el horario (Nueva York, noviembre)', () => {
    const a = { startsAt: '2026-10-26T14:00:00.000Z', recurrence: 'weekly' as const, recurrenceUntil: '2026-11-09' }
    expect(occurrences(a, '2026-10-01T00:00:00Z', '2026-12-01T00:00:00Z', 'America/New_York')).toEqual([
      '2026-10-26T14:00:00.000Z',
      '2026-11-02T15:00:00.000Z',
      '2026-11-09T15:00:00.000Z',
    ])
  })
  it('una serie diaria vieja aparece en el rango actual', () => {
    const a = { startsAt: '2023-01-01T16:00:00.000Z', recurrence: 'daily' as const, recurrenceUntil: null }
    const list = occurrences(a, '2026-11-01T06:00:00Z', '2026-11-04T06:00:00Z', 'America/Mexico_City')
    expect(list).toEqual(['2026-11-01T16:00:00.000Z', '2026-11-02T16:00:00.000Z', '2026-11-03T16:00:00.000Z'])
  })
  it('mensual el día 31 cae en el último día de los meses cortos', () => {
    const a = { startsAt: '2026-01-31T16:00:00.000Z', recurrence: 'monthly' as const, recurrenceUntil: null }
    expect(occurrences(a, '2026-02-01T00:00:00Z', '2026-03-01T00:00:00Z', 'America/Mexico_City')).toEqual(['2026-02-28T16:00:00.000Z'])
  })
})
