import { format } from 'date-fns'
import { TZDate } from '@date-fns/tz'

/** Zona del equipo: la usan el calendario sin marca y las actividades sin marca. */
export const TEAM_TZ = 'America/Mexico_City'

/** 'YYYY-MM-DDTHH:mm' en la zona de la marca → ISO en UTC. */
export function brandLocalToUtc(local: string, tz: string): string {
  const [date, time] = local.split('T')
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = (time ?? '00:00').split(':').map(Number)
  return new Date(new TZDate(y, m - 1, d, hh, mm, 0, tz).getTime()).toISOString()
}

/** ISO → 'YYYY-MM-DDTHH:mm' en la zona de la marca (para inputs datetime-local). */
export function utcToBrandLocal(iso: string, tz: string): string {
  return format(new TZDate(new Date(iso).getTime(), tz), "yyyy-MM-dd'T'HH:mm")
}

/** Hora local para "Publicar ahora": dentro de 1 a 2 minutos, porque la base no acepta programar en el pasado. */
export function publishNowLocal(now: Date, tz: string): string {
  return utcToBrandLocal(new Date(now.getTime() + 120_000).toISOString(), tz)
}

export function dayKeyInTz(iso: string, tz: string): string {
  return format(new TZDate(new Date(iso).getTime(), tz), 'yyyy-MM-dd')
}

export function timeInTz(iso: string, tz: string): string {
  return format(new TZDate(new Date(iso).getTime(), tz), 'HH:mm')
}

const DAY_MS = 86_400_000
const keyOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const msOf = (dayKey: string) => Date.parse(`${dayKey}T00:00:00Z`)

export function shiftDay(dayKey: string, delta: number): string {
  return keyOf(msOf(dayKey) + delta * DAY_MS)
}

/** 42 días (6 semanas, lunes a domingo) que cubren el mes. month: 1-12. */
export function monthGrid(year: number, month: number): string[] {
  const first = Date.UTC(year, month - 1, 1)
  const mondayOffset = (new Date(first).getUTCDay() + 6) % 7
  return Array.from({ length: 42 }, (_, i) => keyOf(first + (i - mondayOffset) * DAY_MS))
}

/** Lunes a domingo de la semana que contiene dayKey. */
export function weekDays(dayKey: string): string[] {
  const offset = (new Date(msOf(dayKey)).getUTCDay() + 6) % 7
  return Array.from({ length: 7 }, (_, i) => shiftDay(dayKey, i - offset))
}
