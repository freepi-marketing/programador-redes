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
