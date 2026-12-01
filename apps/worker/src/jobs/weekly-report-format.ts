/** Ventana de la semana y texto del reporte semanal. Sin base ni red: se prueba solo. */

export const REPORT_TZ = 'America/Mexico_City'
const SEND_HOUR = 9
/** Si el worker estuvo caído el lunes, el reporte todavía sale hasta el martes a esta hora. */
const SEND_WINDOW_MS = 24 * 60 * 60_000

const DAY_MS = 24 * 60 * 60_000
const NETWORK_LABEL: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube', linkedin: 'LinkedIn' }
const NETWORK_ORDER = ['instagram', 'tiktok', 'facebook', 'youtube', 'linkedin']
const number = new Intl.NumberFormat('es-MX')
const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 })
const dayMonth = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' })

function localParts(ms: number, tz: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short' })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  )
  return { y: Number(parts.year), m: Number(parts.month), d: Number(parts.day), h: Number(parts.hour), min: Number(parts.minute), s: Number(parts.second), weekday: parts.weekday as string }
}

/** Instante UTC de la medianoche local de un día 'YYYY-MM-DD'. */
export function localMidnight(day: string, tz: string): number {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  const guess = Date.UTC(y, m - 1, d)
  const p = localParts(guess, tz)
  const offset = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - guess
  return guess - offset
}

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const addDays = (day: string, n: number) => isoDay(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS)

export interface Week {
  /** Lunes y domingo de la semana que se reporta (días locales). */
  start: string
  end: string
  /** Lunes de la semana anterior, para comparar. */
  prevStart: string
  /** Lunes de la semana en curso (la que viene, para lo programado). */
  nextStart: string
  /** Llave para no repetir: AAAAMMDD del lunes reportado. */
  key: number
}

/** La semana que toca reportar, o null si no es momento (solo del lunes a las 9:00 al martes a las 9:00). */
export function dueWeek(now: number, tz = REPORT_TZ): Week | null {
  const p = localParts(now, tz)
  const today = `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`
  const sinceMonday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday)
  const nextStart = addDays(today, -sinceMonday)
  const sendAt = localMidnight(nextStart, tz) + SEND_HOUR * 60 * 60_000
  if (now < sendAt || now >= sendAt + SEND_WINDOW_MS) return null
  const start = addDays(nextStart, -7)
  return { start, end: addDays(nextStart, -1), prevStart: addDays(nextStart, -14), nextStart, key: Number(start.replaceAll('-', '')) }
}

export interface ReportPost {
  network: string
  caption: string
  permalink: string | null
  views: number | null
  saves: number | null
}

export interface BrandWeek {
  brand: string
  week: Week
  published: Record<string, number>
  failed: number
  views: number | null
  prevViews: number | null
  interactions: number | null
  prevInteractions: number | null
  saves: number | null
  followers: { network: string; total: number; delta: number | null }[]
  top: ReportPost[]
  pautas: { name: string; cost: number | null; budget: number | null }[]
  scheduledNext: number
  undatedDrafts: number
  /** Hubo publicaciones el domingo: todavía van a sumar vistas. */
  lateInWeek: boolean
  statsUrl: string | null
  /** Respuestas que salieron solas en la semana. */
  autoReplies: number
  insight?: string | null
}

/** Más de esto, el porcentaje engaña (de 5 a 1,363 vistas no es "↑ 27160 %"): se da la cifra anterior. */
const MAX_PCT = 300

const change = (now: number | null, before: number | null) => {
  if (now === null || before === null || before === 0) return ''
  const pct = Math.round(((now - before) / before) * 100)
  if (Math.abs(pct) > MAX_PCT) return ` (la semana pasada: ${number.format(before)})`
  if (pct === 0) return ' (igual que la semana pasada)'
  return ` (${pct > 0 ? '↑' : '↓'} ${Math.abs(pct)} % vs. la semana pasada)`
}

const snippet = (caption: string) => {
  const first = caption.split('\n').find((l) => l.trim())?.trim() ?? ''
  const chars = [...first]
  return chars.length > 45 ? `${chars.slice(0, 44).join('')}…` : first || 'sin texto'
}

