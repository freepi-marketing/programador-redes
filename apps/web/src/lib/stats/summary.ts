import { brandLocalToUtc, dayKeyInTz, shiftDay } from '@/lib/time'

export interface StatsPost {
  /** Cuenta real (red + external_id): la misma cuenta ligada a dos marcas comparte clave. */
  accountKey: string
  externalPostId: string
  publishedAt: string
  syncedAt: string
  views: number | null
  reach: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  saves: number | null
  completionRate: number | null
}
export interface FollowerRow { accountKey: string; day: string; followers: number | null }
export interface FollowerPoint { day: string; followers: number }
export interface RetentionPoint { sec: number; share: number }
export type PostSort = 'views' | 'saves' | 'shares' | 'completionRate'

export const POST_SORTS: { id: PostSort; param: string; label: string }[] = [
  { id: 'views', param: 'vistas', label: 'Vistas' },
  { id: 'saves', param: 'guardados', label: 'Guardados' },
  { id: 'shares', param: 'compartidos', label: 'Compartidos' },
  { id: 'completionRate', param: 'completa', label: 'Vista completa' },
]
export const PERIODS = [7, 30, 90] as const
export const STATS_NETWORKS = ['instagram', 'facebook', 'tiktok'] as const
export type StatsNetwork = (typeof STATS_NETWORKS)[number]

export const parsePeriod = (value?: string): number => PERIODS.find((p) => String(p) === value) ?? 30
export const parseNetwork = (value?: string): StatsNetwork | null => STATS_NETWORKS.find((n) => n === value) ?? null
export const parseSort = (value?: string): PostSort => POST_SORTS.find((s) => s.param === value)?.id ?? 'views'

const MONTHS_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'] as const
const MONTHS_SHORT_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'] as const

/** Mes calendario válido en formato AAAA-MM. */
export function parseMonth(value?: string): string | null {
  if (!value) return null
  const m = /^(\d{4})-(\d{2})$/.exec(value.trim())
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  if (year < 2020 || year > 2099 || month < 1 || month > 12) return null
  return `${m[1]}-${m[2]}`
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + delta
  return { year: Math.floor(total / 12), month: (total % 12) + 1 }
}

/** Ventana exacta de un mes calendario (y el mes anterior para comparar) en la zona horaria del equipo. */
export function monthWindow(ym: string, timeZone: string) {
  const [yStr, mStr] = ym.split('-')
  const year = Number(yStr)
  const month = Number(mStr)
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const startDay = `${year}-${pad2(month)}-01`
  const endDay = `${year}-${pad2(month)}-${pad2(days)}`
  const next = shiftMonth(year, month, 1)
  const nextStartDay = `${next.year}-${pad2(next.month)}-01`
  const prev = shiftMonth(year, month, -1)
  const prevStartDay = `${prev.year}-${pad2(prev.month)}-01`
  return {
    ym,
    days,
    startDay,
    endDay,
    startIso: brandLocalToUtc(`${startDay}T00:00`, timeZone),
    endIso: brandLocalToUtc(`${nextStartDay}T00:00`, timeZone),
    prevStartDay,
    prevStartIso: brandLocalToUtc(`${prevStartDay}T00:00`, timeZone),
    label: `${MONTHS_ES[month - 1]} ${year}`,
    prevLabel: `${MONTHS_ES[prev.month - 1]} ${prev.year}`,
  }
}

/** Últimos `count` meses calendario (del más antiguo al actual) para botones rápidos en Estadísticas. */
export function recentMonths(now: number, count: number, timeZone: string): { ym: string; shortLabel: string; label: string }[] {
  const today = dayKeyInTz(new Date(now).toISOString(), timeZone)
  const [yStr, mStr] = today.split('-')
  const year = Number(yStr)
  const month = Number(mStr)
  const out: { ym: string; shortLabel: string; label: string }[] = []
  for (let i = count - 1; i >= 0; i--) {
    const cur = shiftMonth(year, month, -i)
    out.push({
      ym: `${cur.year}-${pad2(cur.month)}`,
      shortLabel: MONTHS_SHORT_ES[cur.month - 1]!,
      label: `${MONTHS_ES[cur.month - 1]} ${cur.year}`,
    })
  }
  return out
}

export const accountKey = (a: { network: string; external_id: string }) => `${a.network}:${a.external_id}`

/** Suma ignorando null; si no hay ningún dato, null (nunca 0). */
function sum(values: (number | null)[]): number | null {
  const known = values.filter((v): v is number => v !== null)
  return known.length ? known.reduce((a, b) => a + b, 0) : null
}

/** Primer día del periodo (hoy cuenta): 7 días son 7 fechas. */
export function periodStart(now: number, days: number, timeZone: string): { day: string; iso: string } {
  const iso = new Date(now).toISOString()
  const day = shiftDay(dayKeyInTz(iso, timeZone), -(days - 1))
  return { day, iso: brandLocalToUtc(`${day}T00:00`, timeZone) }
}

/** Solo enlaces web: lo guardado termina en un href. */
export function safeHttpUrl(value: string | null): string | null {
  return value && /^https?:\/\//i.test(value) ? value : null
}

export function interactionsOf(p: Pick<StatsPost, 'likes' | 'comments' | 'shares' | 'saves'>): number | null {
  return sum([p.likes, p.comments, p.shares, p.saves])
}

