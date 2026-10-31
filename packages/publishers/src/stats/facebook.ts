import type { GraphClient } from '../meta/graph'
import { createInsightsReader, num, rowsToMap, unix, type InsightRow } from './graph-reader'
import type { AccountDay, AccountStats, PostStat } from './types'
import { shiftDay, type StatsWindow } from './window'

interface FbPost {
  id: string
  message?: string
  permalink_url?: string
  full_picture?: string
  created_time: string
  shares?: { count?: unknown }
  comments?: { summary?: { total_count?: unknown } }
  insights?: { data?: InsightRow[] }
}

const FIELDS = 'id,message,permalink_url,full_picture,created_time,shares,comments.summary(true).limit(0)'
const POST_METRICS = ['post_media_view', 'post_total_media_view_unique', 'post_clicks', 'post_reactions_by_type_total']

/** Suma de reacciones: `{}` en una fila que sí llegó es 0; sin fila o con valores raros, sin dato. */
function totalReactions(value: unknown): number | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  let total = 0
  for (const count of Object.values(value)) {
    const n = num(count)
    if (n === null) return null
    total += n
  }
  return total
}

/** Facebook omite `shares` cuando no hay; si viene con otra forma, no se sabe. */
function shareCount(post: FbPost): number | null {
  if (post.shares === undefined) return 0
  return num(post.shares?.count)
}

/** end_time marca el cierre del día de Meta: su fecha menos uno es el día medido. */
const measuredDay = (endTime: string): string | null => {
  const ms = Date.parse(endTime)
  return Number.isNaN(ms) ? null : shiftDay(new Date(ms).toISOString().slice(0, 10), -1)
}

/**
 * La retención de video de Facebook vive en /{video-id}/video_insights, en 40 intervalos y no por segundo:
 * sin confirmar en una llamada real, queda en null.
 */
export async function readFacebookStats(graph: GraphClient, pageId: string, token: string, since: Date, window: StatsWindow): Promise<AccountStats> {
  const reader = createInsightsReader(graph, token, window)
  const list = await reader.listWithInsights<FbPost>(`${pageId}/published_posts`, FIELDS, POST_METRICS, { limit: 50, since: unix(since) })

  const rejected = new Set<string>()
  const posts: PostStat[] = []
  for (const p of list) {
    const values = p.insights ? rowsToMap(p.insights.data ?? []) : await reader.perPost(`${p.id}/insights`, POST_METRICS, `Publicación ${p.id}`, rejected)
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
      shares: shareCount(p),
      saves: null, // Facebook no da guardados
      clicks: num(values.get('post_clicks')),
      avgWatchMs: null,
      completionRate: null,
      retention: null,
    })
  }

  const followers = await reader.followers(pageId)
  const rows = await reader.rows(`${pageId}/insights`, ['page_media_view', 'page_post_engagements'], 'Datos de la cuenta', {
    period: 'day',
    since: Math.min(...window.days.map((d) => d.since)),
    until: Math.max(...window.days.map((d) => d.until)),
  })
  const days: AccountDay[] = window.days.map(({ day }) => {
    const valueOf = (name: string) => {
      const point = rows.find((r) => r.name === name)?.values?.find((v) => v.end_time && measuredDay(v.end_time) === day)
      return num(point?.value)
    }
    return { day, views: valueOf('page_media_view'), reach: null, interactions: valueOf('page_post_engagements') }
  })

  return { posts, followers, days, warnings: [...reader.warnings], ...reader.quota() }
}
