import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { createGraphClient, DEFAULT_GRAPH_VERSION } from '../../src/meta/graph'
import { readFacebookStats } from '../../src/stats/facebook'
import { server, useMsw } from '../msw'

useMsw()
const G = `https://graph.facebook.com/${DEFAULT_GRAPH_VERSION}`
const graph = createGraphClient()
const since = new Date('2026-08-01T00:00:00Z')
const now = new Date('2026-11-01T15:00:00Z')
const row = (name: string, value: unknown) => ({ name, values: [{ value }] })
const post = (id: string, extra: object = {}) => ({ id, message: 'Hola', permalink_url: `https://fb/${id}`, full_picture: `https://cdn/${id}.jpg`, created_time: '2026-10-01T12:00:00+0000', ...extra })
const account = [
  http.get(`${G}/P`, () => HttpResponse.json({ followers_count: 300 })),
  http.get(`${G}/P/insights`, () => HttpResponse.json({ data: [row('page_media_view', 50), row('page_post_engagements', 0)] })),
]

describe('readFacebookStats', () => {
  it('suma reacciones, usa campos de comentarios y compartidos, sin guardados ni retención', async () => {
    server.use(
      ...account,
      http.get(`${G}/P/published_posts`, ({ request }) => {
        expect(new URL(request.url).searchParams.get('fields')).toContain('comments.summary(true).limit(0)')
        return HttpResponse.json({ data: [post('P_1', { shares: { count: 2 }, comments: { data: [], summary: { total_count: 0 } } })] })
      }),
      http.get(`${G}/P_1/insights`, ({ request }) => {
        expect(new URL(request.url).searchParams.get('metric')).toBe('post_media_view,post_total_media_view_unique,post_clicks,post_reactions_by_type_total')
        return HttpResponse.json({ data: [row('post_media_view', 10), row('post_total_media_view_unique', 8), row('post_clicks', 0), row('post_reactions_by_type_total', { like: 3, love: 2 })] })
      }),
    )
    const stats = await readFacebookStats(graph, 'P', 'T', since, now)
    expect(stats.warnings).toEqual([])
    expect(stats.today).toEqual({ followers: 300, views: 50, reach: null, interactions: 0 })
    expect(stats.posts).toEqual([{
      externalId: 'P_1', publishedAt: '2026-10-01T12:00:00+0000', caption: 'Hola', permalink: 'https://fb/P_1', thumbnailUrl: 'https://cdn/P_1.jpg', mediaType: null,
      views: 10, reach: 8, likes: 5, comments: 0, shares: 2, saves: null, clicks: 0, avgWatchMs: null, completionRate: null, retention: null,
    }])
  })

  it('reacciones vacías y campos ausentes son null, no 0', async () => {
    server.use(
      ...account,
      http.get(`${G}/P/published_posts`, () => HttpResponse.json({ data: [post('P_1')] })),
      http.get(`${G}/P_1/insights`, () => HttpResponse.json({ data: [row('post_reactions_by_type_total', {})] })),
    )
    const [p] = (await readFacebookStats(graph, 'P', 'T', since, now)).posts
    expect(p).toMatchObject({ likes: null, comments: null, shares: null, views: null })
  })

  it('post_clicks rechazada no se lleva las otras métricas', async () => {
    server.use(
      ...account,
      http.get(`${G}/P/published_posts`, () => HttpResponse.json({ data: [post('P_1')] })),
      http.get(`${G}/P_1/insights`, ({ request }) => {
        const metric = new URL(request.url).searchParams.get('metric')!
        if (metric.includes('post_clicks')) return HttpResponse.json({ error: { message: 'invalid metric', code: 100 } }, { status: 400 })
        return HttpResponse.json({ data: metric.split(',').map((m) => row(m, 1)) })
      }),
    )
    const stats = await readFacebookStats(graph, 'P', 'T', since, now)
    expect(stats.posts[0]).toMatchObject({ views: 1, reach: 1, clicks: null })
    expect(stats.warnings).toEqual(['Meta rechazó post_clicks: invalid metric'])
  })

  it('token vencido se propaga; sin la lista la cuenta falla', async () => {
    server.use(http.get(`${G}/P/published_posts`, () => HttpResponse.json({ error: { message: 'expired', code: 190 } }, { status: 400 })))
    await expect(readFacebookStats(graph, 'P', 'T', since, now)).rejects.toMatchObject({ code: 190 })
    server.use(http.get(`${G}/P/published_posts`, () => HttpResponse.json({ error: { message: 'no', code: 200 } }, { status: 403 })))
    await expect(readFacebookStats(graph, 'P', 'T', since, now)).rejects.toMatchObject({ code: 200 })
  })

  it('un fallo en una página posterior conserva lo leído con aviso', async () => {
    server.use(
      ...account,
      http.get(`${G}/P/published_posts`, ({ request }) =>
        new URL(request.url).searchParams.get('after')
          ? HttpResponse.json({ error: { message: 'caído' } }, { status: 500 })
          : HttpResponse.json({ data: [post('P_1')], paging: { next: `${G}/P/published_posts?after=x` } })),
      http.get(`${G}/P_1/insights`, () => HttpResponse.json({ data: [] })),
    )
    const stats = await readFacebookStats(graph, 'P', 'T', since, now)
    expect(stats.posts).toHaveLength(1)
    expect(stats.warnings[0]).toContain('caído')
  })
})