/** Sin los parámetros de rastreo que TikTok pega a sus links. */
export function cleanLink(url: string): string {
  try {
    const u = new URL(url)
    for (const key of [...u.searchParams.keys()]) if (key.startsWith('utm_')) u.searchParams.delete(key)
    return u.toString().replace(/\?$/, '')
  } catch {
    return url
  }
}

const byNetwork = (a: string, b: string) => NETWORK_ORDER.indexOf(a) - NETWORK_ORDER.indexOf(b)

export function formatReport(w: BrandWeek): string {
  const [from, to] = [w.week.start, w.week.end].map((d) => dayMonth.format(new Date(`${d}T12:00:00Z`)))
  const title = `📊 ${w.brand} · semana del ${from} al ${to}`
  const total = Object.values(w.published).reduce((a, b) => a + b, 0)
  const out: string[] = [title, '']

  if (total === 0) {
    out.push('No hubo publicaciones esta semana.')
  } else {
    const split = Object.entries(w.published).sort(([a], [b]) => byNetwork(a, b)).map(([n, c]) => `${NETWORK_LABEL[n] ?? n} ${c}`).join(', ')
    out.push(`Publicado: ${total} (${split})${w.failed ? ` · ⚠️ ${w.failed} no ${w.failed === 1 ? 'salió' : 'salieron'}` : ' · 0 fallidas'}`)
    if (w.views !== null) out.push(`Vistas: ${number.format(w.views)}${change(w.views, w.prevViews)}`)
    if (w.interactions !== null) out.push(`Interacciones: ${number.format(w.interactions)}${change(w.interactions, w.prevInteractions)}${w.saves ? ` · guardados: ${number.format(w.saves)}` : ''}`)
    if (w.lateInWeek) out.push('(lo del domingo todavía va a sumar)')
  }
  if (total === 0 && w.failed) out.push(`⚠️ ${w.failed} ${w.failed === 1 ? 'publicación no salió' : 'publicaciones no salieron'}.`)
  if (w.autoReplies > 0) out.push(`🤖 ${w.autoReplies} ${w.autoReplies === 1 ? 'respuesta automática' : 'respuestas automáticas'}`)

  if (w.followers.length) {
    out.push('', 'Seguidores')
    out.push(
      [...w.followers]
        .sort((a, b) => byNetwork(a.network, b.network))
        .map((f) => `${NETWORK_LABEL[f.network] ?? f.network} ${number.format(f.total)}${f.delta === null ? '' : ` (${f.delta > 0 ? '+' : ''}${number.format(f.delta)})`}`)
        .join(' · '),
    )
  }

  if (w.top.length) {
    out.push('', '🏆 Lo mejor de la semana')
    w.top.forEach((p, i) => {
      const metrics = [p.views !== null ? `${number.format(p.views)} vistas` : null, p.saves ? `${number.format(p.saves)} ${p.saves === 1 ? 'guardado' : 'guardados'}` : null].filter(Boolean).join(' · ')
      out.push(`${i + 1}. "${snippet(p.caption)}" (${NETWORK_LABEL[p.network] ?? p.network})${metrics ? ` · ${metrics}` : ''}`)
      if (p.permalink) out.push(`   ${cleanLink(p.permalink)}`)
    })
  }

  if (w.pautas.length) {
    out.push('', '💰 Pautas activas')
    for (const p of w.pautas) {
      const cost = p.cost === null ? 'sin gasto registrado' : money.format(p.cost)
      const share = p.cost !== null && p.budget ? ` (${Math.round((p.cost / p.budget) * 100)} %)` : ''
      out.push(`${p.name} · ${cost}${p.budget ? ` de ${money.format(p.budget)}${share}` : ''}`)
    }
  }

  out.push('', `🗓️ Esta semana: ${w.scheduledNext} ${w.scheduledNext === 1 ? 'programada' : 'programadas'}${w.undatedDrafts ? ` · ${w.undatedDrafts} ${w.undatedDrafts === 1 ? 'borrador' : 'borradores'} sin fecha` : ''}`)
  if (w.insight) out.push('', `💡 ${w.insight}`)
  if (w.statsUrl) out.push('', `Ver estadísticas: ${w.statsUrl}`)
  return out.join('\n')
}
