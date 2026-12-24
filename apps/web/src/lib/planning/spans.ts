export interface SpanItem {
  id: string
  startsOn: string
  endsOn: string | null
  /** Si `endsOn` es null y `ongoing` es true, continúa hasta el final de la semana visible. */
  ongoing?: boolean
}

export interface WeekSegment<T extends SpanItem> {
  item: T
  /** Columna inicial 0..6 dentro de la semana. */
  startCol: number
  /** Columnas que abarca en esta semana (1..7). */
  spanCols: number
  /** Empieza dentro de esta semana (no viene de la semana anterior). */
  startsHere: boolean
  /** Termina dentro de esta semana (no sigue en la semana siguiente). */
  endsHere: boolean
}

/**
 * Empaca elementos multi-día (anuncios o campañas) en carriles horizontales para una semana de 7 días.
 * Los que no se traslapan comparten carril; los que sí se traslapan bajan a otro carril.
 */
export function packWeekSpans<T extends SpanItem>(week: string[], items: T[]): WeekSegment<T>[][] {
  if (!week.length || !items.length) return []
  const weekStart = week[0]
  const weekEnd = week[week.length - 1]

  const segments: WeekSegment<T>[] = []
  for (const item of items) {
    const effectiveEnd = item.endsOn ?? (item.ongoing ? weekEnd : item.startsOn)
    if (item.startsOn > weekEnd || effectiveEnd < weekStart) continue

    const clampedStart = item.startsOn < weekStart ? weekStart : item.startsOn
    const clampedEnd = effectiveEnd > weekEnd ? weekEnd : effectiveEnd
    const startCol = week.indexOf(clampedStart)
    const endCol = week.indexOf(clampedEnd)
    if (startCol < 0 || endCol < 0 || endCol < startCol) continue

    segments.push({
      item,
      startCol,
      spanCols: endCol - startCol + 1,
      startsHere: item.startsOn >= weekStart,
      endsHere: Boolean(item.endsOn && item.endsOn <= weekEnd) || (!item.endsOn && !item.ongoing),
    })
  }

  segments.sort((a, b) => a.startCol - b.startCol || b.spanCols - a.spanCols || a.item.id.localeCompare(b.item.id))

  const lanes: WeekSegment<T>[][] = []
  const laneEnds: number[] = []
  for (const seg of segments) {
    const endCol = seg.startCol + seg.spanCols - 1
    let placed = false
    for (let i = 0; i < lanes.length; i++) {
      if (seg.startCol > laneEnds[i]) {
        lanes[i].push(seg)
        laneEnds[i] = endCol
        placed = true
        break
      }
    }
    if (!placed) {
      lanes.push([seg])
      laneEnds.push(endCol)
    }
  }

  return lanes
}
