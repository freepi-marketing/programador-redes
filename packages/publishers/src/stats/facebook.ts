import { isMetaTokenError } from '../meta/errors'
import type { GraphClient } from '../meta/graph'
import { createInsightsReader, listAll, num, unix, yesterdayRange } from './graph-reader'
import type { AccountStats, PostStat } from './types'

interface FbPost {
  id: string
  message?: string
  permalink_url?: string
  full_picture?: string
  created_time: string
  shares?: { count?: unknown }
  comments?: { summary?: { total_count?: unknown } }
}

const POST_METRICS = ['post_media_view', 'post_total_media_view_unique', 'post_clicks', 'post_reactions_by_type_total']

/** Suma de reacciones; un objeto vacío o que no trae números es "sin dato", no cero. */
function totalReactions(value: unknown): number | null {
  if (typeof value !== 'object' || value === null) return null
  const counts = Object.values(value).map(num).filter((n): n is number => n !== null)
  return counts.length ? counts.reduce((a, b) => a + b, 0) : null
}

/**
 * La retención de video de Facebook vive en /{video-id}/video_insights, en 40 intervalos y no por segundo:
 * sin confirmar en una llamada real, queda en null.
 */
export async function readFacebookStats(graph: GraphClient, pageId: string, token: string, since: Date, now = new Date()): Promise<AccountStats> {
  const reader = createInsightsReader(graph, token)
  const list = await listAll<FbPost>(
    graph,
    `${pageId}/published_posts`,
    { fields: 'id,message,permalink_url,full_picture,created_time,shares,comments.summary(true).limit(0)', limit: 50, since: unix(since) },
    token,
    (err) => reader.note(err, 'No se pudieron leer más publicaciones'),
  )

  const rejected = new Set<string>()
  const posts: PostStat[] = []
  for (const p of list) {
    const values = await reader.insights(`${p.id}/insights`, POST_METRICS, `Publicación ${p.id}`, {}, rejected)
    posts.push({
      externalId: p.id,
      publishedAt: p.created_time,
      caption: p.message ?? '',
      permalink: p.permalink_url ?? null,
      thumbnailUrl: p.full_picture ?? null,
      mediaType: null,
      views: num(values.get('post_media_view')),
      reach: num(values.get('post_total_media_view_unique')),
      likes: totalReactions(values.get('post_reactions_by_type_total')),
      comments: num(p.comments?.summary?.total_count),
      shares: num(p.shares?.count),
      saves: null, // Facebook no da guardados
      clicks: num(values.get('post_clicks')),
      avgWatchMs: null,
      completionRate: null,
      retention: null,
    })
  }

  let followers: number | null = null
  try {
    followers = num((await graph.get<{ followers_count?: unknown }>(pageId, { fields: 'followers_count', access_token: token })).followers_count)
  } catch (err) {
    if (isMetaTokenError(err)) throw err
    reader.warn(`Seguidores: ${err instanceof Error ? err.message : String(err)}`)
  }
  const day = await reader.insights(`${pageId}/insights`, ['page_media_view', 'page_post_engagements'], 'Datos de la cuenta', { period: 'day', ...yesterdayRange(now) })

  return {
    posts,
    today: { followers, views: num(day.get('page_media_view')), reach: null, interactions: num(day.get('page_post_engagements')) },
    warnings: [...reader.warnings],
  }
}
