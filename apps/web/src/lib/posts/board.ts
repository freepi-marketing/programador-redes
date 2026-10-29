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

const BY_STATUS: Record<TargetStatus, BoardColumnId> = {
  draft: 'draft',
  pending_approval: 'approval',
  scheduled: 'scheduled',
  publishing: 'scheduled',
  failed: 'problems',
  expired: 'problems',
  paused: 'problems',
  needs_review: 'problems',
  published: 'published',
}

export function columnOf(status: TargetStatus): BoardColumnId {
  return BY_STATUS[status]
}

/** Estados que caen en una columna (para consultarla por separado). */
export function statusesOf(column: BoardColumnId): TargetStatus[] {
  return (Object.keys(BY_STATUS) as TargetStatus[]).filter((s) => BY_STATUS[s] === column)
}

/** Orden dentro de las columnas: primero lo que necesita a una persona. */
export const BOARD_STATUS_ORDER: TargetStatus[] = ['needs_review', 'failed', 'expired', 'paused', 'pending_approval', 'draft', 'scheduled', 'publishing', 'published']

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
