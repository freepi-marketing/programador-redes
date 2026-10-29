export type DayPhase = 'day' | 'night'

/** Sol de 6:00 a 18:59, luna el resto. */
export function dayPhase(hour: number): DayPhase {
  return hour >= 6 && hour < 19 ? 'day' : 'night'
}

const capitalize = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`

const longFmt = new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })

/** "Miércoles 28 de octubre". */
export function longDate(date: Date): string {
  const parts = Object.fromEntries(longFmt.formatToParts(date).map((p) => [p.type, p.value]))
  return `${capitalize(parts.weekday ?? '')} ${parts.day} de ${parts.month}`
}

const monthFmt = new Intl.DateTimeFormat('es-MX', { month: 'long' })

/** "Octubre 2026" (month 1–12). */
export function monthTitle(year: number, month: number): string {
  return `${capitalize(monthFmt.format(new Date(year, month - 1, 1)))} ${year}`
}

const pad = (n: number) => String(n).padStart(2, '0')

/** "2026-10-28" con la fecha local. */
export function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Fecha local (medianoche) de una clave "2026-10-28". */
export function dayKeyDate(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y!, m! - 1, d!)
}

/** Celdas del mes (month 1–12) en semanas completas de lunes a domingo. */
export function monthCells(year: number, month: number): { key: string; day: number; inMonth: boolean }[] {
  const first = new Date(year, month - 1, 1)
  const offset = (first.getDay() + 6) % 7
  const daysInMonth = new Date(year, month, 0).getDate()
  const total = Math.ceil((offset + daysInMonth) / 7) * 7
  return Array.from({ length: total }, (_, i) => {
    const d = new Date(year, month - 1, 1 - offset + i)
    return { key: localDayKey(d), day: d.getDate(), inMonth: d.getMonth() === month - 1 }
  })
}

/** Rango UTC de la cuadrícula del mes, con un día de más a cada lado por las zonas horarias. */
export function gridRangeIso(year: number, month: number): { from: string; to: string } {
  const cells = monthCells(year, month)
  const ms = (key: string) => Date.parse(`${key}T00:00:00Z`)
  const DAY = 86_400_000
  return {
    from: new Date(ms(cells[0]!.key) - DAY).toISOString(),
    to: new Date(ms(cells[cells.length - 1]!.key) + 2 * DAY).toISOString(),
  }
}
