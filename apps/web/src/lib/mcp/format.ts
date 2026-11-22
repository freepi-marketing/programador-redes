import { STATUS_LABEL, type TargetStatus } from '@/lib/posts/status'
import { brandLocalToUtc, dayKeyInTz, shiftDay, timeInTz } from '@/lib/time'

export interface BrandSummary {
  id: string
  name: string
  timezone: string
  accounts: { network: string; display_name: string; status: string }[]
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
}

export interface PostDetail extends Omit<AgendaPost, 'scheduled_at' | 'targets'> {
  scheduled_at: string | null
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
        ? b.accounts.map((a) => `  · ${a.network} ${a.display_name}: ${ACCOUNT_STATUS[a.status] ?? a.status}`)
        : ['  · sin cuentas conectadas']),
    ])
    .join('\n')
}

function snippet(post: { title: string | null; caption: string }): string {
  if (post.title?.trim()) return post.title.trim()
  const text = post.caption.replace(/\s+/g, ' ').trim()
  if (!text) return '(sin texto)'
  return text.length > 80 ? `${text.slice(0, 80).trimEnd()}…` : text
}

function targetState(t: AgendaTarget): string {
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
    if (t.status === 'published') {
      lines.push(t.stats
        ? `    vistas ${n(t.stats.views)} · alcance ${n(t.stats.reach)} · me gusta ${n(t.stats.likes)} · comentarios ${n(t.stats.comments)} · compartidos ${n(t.stats.shares)} · guardados ${n(t.stats.saves)}`
        : '    sin números todavía')
    }
  }
  return lines.join('\n')
}
