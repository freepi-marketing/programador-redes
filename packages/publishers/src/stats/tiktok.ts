import type { ZernioAnalyticsPost, ZernioClient } from '../zernio/client'
import { num } from './graph-reader'
import { MAX_POSTS_PER_ACCOUNT, type AccountStats, type PostStat, type RetentionPoint } from './types'

const PAGE_SIZE = 50

/** { "0": 1, "1": 0.59 } → arreglo ordenado por segundo; sin puntos válidos no hay curva. */
function toRetention(curve: unknown): RetentionPoint[] | null {
  if (typeof curve !== 'object' || curve === null) return null
  const points = Object.entries(curve).flatMap(([sec, share]) => {
    const s = Number(sec)
    const v = num(share)
    return sec.trim() !== '' && Number.isFinite(s) && v !== null ? [{ sec: s, share: v }] : []
  })
  return points.length ? points.sort((a, b) => a.sec - b.sec) : null
}

function toStat(post: ZernioAnalyticsPost, accountId: string): PostStat | null {
  const entry = post.platforms?.find((p) => p.accountId === accountId)
  if (!entry?.platformPostId || !post.publishedAt) return null
  const a = entry.analytics ?? {}
  const avgWatch = num(a.igReelsAvgWatchTime)
  const completion = num(a.completionRate)
  return {
    externalId: entry.platformPostId,
    publishedAt: post.publishedAt,
    caption: post.content ?? '',
    permalink: entry.platformPostUrl ?? null,
    thumbnailUrl: post.thumbnailUrl ?? null,
    mediaType: post.mediaType ?? null,
    views: num(a.views),
    reach: num(a.reach),
    likes: num(a.likes),
    comments: num(a.comments),
    shares: num(a.shares),
    saves: num(a.saves),
    clicks: null,
    avgWatchMs: avgWatch === null ? null : Math.round(avgWatch),
    completionRate: completion !== null && completion >= 0 && completion <= 1 ? completion : null,
    retention: toRetention(a.retentionCurve),
  }
}

/** La llave de Zernio puede ver varias cuentas: solo cuentan las filas de `accountId`. */
export async function readTikTokStats(zernio: ZernioClient, accountId: string, fromDate: string, today: string): Promise<AccountStats> {
  const warnings: string[] = []
  const posts: PostStat[] = []
  for (let page = 1; posts.length < MAX_POSTS_PER_ACCOUNT; page++) {
    let result: Awaited<ReturnType<ZernioClient['getAnalytics']>>
    try {
      result = await zernio.getAnalytics({ platform: 'tiktok', accountId, fromDate, page, limit: PAGE_SIZE })
    } catch (err) {
      if (page === 1) throw err
      warnings.push(`No se pudieron leer más publicaciones: ${(err as Error).message}`)
      break
    }
    for (const post of result.posts) {
      const stat = toStat(post, accountId)
      if (stat) posts.push(stat)
    }
    if (result.posts.length === 0 || page >= (result.pagination?.pages ?? 1)) break
  }

  let history: { day: string; followers: number }[] = []
  try {
    const points = await zernio.getFollowerStats(accountId, fromDate)
    history = points.flatMap((p) => {
      const followers = num(p.followers)
      return followers !== null && p.date ? [{ day: p.date.slice(0, 10), followers }] : []
    }).sort((a, b) => a.day.localeCompare(b.day))
  } catch (err) {
    warnings.push(`Seguidores: ${(err as Error).message}`)
  }

  return {
    posts: posts.slice(0, MAX_POSTS_PER_ACCOUNT),
    // El último punto puede ser de ayer: cada punto se queda con su fecha y la foto de hoy solo si es de hoy.
    followers: history.at(-1)?.day === today ? history.at(-1)!.followers : null,
    days: [],
    ...(history.length ? { history } : {}),
    warnings,
  }
}
