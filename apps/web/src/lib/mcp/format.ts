import type { Issue } from '@programador/publishers/rules'
import { STATUS_LABEL, type TargetStatus } from '@/lib/posts/status'
import { brandLocalToUtc, dayKeyInTz, shiftDay, timeInTz } from '@/lib/time'

export interface BrandSummary {
  id: string
  name: string
  timezone: string
  accounts: { id: string; network: string; display_name: string; status: string }[]
}

export interface AgendaTarget {
  network: string
  account: string
  status: TargetStatus
  format: string
  permalink: string | null
  last_error: string | null
}

export interface AgendaPost {
  id: string
  brand: string
  timezone: string
  title: string | null
  caption: string
  scheduled_at: string
  source: 'panel' | 'claude'
  targets: AgendaTarget[]
}

export interface PostStatsLite {
  views: number | null
  reach: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  saves: number | null
  thumbnail_url?: string | null
}

export interface PostDetail extends Omit<AgendaPost, 'scheduled_at' | 'targets'> {
  scheduled_at: string | null
  /** En la papelera desde esta fecha. */
  deleted_at?: string | null
  targets: (AgendaTarget & { published_at: string | null; stats: PostStatsLite | null })[]
}

const ACCOUNT_STATUS: Record<string, string> = { active: 'conectada', needs_reconnect: 'por reconectar', disabled: 'desactivada' }

/** Días locales de la marca [from, from + days) en UTC, para filtrar scheduled_at. */
export function agendaRange(from: string, days: number, tz: string) {
  const to = shiftDay(from, days)
  return {
    fromIso: brandLocalToUtc(`${from}T00:00`, tz),
    toIso: brandLocalToUtc(`${to}T00:00`, tz),
    label: days === 1 ? from : `${from} al ${shiftDay(from, days - 1)}`,
  }
}

export function formatBrands(brands: BrandSummary[]): string {
  if (!brands.length) return 'No hay marcas visibles para tu cuenta.'
  return brands
    .flatMap((b) => [
      `${b.name} (id ${b.id}, zona ${b.timezone})`,
      ...(b.accounts.length
        ? b.accounts.map((a) => `  · ${a.network} ${a.display_name} (cuenta ${a.id}): ${ACCOUNT_STATUS[a.status] ?? a.status}`)
        : ['  · sin cuentas conectadas']),
    ])
    .join('\n')
}

function snippet(post: { title: string | null; caption: string }): string {
  if (post.title?.trim()) return post.title.trim()
  const text = post.caption.replace(/\s+/g, ' ').trim()
  if (!text) return '(sin texto)'
  // Cortar por caracteres (code points) para no partir emojis UTF-16 y romper el JSON del conector.
  const chars = [...text]
  return chars.length > 80 ? `${chars.slice(0, 80).join('').trimEnd()}…` : text
}

function targetState(t: Pick<AgendaTarget, 'status' | 'last_error'>): string {
  const label = STATUS_LABEL[t.status] ?? t.status
  return t.last_error && t.status === 'failed' ? `${label} (${t.last_error})` : label
}

const plural = (n: number) => `${n} ${n === 1 ? 'publicación' : 'publicaciones'}`

export function formatAgenda(posts: AgendaPost[], label: string): string {
  if (!posts.length) return `No hay publicaciones con fecha en ${label}.`
  const lines = [`Agenda ${label} (${plural(posts.length)})`]
  let currentDay = ''
  for (const p of posts) {
    const day = dayKeyInTz(p.scheduled_at, p.timezone)
    if (day !== currentDay) {
      lines.push('', day)
      currentDay = day
    }
    const networks = p.targets.map((t) => `${t.network}: ${targetState(t)}`).join(', ') || 'sin redes'
    const origin = p.source === 'claude' ? ' · creada por Claude' : ''
    lines.push(`  ${timeInTz(p.scheduled_at, p.timezone)} · ${p.brand} · ${snippet(p)} · ${networks}${origin} · id ${p.id}`)
  }
  return lines.join('\n')
}

