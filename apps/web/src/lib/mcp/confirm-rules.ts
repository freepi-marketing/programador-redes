import { readCover, readTikTokOptions, type TikTokPrivacy } from '@programador/publishers/rules'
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

/** Lo que hay que decir de una red además de su formato: privacidad de TikTok y portada de Instagram. */
export function networkExtras(network: string, options: Record<string, unknown>): string[] {
  if (network === 'tiktok') return [`privacidad: ${TIKTOK_PRIVACY_LABEL[readTikTokOptions(options).privacy]}`]
  if (network === 'instagram' && readCover(options)) return ['portada elegida']
  return []
}

const TIKTOK_PRIVACY_LABEL: Record<TikTokPrivacy, string> = {
  PUBLIC_TO_EVERYONE: 'Todos',
  MUTUAL_FOLLOW_FRIENDS: 'Amigos',
  FOLLOWER_OF_CREATOR: 'Seguidores',
  SELF_ONLY: 'Solo yo',
}

/** Destinos que cambian con la acción: desprogramar no toca lo publicado y aprobar solo lo que está por aprobar. */
export function affectedStatuses(action: ConfirmAction): TargetStatus[] | null {
  if (action === 'unschedule') return UNSCHEDULABLE
  if (action === 'approve') return ['pending_approval']
  return null
}

/** Si la confirmación no responde, pudo haberse ejecutado: no se confunde con un rechazo. */
export const CONFIRM_LOST = 'No sé si se ejecutó; revisa con get_post antes de reintentar.'

export interface NetworkLine {
  /** Red y cuenta, p. ej. "instagram @freepiio". */
  label: string
  format: string
  /** Texto propio de esa red; vacío si usa el texto base. */
  override: string
  /** Detalles que cambian lo que sale (networkExtras). */
  extra: string[]
}

export interface ConfirmationSummary {
  action: ConfirmAction
  confirmationId: string
  brand: string
  timezone: string
  /** Fecha local "YYYY-MM-DDTHH:mm"; null en publicar ya. */
  whenLocal: string | null
  caption: string
  title: string | null
  /** Solo las redes que cambian con la acción. */
  networks: NetworkLine[]
  mediaCount: number
  /** Avisos amarillos ya formateados (formatIssues); vacío si no hay. */
  warnings: string
}

function networkLine(n: NetworkLine): string {
  const parts = [`${n.label} (${n.format})`, ...n.extra]
  if (n.override) parts.push(`texto propio: ${n.override}`)
  return `  · ${parts.join(' · ')}`
}

export function formatConfirmation(s: ConfirmationSummary): string {
  const date = s.whenLocal ? `${s.whenLocal.replace('T', ' ')} (${s.timezone})` : null
  const when = s.action === 'publish_now'
    ? 'Cuándo: en unos 2 minutos'
    : s.action === 'unschedule'
      ? `${date ? `Ya no sale el ${date}` : 'Ya no sale'}; queda como borrador (la fecha se conserva como tentativa).`
      : `Cuándo: ${date ?? 'sin fecha'}`
  const approves = s.action === 'schedule' || s.action === 'publish_now' || s.action === 'reschedule' || s.action === 'approve'
  return [
    `${LABEL[s.action]} · ${s.brand}${s.title ? ` · "${s.title}"` : ''}`,
    when,
    'Redes:',
    ...s.networks.map(networkLine),
    `Archivos: ${s.mediaCount}`,
    `Texto: ${s.caption}`,
    s.warnings,
    approves ? 'Queda aprobada al confirmar.' : '',
    '',
    `Muestra este resumen a la persona tal cual. Solo si responde que sí, llama confirm con confirmation_id ${s.confirmationId} (vence en 10 minutos).`,
  ].filter((line, i, all) => line !== '' || i === all.length - 2).join('\n')
}
