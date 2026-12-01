import type { TargetStatus } from '@/lib/posts/status'
import { TEAM_TZ, utcToBrandLocal } from '@/lib/time'
import { cut, label, NETWORK_NAME, oneLine } from './comments'
import type { TargetInfo } from './read'

const DAY = 86_400_000
const CAPTION = 100
const netName = (network: string) => NETWORK_NAME[network] ?? network
const when = (iso: string, tz: string) => `${utcToBrandLocal(iso, tz).replace('T', ' ')} (${tz})`
const snippet = (caption: string, title: string | null) =>
  caption.trim() ? `"${oneLine(cut(caption.trim(), CAPTION))}"` : title ? label(title) : 'sin texto'

/** Igual que account_removal_mode en la base (migración 20261203000001): sin id, o Instagram con login directo, es manual. */
export function removalMode(network: string, externalId: string | null, login?: string | null): 'api' | 'manual' {
  if (!externalId) return 'manual'
  if (network === 'instagram') return login === 'instagram' ? 'manual' : 'api'
  return network === 'facebook' || network === 'linkedin' ? 'api' : 'manual'
}

const LIVE: TargetStatus[] = ['published', 'publishing', 'removing', 'needs_review']

/** Por qué no se puede mandar a la papelera (null si se puede). `draftsOnly`: trash_draft, sin confirmación. */
export function trashProblem(states: { status: TargetStatus; committed_at: string | null }[], draftsOnly: boolean): string | null {
  if (states.some((s) => s.status === 'published')) return 'Ya salió en alguna red: elimínala primero de las redes donde salió (prepare_remove_from_network).'
  if (states.some((s) => LIVE.includes(s.status) || (s.committed_at && s.status !== 'removed'))) return 'Se está publicando o eliminando en este momento; espera un minuto.'
  if (draftsOnly && states.some((s) => s.status === 'scheduled' || s.status === 'pending_approval')) return 'Está programada o por aprobar: usa prepare_trash.'
  return null
}

/** Qué destinos eliminar. Sin redes: todos los publicados. */
export function pickRemovalTargets(info: TargetInfo[], networks?: string[]): { targets: TargetInfo[] } | { problem: string } {
  const published = info.filter((t) => t.status === 'published')
  if (!networks?.length) {
    return published.length ? { targets: published } : { problem: 'No está publicada en ninguna red.' }
  }
  const targets: TargetInfo[] = []
  for (const network of new Set(networks)) {
    const found = published.filter((t) => t.network === network)
    if (!found.length) return { problem: `No está publicada en ${netName(network)}.` }
    targets.push(...found)
  }
  return { targets }
}

export interface TrashSummaryPost { id: string; brand: string; timezone: string; caption: string; title: string | null; scheduledAt: string | null; scheduled: boolean }

export function formatTrashConfirmation(confirmationId: string, posts: TrashSummaryPost[]): string {
  const lines = [`Mandar a la papelera ${posts.length === 1 ? '1 publicación' : `${posts.length} publicaciones`}:`]
  for (const p of posts) {
    const date = p.scheduledAt ? when(p.scheduledAt, p.timezone) : 'sin fecha'
    lines.push(`- ${label(p.brand)} · ${date}${p.scheduled ? ' · programada' : ''} · ${snippet(p.caption, p.title)}`)
  }
  if (posts.some((p) => p.scheduled)) lines.push('', 'Lo programado deja de estar programado y no sale.')
  lines.push(
    'Se pueden restaurar como borrador durante 30 días; después se borran solas.',
    '',
    `Muestra este resumen a la persona tal cual. Solo si responde que sí, llama confirm con confirmation_id ${confirmationId} (vence en 10 minutos).`,
  )
  return lines.join('\n')
}

export function formatRemoveConfirmation(confirmationId: string, post: { brand: string; caption: string; title: string | null }, targets: TargetInfo[]): string {
  const lines = [`Eliminar de las redes · ${label(post.brand)} · ${snippet(post.caption, post.title)}`]
  for (const t of targets) {
    const where = `${netName(t.network)} ${label(t.account)}`
    lines.push(removalMode(t.network, t.externalId, t.login) === 'api'
      ? `- ${where}: el Planner la borra de la red. No se puede deshacer.`
      : `- ${where}: bórrala tú en la app${t.permalink ? ` (${t.permalink})` : ''} y confirma solo cuando ya no esté; aquí quedará como eliminada.`)
  }
  lines.push(
    'Los números se quedan en Estadísticas, marcados como eliminada. Si ya no queda en ninguna red, la publicación pasa a la papelera.',
    '',
    `Muestra este resumen a la persona tal cual. Solo si responde que sí, llama confirm con confirmation_id ${confirmationId} (vence en 10 minutos).`,
  )
  return lines.join('\n')
}

export interface TrashListItem { postId: string; brand: string; caption: string; title: string | null; deletedAt: string; networks: { network: string; status: string }[] }

export function formatTrash(items: TrashListItem[]): string {
  if (!items.length) return 'La papelera está vacía.'
  const lines = [`Papelera: ${items.length === 1 ? '1 publicación' : `${items.length} publicaciones`}. Se borran solas a los 30 días; restore_from_trash las regresa como borrador.`]
  for (const i of items) {
    const purge = utcToBrandLocal(new Date(new Date(i.deletedAt).getTime() + 30 * DAY).toISOString(), TEAM_TZ).slice(0, 10)
    const nets = i.networks.map((n) => `${netName(n.network)}${n.status === 'removed' ? ' (eliminada de la red)' : ''}`).join(', ') || 'sin redes'
    lines.push(`- ${label(i.brand)} · ${snippet(i.caption, i.title)} · ${nets} · se borra el ${purge} · id ${i.postId}`)
  }
  return lines.join('\n')
}