/** Sin dato (la red no lo da o no ha llegado) es "—", no 0. */
const n = (value: number | null) => (value === null ? '—' : value.toLocaleString('en-US'))

function localStamp(iso: string, tz: string): string {
  return `${dayKeyInTz(iso, tz)} ${timeInTz(iso, tz)}`
}

export function formatPost(post: PostDetail): string {
  const lines = [
    `${snippet(post)} · ${post.brand} · id ${post.id}`,
    `Fecha: ${post.scheduled_at ? `${localStamp(post.scheduled_at, post.timezone)} (${post.timezone})` : 'sin fecha (borrador)'}`,
    post.source === 'claude' ? 'Creada por Claude' : 'Creada desde el panel',
    ...(post.deleted_at ? [`En la papelera desde el ${localStamp(post.deleted_at, post.timezone)}; se borra sola a los 30 días (restore_from_trash la regresa como borrador).`] : []),
    '',
    'Texto:',
    post.caption || '(sin texto)',
    '',
    'Redes:',
  ]
  if (!post.targets.length) lines.push('  · sin redes elegidas')
  for (const t of post.targets) {
    const when = t.status === 'published' && t.published_at ? ` el ${localStamp(t.published_at, post.timezone)}` : ''
    const link = t.permalink ? ` · ${t.permalink}` : ''
    lines.push(`  · ${t.network} ${t.account} (${t.format}): ${targetState(t)}${when}${link}`)
    if (t.status === 'published' || t.status === 'removed' || t.status === 'removing') {
      lines.push(t.stats
        ? `    vistas ${n(t.stats.views)} · alcance ${n(t.stats.reach)} · me gusta ${n(t.stats.likes)} · comentarios ${n(t.stats.comments)} · compartidos ${n(t.stats.shares)} · guardados ${n(t.stats.saves)}`
        : '    sin números todavía')
      if (t.stats?.thumbnail_url) lines.push(`    portada: ${t.stats.thumbnail_url}`)
    }
  }
  return lines.join('\n')
}

export interface PendingTarget {
  postId: string
  brand: string
  timezone: string
  title: string | null
  caption: string
  scheduled_at: string | null
  network: string
  account: string
  status: TargetStatus
  last_error: string | null
}
export interface PendingAccount { brand: string; network: string; account: string; status: string }

export const PENDING_TRUNCATED = '(Se muestran solo los más recientes; revisa Pendientes en el panel para ver todo.)'

export function formatPending(input: { targets: PendingTarget[]; accounts: PendingAccount[]; truncated?: boolean }): string {
  if (!input.targets.length && !input.accounts.length) return 'No hay pendientes ni cuentas por reconectar.'
  const lines: string[] = []
  if (input.targets.length) {
    lines.push(`Pendientes (${input.targets.length})`)
    for (const t of input.targets) {
      const when = t.scheduled_at ? ` · ${localStamp(t.scheduled_at, t.timezone)}` : ''
      lines.push(`  · ${t.brand} · ${snippet(t)} · ${t.network} ${t.account}: ${targetState(t)}${when} · id ${t.postId}`)
    }
  }
  if (input.accounts.length) {
    if (lines.length) lines.push('')
    lines.push(`Cuentas por reconectar (${input.accounts.length})`)
    for (const a of input.accounts) lines.push(`  · ${a.brand} · ${a.network} ${a.account}`)
  }
  if (input.truncated) lines.push('', PENDING_TRUNCATED)
  return lines.join('\n')
}

export interface MetaCampaign { name: string; status: string; running: boolean }
export interface PautaSummary {
  id: string
  brand: string
  name: string
  platform: string
  startsOn: string | null
  endsOn: string | null
  budget: number | null
  cost: number | null
  currency: string
  running: boolean | null
  campaigns: MetaCampaign[]
}

