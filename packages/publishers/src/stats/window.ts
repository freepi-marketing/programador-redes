export interface DayRange {
  day: string
  since: number
  until: number
}

export interface StatsWindow {
  /** Hoy en la zona de la marca (YYYY-MM-DD). */
  today: string
  /** Días cerrados que se releen: Instagram puede tardar 48 h en consolidar. */
  days: DayRange[]
  /** Pausa entre llamadas por publicación. */
  pauseMs?: number
  sleep?: (ms: number) => Promise<void>
}

export function localDay(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
}

/** Milisegundos que la zona lleva de ventaja a UTC en ese instante. */
function offsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(date)
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value)
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - Math.floor(date.getTime() / 1000) * 1000
}

/** Instante en que empieza ese día en la zona; dos pasadas por los cambios de horario. */
export function startOfLocalDay(day: string, timeZone: string): Date {
  const midnightUtc = Date.parse(`${day}T00:00:00Z`)
  let guess = midnightUtc - offsetMs(new Date(midnightUtc), timeZone)
  guess = midnightUtc - offsetMs(new Date(guess), timeZone)
  return new Date(guess)
}

export function shiftDay(day: string, by: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10)
}

const unixStart = (day: string, timeZone: string) => Math.floor(startOfLocalDay(day, timeZone).getTime() / 1000)

export function statsWindow(now: Date, timeZone: string): StatsWindow {
  const today = localDay(now, timeZone)
  const days = [1, 2].map((back) => {
    const day = shiftDay(today, -back)
    return { day, since: unixStart(day, timeZone), until: unixStart(shiftDay(day, 1), timeZone) }
  })
  return { today, days }
}
