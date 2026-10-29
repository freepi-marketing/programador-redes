export interface TimelineRange { startMin: number; endMin: number }

/** De 7:00 a 22:00, ampliado a la hora completa si algo cae fuera. */
export function timelineRange(minutes: number[]): TimelineRange {
  const startMin = Math.min(420, ...minutes.map((m) => Math.floor(m / 60) * 60))
  const endMin = Math.max(1320, ...minutes.map((m) => Math.min(1440, Math.ceil((m + 1) / 60) * 60)))
  return { startMin, endMin }
}

/** Posición vertical (0–100) de un minuto del día dentro del rango. */
export function topPercent(min: number, r: TimelineRange): number {
  const p = ((min - r.startMin) / (r.endMin - r.startMin)) * 100
  return Math.max(0, Math.min(100, Math.round(p * 100) / 100))
}
