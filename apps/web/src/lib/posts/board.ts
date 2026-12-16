import type { Tone } from '@/lib/ui/tone'
import type { TargetStatus } from './status'

export type BoardColumnId = 'draft' | 'approval' | 'scheduled' | 'problems' | 'published'

export const BOARD_COLUMNS: { id: BoardColumnId; label: string; tone: Tone }[] = [
  { id: 'draft', label: 'Borrador', tone: 'neutral' },
  { id: 'approval', label: 'Por aprobar', tone: 'active' },
  { id: 'scheduled', label: 'Programada', tone: 'primary' },
  { id: 'problems', label: 'Con problemas', tone: 'danger' },
  { id: 'published', label: 'Publicada', tone: 'success' },
]

/** Lo eliminado de la red no va en el tablero; lo que se está eliminando sigue en "Publicada". */
const BY_STATUS: Record<Exclude<TargetStatus, 'removed'>, BoardColumnId> = {
  draft: 'draft',
  pending_approval: 'approval',
  scheduled: 'scheduled',
  publishing: 'scheduled',
  failed: 'problems',
  expired: 'problems',
  paused: 'problems',
  needs_review: 'problems',
  published: 'published',
  removing: 'published',
}

export function columnOf(status: TargetStatus): BoardColumnId | null {
  return status === 'removed' ? null : BY_STATUS[status]
}

/** Estados que caen en una columna (para consultarla por separado). */
export function statusesOf(column: BoardColumnId): TargetStatus[] {
  return (Object.keys(BY_STATUS) as Exclude<TargetStatus, 'removed'>[]).filter((s) => BY_STATUS[s] === column)
}

/** Orden dentro de las columnas: primero lo que necesita a una persona. */
export const BOARD_STATUS_ORDER: TargetStatus[] = ['needs_review', 'failed', 'expired', 'paused', 'pending_approval', 'draft', 'scheduled', 'publishing', 'removing', 'published']

interface Sortable { status: TargetStatus; scheduledAt: string | null; publishedAt: string | null }

/** Lo publicado, de lo más reciente a lo más viejo; lo demás por estado y luego por fecha programada (sin fecha primero). */
export function sortBoardItems<T extends Sortable>(items: T[]): T[] {
  const order = (s: TargetStatus) => BOARD_STATUS_ORDER.indexOf(s)
  return [...items].sort((a, b) =>
    a.status === 'published' && b.status === 'published'
      ? (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '')
      : order(a.status) - order(b.status) || (a.scheduledAt ?? '').localeCompare(b.scheduledAt ?? ''),
  )
}

/** Ninguna columna tiene nada (cuenta el total real, no solo lo mostrado). */
export function isBoardEmpty(board: Record<BoardColumnId, { total: number }>): boolean {
  return Object.values(board).every((c) => c.total === 0)
}

export interface GroupableBoardItem {
  targetId: string
  postId: string
  caption: string
  thumbUrl: string | null
}

export interface BoardCardGroup<T extends GroupableBoardItem> {
  key: string
  primary: T
  thumbUrl: string | null
  targets: T[]
}

/**
 * Agrupa destinos de la misma publicación dentro de una columna en una sola tarjeta.
 * Si un canal tiene un texto distinto (caption_override), queda en su propia tarjeta.
 */
export function groupBoardItems<T extends GroupableBoardItem>(items: T[]): BoardCardGroup<T>[] {
  const map = new Map<string, BoardCardGroup<T>>()
  const out: BoardCardGroup<T>[] = []
  for (const item of items) {
    const key = `${item.postId}::${item.caption.trim()}`
    const existing = map.get(key)
    if (existing) {
      existing.targets.push(item)
      if (!existing.thumbUrl && item.thumbUrl) existing.thumbUrl = item.thumbUrl
    } else {
      const group: BoardCardGroup<T> = { key, primary: item, thumbUrl: item.thumbUrl, targets: [item] }
      map.set(key, group)
      out.push(group)
    }
  }
  return out
}