const money = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const runningLabel = (r: boolean | null) => (r === null ? 'sin campañas ligadas' : r ? 'activa' : 'pausada')

export function formatPautas(pautas: PautaSummary[], loose: MetaCampaign[]): string {
  const lines: string[] = pautas.length ? [`Pautas (${pautas.length})`] : ['No hay pautas que coincidan.']
  for (const p of pautas) {
    const dates = p.startsOn || p.endsOn ? ` · ${p.startsOn ?? '¿?'} al ${p.endsOn ?? '¿?'}` : ''
    const spend = p.cost === null ? '' : ` · gasto ${money(p.cost)} ${p.currency}${p.budget === null ? '' : ` de ${money(p.budget)}`}`
    lines.push(`  · ${p.brand} · ${p.name} (${p.platform})${dates} · ${runningLabel(p.running)}${spend} · id ${p.id}`)
    for (const c of p.campaigns) lines.push(`    campaña "${c.name}": ${runningLabel(c.running)} (${c.status})`)
  }
  if (loose.length) {
    lines.push('', `Campañas de Meta que coinciden (${loose.length})`)
    for (const c of loose) lines.push(`  · "${c.name}": ${runningLabel(c.running)} (${c.status})`)
  }
  return lines.join('\n')
}

export interface MediaSummary {
  id: string
  name: string
  kind: 'image' | 'video'
  ready: boolean
  failed: boolean
  width: number
  height: number
  durationSec: number | null
  sizeBytes: number
  createdAt: string
}

export function formatMedia(brand: string, items: MediaSummary[]): string {
  if (!items.length) return `No hay archivos que coincidan en la biblioteca de ${brand}.`
  const lines = [`Biblioteca de ${brand} (${items.length} ${items.length === 1 ? 'archivo' : 'archivos'})`]
  for (const m of items) {
    const kind = m.kind === 'video' ? 'video' : 'imagen'
    if (!m.ready) {
      lines.push(`  · ${m.name} · ${kind} · ${m.failed ? 'no se pudo procesar' : 'procesando'} · id ${m.id}`)
      continue
    }
    const size = `${(m.sizeBytes / 1_000_000).toFixed(1)} MB`
    const dims = `${m.width}×${m.height}${m.durationSec === null ? '' : `, ${Math.round(m.durationSec)} s`}`
    lines.push(`  · ${m.name} · ${kind} ${dims} · ${size} · id ${m.id}`)
  }
  return lines.join('\n')
}

const CAMPAIGN_STATUS: Record<string, string> = { planned: 'planeada', active: 'activa', finished: 'terminada' }
export interface CampaignSummary { id: string; brand: string; name: string; objective: string; startsOn: string; endsOn: string; status: string }

export function formatCampaigns(items: CampaignSummary[]): string {
  if (!items.length) return 'No hay campañas de contenido.'
  return [
    `Campañas (${items.length})`,
    ...items.map((c) => `  · ${c.brand} · ${c.name} · ${c.startsOn} al ${c.endsOn} · ${CAMPAIGN_STATUS[c.status] ?? c.status}${c.objective ? ` · ${c.objective}` : ''} · id ${c.id}`),
  ].join('\n')
}

export function formatIssues(issues: Record<string, Issue[]>, labels: Map<string, string>): string {
  const withIssues = Object.entries(issues).filter(([, list]) => list.length)
  if (!withIssues.length) return 'Sin avisos: listo para programar cuando quieras.'
  const lines = ['Avisos:']
  for (const [accountId, list] of withIssues) {
    lines.push(`  · ${labels.get(accountId) ?? accountId}: ${list.map((i) => `${i.severity === 'error' ? '✗' : '⚠'} ${i.message}`).join('; ')}`)
  }
  if (withIssues.some(([, list]) => list.some((i) => i.severity === 'error'))) lines.push('Los marcados con ✗ hay que corregirlos antes de programar.')
  return lines.join('\n')
}
