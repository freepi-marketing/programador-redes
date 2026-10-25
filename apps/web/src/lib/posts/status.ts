import type { Tone } from '@/lib/ui/tone'

export type TargetStatus = 'draft' | 'pending_approval' | 'scheduled' | 'publishing' | 'published' | 'failed' | 'expired' | 'paused' | 'needs_review'

export const STATUS_LABEL: Record<TargetStatus, string> = {
  draft: 'Borrador',
  pending_approval: 'Por aprobar',
  scheduled: 'Programada',
  publishing: 'Publicando',
  published: 'Publicada',
  failed: 'Falló',
  expired: 'Vencida',
  paused: 'Pausada',
  needs_review: 'Revisar',
}

/** Clases de Tailwind para el chip de estado. */
export const STATUS_CLASS: Record<TargetStatus, string> = {
  draft: 'bg-gray-200 text-gray-800',
  pending_approval: 'bg-violet-200 text-violet-900',
  scheduled: 'bg-blue-200 text-blue-900',
  publishing: 'bg-sky-200 text-sky-900',
  published: 'bg-green-200 text-green-900',
  failed: 'bg-red-200 text-red-900',
  expired: 'bg-orange-200 text-orange-900',
  paused: 'bg-amber-200 text-amber-900',
  needs_review: 'bg-yellow-300 text-yellow-950',
}

/** Tono del badge de estado (ver DESIGN.md §2.4). */
export const STATUS_TONE: Record<TargetStatus, Tone> = {
  draft: 'neutral',
  pending_approval: 'primary',
  scheduled: 'info',
  publishing: 'active',
  published: 'success',
  failed: 'danger',
  expired: 'danger',
  paused: 'neutral',
  needs_review: 'danger',
}

const EDITABLE: TargetStatus[] = ['draft', 'failed', 'expired', 'paused', 'scheduled', 'pending_approval']

/** Igual que la guarda de la base, más lo programado (el editor lo desprograma antes de guardar). */
export function isEditable(targets: { status: TargetStatus; committed_at: string | null }[]): boolean {
  return targets.every((t) => EDITABLE.includes(t.status) && t.committed_at === null)
}

/**
 * Al mover una publicación en el calendario, ¿debe quedar programada en la nueva fecha?
 * Lo programado o por aprobar sigue igual; lo vencido o fallido se reprograma (mover es "reprogramar").
 * Los borradores siguen siendo borradores y lo pausado espera a que se reconecte la cuenta.
 */
export function schedulesOnMove(targets: { status: TargetStatus }[]): boolean {
  return targets.some((t) => t.status === 'scheduled' || t.status === 'pending_approval' || t.status === 'expired' || t.status === 'failed')
}

export function needsAttention(status: string): boolean {
  return ['needs_review', 'failed', 'expired', 'paused', 'pending_approval'].includes(status)
}
