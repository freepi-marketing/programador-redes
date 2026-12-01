import type { Tone } from '@/lib/ui/tone'

export type TargetStatus = 'draft' | 'pending_approval' | 'scheduled' | 'publishing' | 'published' | 'failed' | 'expired' | 'paused' | 'needs_review' | 'removing' | 'removed'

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
  removing: 'Eliminando',
  removed: 'Eliminada',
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
  removing: 'active',
  removed: 'neutral',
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

/** Lo que trajo Claude en una marca sin auto-aprobar se queda por aprobar: "ya" vencería sin salir. */
export function needsApproval(source: string | null | undefined, autoApprove: boolean | null | undefined): boolean {
  return source === 'claude' && !autoApprove
}

export const NEEDS_APPROVAL_NOW = 'Esta publicación la creó Claude y la marca pide aprobarla: prográmala con tiempo y apruébala en Pendientes.'
export const LOST_RESPONSE = 'No sabemos si se guardó; revisa el calendario antes de reintentar.'

/** Si la acción no responde pudo haberse guardado: no se confunde con un error normal. */
export async function guardLostResponse<T>(action: () => Promise<T>): Promise<T | { ok: false; error: string; lost: true }> {
  try {
    return await action()
  } catch {
    return { ok: false, error: LOST_RESPONSE, lost: true }
  }
}
