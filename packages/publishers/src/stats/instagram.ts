import type { GraphClient } from '../meta/graph'
import { createInsightsReader, num, rowsToMap, unix, type InsightRow } from './graph-reader'
import type { AccountStats, PostStat } from './types'
import type { StatsWindow } from './window'

interface IgMedia {
  id: string
  caption?: string
  media_type?: string
  media_product_type?: string
  permalink?: string
  thumbnail_url?: string
  media_url?: string
  timestamp: string
  insights?: { data?: InsightRow[] }
}

const FIELDS = 'id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp'
const POST_METRICS = ['views', 'reach', 'likes', 'comments', 'shares', 'saved']
const REEL_METRIC = 'ig_reels_avg_watch_time'

/** Sirve con los dos hosts de Graph: quien llama pasa el cliente según cómo se conectó la cuenta. */
export async function readInstagramStats(graph: GraphClient, igId: string, token: string, since: Date, window: StatsWindow): Promise<AccountStats> {
  const reader = createInsightsReader(graph, token, window)
  const media = await reader.listWithInsights<IgMedia>(`${igId}/media`, FIELDS, POST_METRICS, { limit: 50, since: unix(since) })

  // Lo que Meta rechaza depende del tipo de publicación: reel, video, imagen o carrusel.
  const rejectedByKind = new Map<string, Set<string>>()
  const posts: PostStat[] = []
  for (const m of media) {
    const isReel = m.media_product_type === 'REELS'
    const kind = `${m.media_product_type}/${m.media_type}`
    const rejected = rejectedByKind.get(kind) ?? new Set<string>()
    rejectedByKind.set(kind, rejected)
    const path = `${m.id}/insights`
    const context = `Publicación ${m.id}`
    const values = m.insights ? rowsToMap(m.insights.data ?? []) : await reader.perPost(path, POST_METRICS, context, rejected)
    // El tiempo promedio solo existe en reels: no cabe en el anidado, que se aplica a toda la lista.
    const reel = isReel ? await reader.perPost(path, [REEL_METRIC], context, rejected) : new Map<string, unknown>()
    const avgWatch = num(reel.get(REEL_METRIC))
    posts.push({
      externalId: m.id,
      publishedAt: m.timestamp,
      caption: m.caption ?? '',
      permalink: m.permalink ?? null,
      thumbnailUrl: m.thumbnail_url ?? m.media_url ?? null,
      mediaType: isReel ? 'REELS' : m.media_type ?? null,
      views: num(values.get('views')),
      reach: num(values.get('reach')),
      likes: num(values.get('likes')),
      comments: num(values.get('comments')),
      shares: num(values.get('shares')),
      saves: num(values.get('saved')),
      clicks: null,
      avgWatchMs: avgWatch === null ? null : Math.round(avgWatch),
      completionRate: null,
      retention: null,
    })
  }

  const followers = await reader.followers(igId)
  // total_value da un solo total por rango: un rango por día para conservar la fecha real.
  const rejected = new Set<string>()
  const days = []
  for (const { day, since: from, until } of window.days) {
    const values = rowsToMap(await reader.rows(`${igId}/insights`, ['views', 'reach', 'total_interactions'], 'Datos de la cuenta', { metric_type: 'total_value', period: 'day', since: from, until }, rejected))
    days.push({ day, views: num(values.get('views')), reach: num(values.get('reach')), interactions: num(values.get('total_interactions')) })
  }

  return { posts, followers, days, warnings: [...reader.warnings], ...reader.quota() }
}

export interface StoryStat {
  externalId: string
  mediaType: string | null
  thumbnailUrl: string | null
  publishedAt: string | null
  views: number | null
  reach: number | null
  replies: number | null
  tapsForward: number | null
  tapsBack: number | null
  exits: number | null
}

interface IgStoryItem {
  id: string
  media_type?: string
  thumbnail_url?: string
  media_url?: string
  timestamp?: string
}

const STORY_FIELDS = 'id,media_type,thumbnail_url,media_url,timestamp'
const STORY_METRICS_V22 = ['views', 'reach', 'replies', 'taps_forward', 'taps_back', 'exits']
const STORY_METRICS_LEGACY = ['impressions', 'reach', 'replies', 'taps_forward', 'taps_back', 'exits']

const nonNeg = (v: unknown): number | null => {
  const n = num(v)
  return n !== null && n >= 0 ? Math.round(n) : null
}

/** Lee las historias actualmente vivas (< 24 h) de una cuenta de Instagram junto con sus métricas. */
export async function readInstagramStories(graph: GraphClient, igId: string, token: string): Promise<StoryStat[]> {
  const res = await graph.get<{ data?: IgStoryItem[] }>(`${igId}/stories`, {
    access_token: token,
    fields: STORY_FIELDS,
    limit: 50,
  })
  const items = res.data ?? []
  if (!items.length) return []

  const results: StoryStat[] = []
  for (const s of items) {
    let values = new Map<string, unknown>()
    try {
      const ins = await graph.get<{ data?: InsightRow[] }>(`${s.id}/insights`, {
        access_token: token,
        metric: STORY_METRICS_V22.join(','),
      })
      values = rowsToMap(ins.data ?? [])
    } catch {
      try {
        const ins = await graph.get<{ data?: InsightRow[] }>(`${s.id}/insights`, {
          access_token: token,
          metric: STORY_METRICS_LEGACY.join(','),
        })
        values = rowsToMap(ins.data ?? [])
      } catch {
        // Si la historia acaba de salir o tiene < 5 vistas, Meta puede omitir insights temporalmente; guardamos metadatos igual.
      }
    }
    results.push({
      externalId: s.id,
      mediaType: s.media_type ?? null,
      thumbnailUrl: s.thumbnail_url ?? s.media_url ?? null,
      publishedAt: s.timestamp ?? null,
      views: nonNeg(values.get('views') ?? values.get('impressions')),
      reach: nonNeg(values.get('reach')),
      replies: nonNeg(values.get('replies')),
      tapsForward: nonNeg(values.get('taps_forward')),
      tapsBack: nonNeg(values.get('taps_back')),
      exits: nonNeg(values.get('exits')),
    })
  }
  return results
}
