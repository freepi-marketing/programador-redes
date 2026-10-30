import { isMetaTokenError } from '../meta/errors'
import type { GraphClient } from '../meta/graph'
import { createInsightsReader, listAll, num, unix, yesterdayRange } from './graph-reader'
import type { AccountStats, PostStat } from './types'

interface IgMedia {
  id: string
  caption?: string
  media_type?: string
  media_product_type?: string
  permalink?: string
  thumbnail_url?: string
  media_url?: string
  timestamp: string
}

const POST_METRICS = ['views', 'reach', 'likes', 'comments', 'shares', 'saved']
const REEL_METRIC = 'ig_reels_avg_watch_time'

/** Sirve con los dos hosts de Graph: quien llama pasa el cliente según cómo se conectó la cuenta. */
export async function readInstagramStats(graph: GraphClient, igId: string, token: string, since: Date, now = new Date()): Promise<AccountStats> {
  const reader = createInsightsReader(graph, token)
  const media = await listAll<IgMedia>(
    graph,
    `${igId}/media`,
    { fields: 'id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp', limit: 50, since: unix(since) },
    token,
    (err) => reader.note(err, 'No se pudieron leer más publicaciones'),
  )

  // Lo que Meta rechaza depende del tipo de publicación: reel, video, imagen o carrusel.
  const rejectedByKind = new Map<string, Set<string>>()
  const posts: PostStat[] = []
  for (const m of media) {
    const isReel = m.media_product_type === 'REELS'
    const kind = `${m.media_product_type}/${m.media_type}`
    const rejected = rejectedByKind.get(kind) ?? new Set<string>()
    rejectedByKind.set(kind, rejected)
    const values = await reader.insights(`${m.id}/insights`, isReel ? [...POST_METRICS, REEL_METRIC] : POST_METRICS, `Publicación ${m.id}`, {}, rejected)
    const avgWatch = num(values.get(REEL_METRIC))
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

  let followers: number | null = null
  try {
    followers = num((await graph.get<{ followers_count?: unknown }>(igId, { fields: 'followers_count', access_token: token })).followers_count)
  } catch (err) {
    if (isMetaTokenError(err)) throw err
    reader.warn(`Seguidores: ${err instanceof Error ? err.message : String(err)}`)
  }
  const day = await reader.insights(`${igId}/insights`, ['views', 'reach', 'total_interactions'], 'Datos de la cuenta', {
    metric_type: 'total_value',
    period: 'day',
    ...yesterdayRange(now),
  })

  return {
    posts,
    today: { followers, views: num(day.get('views')), reach: num(day.get('reach')), interactions: num(day.get('total_interactions')) },
    warnings: [...reader.warnings],
  }
}
