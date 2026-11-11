import { dayKeyInTz, shiftDay } from '@/lib/time'
import { interactionsOf, type StatsPost } from './summary'

/** Desgloses de la página de Estadísticas. Sin base ni red: se prueban solos. */

export interface BreakdownPost extends StatsPost {
  network: string
  mediaType: string | null
  timezone: string
}

/** Cambio contra el periodo anterior, en porcentaje entero; null si no hay con qué comparar. */
export function change(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null
  return Math.round(((current - previous) / previous) * 100)
}

export type Metric = 'views' | 'reach' | 'interactions' | 'saves' | 'shares'
const valueOf = (p: StatsPost, metric: Metric): number => (metric === 'interactions' ? interactionsOf(p) : p[metric]) ?? 0

/** Una entrada por día del periodo (también los días sin publicaciones), según el día en que se publicó. */
export function dailySeries(posts: BreakdownPost[], startDay: string, days: number, metric: Metric = 'views'): { day: string; value: number; posts: number }[] {
  const byDay = new Map<string, { value: number; posts: number }>()
  for (const p of posts) {
    const day = dayKeyInTz(p.publishedAt, p.timezone)
    const entry = byDay.get(day) ?? { value: 0, posts: 0 }
    entry.value += valueOf(p, metric)
    entry.posts++
    byDay.set(day, entry)
  }
  return Array.from({ length: days }, (_, i) => {
    const day = shiftDay(startDay, i)
    return { day, ...(byDay.get(day) ?? { value: 0, posts: 0 }) }
  })
}

/** La serie diaria resumida en pocos tramos, para una mini tendencia. */
export function buckets(series: { value: number }[], count = 8): number[] {
  const size = Math.max(1, Math.ceil(series.length / count))
  const out: number[] = []
  for (let i = 0; i < series.length; i += size) out.push(series.slice(i, i + size).reduce((a, s) => a + s.value, 0))
  return out
}

export interface Slice { key: string; posts: number; views: number; perPost: number }

function group(posts: BreakdownPost[], keyOf: (p: BreakdownPost) => string): Slice[] {
  const map = new Map<string, { posts: number; views: number }>()
  for (const p of posts) {
    const key = keyOf(p)
    const entry = map.get(key) ?? { posts: 0, views: 0 }
    entry.posts++
    entry.views += p.views ?? 0
    map.set(key, entry)
  }
  return [...map].map(([key, v]) => ({ key, ...v, perPost: Math.round(v.views / v.posts) })).sort((a, b) => b.views - a.views)
}

export const byNetwork = (posts: BreakdownPost[]): Slice[] => group(posts, (p) => p.network)

/** Cada red nombra sus formatos a su manera: aquí se juntan en palabras del equipo. */
export function formatLabel(network: string, mediaType: string | null): string {
  const type = (mediaType ?? '').toUpperCase()
  if (type.includes('CAROUSEL') || type === 'PHOTO') return 'Carruseles'
  if (network === 'instagram') return type === 'REELS' || type === 'VIDEO' ? 'Reels' : type === 'IMAGE' ? 'Imágenes' : 'Publicaciones de Instagram'
  if (network === 'tiktok') return 'Videos de TikTok'
  if (network === 'facebook') return type === 'VIDEO' || type === 'REEL' ? 'Videos de Facebook' : 'Publicaciones de Facebook'
  return 'Otras'
}

/** Ordenado por vistas por pieza: lo que importa es qué formato rinde, no cuál se usó más. */
export const byFormat = (posts: BreakdownPost[]): Slice[] => group(posts, (p) => formatLabel(p.network, p.mediaType)).sort((a, b) => b.perPost - a.perPost)

export interface HeatCell { weekday: number; hour: number; posts: number; perPost: number }

const HOUR = new Map<string, Intl.DateTimeFormat>()
function localWeekdayHour(iso: string, tz: string): { weekday: number; hour: number } {
  let format = HOUR.get(tz)
  if (!format) HOUR.set(tz, (format = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: '2-digit', hourCycle: 'h23' })))
  const parts = Object.fromEntries(format.formatToParts(new Date(iso)).map((p) => [p.type, p.value]))
  // 0 = lunes … 6 = domingo, como el calendario.
  return { weekday: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday!), hour: Number(parts.hour) }
}

/** Vistas por pieza según día y hora en que se publicó (hora de la marca). */
export function heatmap(posts: BreakdownPost[]): { cells: HeatCell[]; hours: number[]; best: HeatCell | null } {
  const map = new Map<string, { weekday: number; hour: number; posts: number; views: number }>()
  for (const p of posts) {
    const { weekday, hour } = localWeekdayHour(p.publishedAt, p.timezone)
    const key = `${weekday}-${hour}`
    const entry = map.get(key) ?? { weekday, hour, posts: 0, views: 0 }
    entry.posts++
    entry.views += p.views ?? 0
    map.set(key, entry)
  }
  const cells = [...map.values()].map(({ views, ...c }) => ({ ...c, perPost: Math.round(views / c.posts) }))
  const hours = [...new Set(cells.map((c) => c.hour))].sort((a, b) => a - b)
  const best = cells.reduce<HeatCell | null>((top, c) => (!top || c.perPost > top.perPost ? c : top), null)
  return { cells, hours, best }
}

export const WEEKDAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
export const hourLabel = (hour: number) => `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 ? 'am' : 'pm'}`
