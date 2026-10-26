import { TZDate } from '@date-fns/tz'
import { addDays, addMonths, addWeeks } from 'date-fns'
import { brandLocalToUtc } from '@/lib/time'
import type { Recurrence } from './constants'

/** Fecha y horas locales del formulario → instantes UTC. */
export function activityTimes(
  v: { date: string; allDay: boolean; startTime: string; endTime: string },
  tz: string,
): { startsAt: string; endsAt: string | null } | { error: string } {
  const startsAt = new Date(brandLocalToUtc(`${v.date}T${v.allDay ? '00:00' : v.startTime}`, tz)).toISOString()
  if (v.allDay || !v.endTime) return { startsAt, endsAt: null }
  const endsAt = new Date(brandLocalToUtc(`${v.date}T${v.endTime}`, tz)).toISOString()
  if (endsAt < startsAt) return { error: 'La hora de fin es antes del inicio.' }
  return { startsAt, endsAt }
}

/** 'HH:mm' + minutos, sin pasar de 23:59 (la actividad no cruza de día). */
export function addMinutesToTime(time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number)
  const total = Math.min(h * 60 + m + minutes, 23 * 60 + 59)
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

const STEP: Record<Exclude<Recurrence, 'none'>, (d: TZDate, n: number) => Date> = {
  daily: (d, n) => addDays(d, n),
  weekly: (d, n) => addWeeks(d, n),
  biweekly: (d, n) => addWeeks(d, 2 * n),
  monthly: (d, n) => addMonths(d, n),
}
const APPROX_DAYS: Record<Exclude<Recurrence, 'none'>, number> = { daily: 1, weekly: 7, biweekly: 14, monthly: 31 }
const DAY_MS = 86_400_000

/**
 * Inicios (UTC) de una actividad dentro de [fromIso, toIso). Cada repetición se calcula desde el inicio
 * original en la zona de la actividad, así conserva la hora local aunque cambie el horario de verano.
 */
export function occurrences(
  a: { startsAt: string; recurrence: Recurrence; recurrenceUntil: string | null },
  fromIso: string,
  toIso: string,
  tz: string,
): string[] {
  const from = Date.parse(fromIso)
  const to = Date.parse(toIso)
  const startMs = Date.parse(a.startsAt)
  if (a.recurrence === 'none') return startMs >= from && startMs < to ? [new Date(startMs).toISOString()] : []

  const start = new TZDate(startMs, tz)
  const until = a.recurrenceUntil ? Date.parse(brandLocalToUtc(`${a.recurrenceUntil}T23:59`, tz)) : Infinity
  const step = STEP[a.recurrence]
  // Saltar directo cerca del rango (subestimando) para no recorrer años de repeticiones.
  const first = Math.max(0, Math.floor((from - startMs) / (APPROX_DAYS[a.recurrence] * DAY_MS)) - 2)
  const out: string[] = []
  for (let n = first; n < first + 500; n++) {
    const t = step(start, n).getTime()
    if (t >= to || t > until) break
    if (t >= from) out.push(new Date(t).toISOString())
  }
  return out
}
