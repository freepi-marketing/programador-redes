import { isEditable, type TargetStatus } from '@/lib/posts/status'

export type ConfirmAction = 'schedule' | 'publish_now' | 'reschedule' | 'unschedule' | 'approve'

type State = { status: TargetStatus; committed_at: string | null }

const SCHEDULED: TargetStatus[] = ['scheduled', 'pending_approval']
const UNSCHEDULABLE: TargetStatus[] = ['pending_approval', 'scheduled', 'failed', 'expired', 'paused']

/** Por qué la acción no vale para el estado actual; null si vale. La base lo vuelve a revisar al confirmar. */
export function actionProblem(action: ConfirmAction, states: State[]): string | null {
  if (states.length === 0) return 'La publicación no tiene redes.'
  if (action === 'schedule' || action === 'publish_now' || action === 'reschedule') {
    if (!isEditable(states)) return 'Ya está saliendo o salió; no se puede programar.'
    const scheduled = states.some((s) => SCHEDULED.includes(s.status))
    if (action === 'schedule' && scheduled) return 'Ya está programada; usa prepare_reschedule para cambiar la fecha.'
    if (action === 'reschedule' && !scheduled) return 'No está programada; usa prepare_schedule.'
    return null
  }
  if (action === 'unschedule') {
    if (states.some((s) => s.status === 'publishing')) return 'Se está publicando en este momento; espera un minuto.'
    if (states.some((s) => s.committed_at !== null && s.status !== 'published')) return 'Ya pasó el punto sin retorno; no se puede desprogramar.'
    if (!states.some((s) => UNSCHEDULABLE.includes(s.status))) return 'No hay nada programado que quitar.'
    return null
  }
  if (!states.some((s) => s.status === 'pending_approval')) return 'No hay nada por aprobar.'
  return null
}

const LABEL: Record<ConfirmAction, string> = {
  schedule: 'Programar',
  publish_now: 'Publicar ya',
  reschedule: 'Cambiar fecha',
  unschedule: 'Desprogramar (vuelve a borrador)',
  approve: 'Aprobar',
}

const CAPTION_MAX = 280

export interface ConfirmationSummary {
  action: ConfirmAction
  confirmationId: string
  brand: string
  timezone: string
  /** Fecha local "YYYY-MM-DDTHH:mm"; null en publicar ya. */
  whenLocal: string | null
  caption: string
  title: string | null
  networks: string[]
  mediaCount: number
  /** Avisos amarillos ya formateados (formatIssues); vacío si no hay. */
  warnings: string
}

export function formatConfirmation(s: ConfirmationSummary): string {
  const caption = s.caption.length > CAPTION_MAX ? `${s.caption.slice(0, CAPTION_MAX)}…` : s.caption
  const when = s.action === 'publish_now'
    ? 'en unos 2 minutos'
    : s.whenLocal ? `${s.whenLocal.replace('T', ' ')} (${s.timezone})` : 'sin fecha'
  const approves = s.action === 'schedule' || s.action === 'publish_now' || s.action === 'reschedule' || s.action === 'approve'
  return [
    `${LABEL[s.action]} · ${s.brand}${s.title ? ` · "${s.title}"` : ''}`,
    `Cuándo: ${when}`,
    `Redes: ${s.networks.join(', ')}`,
    `Archivos: ${s.mediaCount}`,
    `Texto: ${caption}`,
    s.warnings,
    approves ? 'Queda aprobada al confirmar.' : '',
    '',
    `Muestra este resumen a la persona tal cual. Solo si responde que sí, llama confirm con confirmation_id ${s.confirmationId} (vence en 10 minutos).`,
  ].filter((line, i, all) => line !== '' || i === all.length - 2).join('\n')
}