export function sumPosts(posts: StatsPost[]) {
  const total = (key: 'views' | 'reach' | 'likes' | 'comments' | 'shares' | 'saves') => sum(posts.map((p) => p[key]))
  return {
    views: total('views'),
    reach: total('reach'),
    likes: total('likes'),
    comments: total('comments'),
    shares: total('shares'),
    saves: total('saves'),
    interactions: sum(posts.map(interactionsOf)),
  }
}

/** Una vez por cuenta real; gana la fila sincronizada más reciente. */
export function dedupeAccounts<T extends { network: string; external_id: string; stats_synced_at: string | null }>(accounts: T[]): T[] {
  const byKey = new Map<string, T>()
  for (const account of accounts) {
    const key = accountKey(account)
    const seen = byKey.get(key)
    if (!seen || (account.stats_synced_at ?? '') > (seen.stats_synced_at ?? '')) byKey.set(key, account)
  }
  return [...byKey.values()]
}

export function dedupePosts<T extends StatsPost>(posts: T[]): T[] {
  const byKey = new Map<string, T>()
  for (const post of posts) {
    const key = `${post.accountKey}|${post.externalPostId}`
    const seen = byKey.get(key)
    if (!seen || post.syncedAt > seen.syncedAt) byKey.set(key, post)
  }
  return [...byKey.values()]
}

export function dedupeFollowerRows(rows: FollowerRow[]): FollowerRow[] {
  const byKey = new Map<string, FollowerRow>()
  for (const row of rows) {
    const key = `${row.accountKey}|${row.day}`
    const seen = byKey.get(key)
    if (!seen || (seen.followers === null && row.followers !== null)) byKey.set(key, row)
  }
  return [...byKey.values()]
}

export function followerSeries(rows: FollowerRow[]): Map<string, FollowerPoint[]> {
  const series = new Map<string, FollowerPoint[]>()
  for (const { accountKey: key, day, followers } of rows) {
    if (followers === null) continue
    series.set(key, [...(series.get(key) ?? []), { day, followers }])
  }
  for (const points of series.values()) points.sort((a, b) => a.day.localeCompare(b.day))
  return series
}

export function followersDelta(series: FollowerPoint[]): number | null {
  return series.length < 2 ? null : series[series.length - 1].followers - series[0].followers
}

export function topPosts<T extends StatsPost>(posts: T[], n: number, by: PostSort = 'views'): T[] {
  const desc = (a: number | null, b: number | null) => (b ?? -Infinity) - (a ?? -Infinity) || 0
  return [...posts]
    .sort((a, b) => desc(a[by], b[by]) || desc(a.views, b.views) || desc(interactionsOf(a), interactionsOf(b)) || b.publishedAt.localeCompare(a.publishedAt))
    .slice(0, n)
}

/** La curva guardada es jsonb: solo se confía en lo que se puede dibujar. */
export function parseRetention(value: unknown): RetentionPoint[] | null {
  if (!Array.isArray(value)) return null
  const points = value
    .filter((p): p is RetentionPoint => Number.isFinite(p?.sec) && Number.isFinite(p?.share) && typeof p.sec === 'number' && typeof p.share === 'number')
    .map(({ sec, share }) => ({ sec, share }))
    .sort((a, b) => a.sec - b.sec)
  return points.length < 2 ? null : points
}

export function retentionSummary(curve: RetentionPoint[]): string {
  const first = curve[0]
  const middle = curve[Math.floor((curve.length - 1) / 2)]
  const last = curve[curve.length - 1]
  return `Al segundo ${first.sec} sigue viendo ${formatPercent(first.share)}; al segundo ${middle.sec}, ${formatPercent(middle.share)}; al segundo ${last.sec}, ${formatPercent(last.share)}.`
}

export function followersSummary(series: FollowerPoint[]): string {
  const first = series[0]
  const last = series[series.length - 1]
  return `De ${formatCount(first.followers)} a ${formatCount(last.followers)} seguidores entre el ${formatDay(first.day)} y el ${formatDay(last.day)} (${formatDelta(last.followers - first.followers)}).`
}

const NUMBER = new Intl.NumberFormat('en-US')
export const EMPTY = '—'

export const formatCount = (value: number | null): string => (value === null ? EMPTY : NUMBER.format(value))
export const formatDelta = (value: number): string => `${value > 0 ? '+' : ''}${NUMBER.format(value)}`
export const formatPercent = (share: number | null): string => (share === null ? EMPTY : `${Math.round(share * 100)}%`)

export function formatWatchTime(ms: number | null): string {
  if (ms === null) return EMPTY
  const seconds = ms / 1000
  if (seconds < 60) return `${Math.round(seconds * 10) / 10} s`
  const whole = Math.round(seconds)
  return `${Math.floor(whole / 60)} min ${whole % 60} s`
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** 'YYYY-MM-DD' → '5 oct'. */
export function formatDay(day: string): string {
  const [, month, date] = day.split('-').map(Number)
  return `${date} ${MONTHS[month - 1]}`
}

export function timeAgo(iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000)
  if (minutes < 1) return 'hace un momento'
  if (minutes < 60) return `hace ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `hace ${hours} h`
  const days = Math.floor(hours / 24)
  return `hace ${days} ${days === 1 ? 'día' : 'días'}`
}
