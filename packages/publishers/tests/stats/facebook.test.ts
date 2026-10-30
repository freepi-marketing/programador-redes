import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { createGraphClient, DEFAULT_GRAPH_VERSION } from '../../src/meta/graph'
import { readFacebookStats } from '../../src/stats/facebook'
import type { StatsWindow } from '../../src/stats/window'
import { server, useMsw } from '../msw'

useMsw()
const G = `https://graph.facebook.com/${DEFAULT_GRAPH_VERSION}`
const graph = createGraphClient()
const since = new Date('2026-08-01T00:00:00Z')
const window: StatsWindow = {
  today: '2026-11-01',
  days: [{ day: '2026-10-31', since: 1000, until: 2000 }, { day: '2026-10-30', since: 500, until: 1000 }],
  pauseMs: 0,
}
const read = () => readFacebookStats(graph, 'P', 'T', since, window)
const row = (name: string, value: unknown) => ({ name, values: [{ value }] })
const post = (id: string, extra: object = {}) => ({ id, message: 'Hola', permalink_url: `https://fb/${id}`, full_picture: `https://cdn/${id}.jpg`, created_time: '2026-10-01T12:00:00+0000', ...extra })
const account = [
  http.get(`${G}/P`, () => HttpResponse.json({ followers_count: 300 })),
  http.get(`${G}/P/insights`, () => HttpResponse.json({ data: [] })),
]
const insights = (rows: unknown[]) => ({ insights: { data: rows } })

describe('readFacebookStats', () => {
  it('suma reacciones, usa campos de comentarios y compartidos, sin guardados ni retención', async () => {
    server.use(
      ...account,
      http.get(`${G}/P/published_posts`, ({ request }) => {
        const fields = new URL(request.url).searchParams.get('fields')!
        expect(fields).toContain('comments.summary(true).limit(0)')
        expect(fields).toContain('insights.metric(post_media_view,post_total_media_view_unique,post_clicks,post_reactions_by_type_total)')
        return HttpResponse.json({ data: [post('P_1', { shares: { count: 2 }, comments: { data: [], summary: { total_count: 0 } }, ...insights([row('post_media_view', 10), row('post_total_media_view_unique', 8), row('post_clicks', 0), row('post_reactions_by_type_total', { like: 3, love: 2 })]) })] })
      }),
    )
    const stats = await read()
    expect(stats.warnings).toEqual([])
    expect(stats.followers).toBe(300)
    expect(stats.posts).toEqual([{
      externalId: 'P_1', publishedAt: '2026-10-01T12:00:00+0000', caption: 'Hola', permalink: 'https://fb/P_1', thumbnailUrl: 'https://cdn/P_1.jpg', mediaType: null,
      views: 10, reach: 8, likes: 5, comments: 0, shares: 2, saves: null, clicks: 0, avgWatchMs: null, completionRate: null, retention: null,
    }])
  })

  it('reparte los valores por su fecha real', async () => {
    server.use(
      http.get(`${G}/P`, () => HttpResponse.json({ followers_count: 300 })),
      http.get(`${G}/P/published_posts`, () => HttpResponse.json({ data: [] })),
      http.get(`${G}/P/insights`, ({ request }) => {
        const q = new URL(request.url).searchParams
        expect([q.get('since'), q.get('until'), q.get('period')]).toEqual(['500', '2000', 'day'])
        return HttpResponse.json({ data: [
          { name: 'page_media_view', values: [{ value: 40, end_time: '2026-10-31T07:00:00+0000' }, { value: 0, end_time: '2026-11-01T07:00:00+0000' }] },
          { name: 'page_post_engagements', values: [{ value: 5, end_time: '2026-11-01T07:00:00+0000' }] },
        ] })
      }),
    )
    expect((await read()).days).toEqual([
      { day: '2026-10-31', views: 0, reach: null, interactions: 5 },
      { day: '2026-10-30', views: 40, reach: null, interactions: null },
    ])
  })

  it('ceros reales: reacciones {} en una fila que llegó y shares ausente en una lista correcta', async () => {
    server.use(...account, http.get(`${G}/P/published_posts`, () => HttpResponse.json({ data: [post('P_1', insights([row('post_reactions_by_type_total', {})]))] })))
    expect((await read()).posts[0]).toMatchObject({ likes: 0, shares: 0, views: null, comments: null })
  })

  it('sin fila de reacciones o con valores raros es null; shares con otra forma es null', async () => {
    server.use(...account, http.get(`${G}/P/published_posts`, () => HttpResponse.json({ data: [
      post('P_1', insights([])),
      post('P_2', { shares: { count: 'x' }, ...insights([row('post_reactions_by_type_total', { like: 'x' })]) }),
      post('P_3', { shares: 'x', ...insights([row('post_reactions_by_type_total', 'x')]) }),
    ] })))
    const { posts } = await read()
    expect(posts[0]!.likes).toBeNull()
    expect(posts[1]).toMatchObject({ likes: null, shares: null })
    expect(posts[2]).toMatchObject({ likes: null, shares: null })
  })

  it('post_clicks rechazada no se lleva las otras métricas', async () => {
    server.use(
      ...account,
      http.get(`${G}/P/published_posts`, ({ request }) =>
        new URL(request.url).searchParams.get('fields')!.includes('insights') ? HttpResponse.json({ error: { message: 'invalid metric', code: 100 } }, { status: 400 }) : HttpResponse.json({ data: [post('P_1')] })),
      http.get(`${G}/P_1/insights`, ({ request }) => {
        const metric = new URL(request.url).searchParams.get('metric')!
        if (metric.includes('post_clicks')) return HttpResponse.json({ error: { message: 'invalid metric', code: 100 } }, { status: 400 })
        return HttpResponse.json({ data: metric.split(',').map((m) => row(m, 1)) })
      }),
    )
    const stats = await read()
    expect(stats.posts[0]).toMatchObject({ views: 1, reach: 1, clicks: null })
    expect(stats.warnings).toEqual(['Meta rechazó post_clicks: invalid metric'])
  })

  it('token vencido se propaga; sin la lista la cuenta falla', async () => {
    server.use(http.get(`${G}/P/published_posts`, () => HttpResponse.json({ error: { message: 'expired', code: 190 } }, { status: 400 })))
    await expect(read()).rejects.toMatchObject({ code: 190 })
    server.use(http.get(`${G}/P/published_posts`, () => HttpResponse.json({ error: { message: 'no', code: 200 } }, { status: 403 })))
    await expect(read()).rejects.toMatchObject({ code: 200 })
  })

  it('un fallo en una página posterior conserva lo leído con aviso', async () => {
    server.use(
      ...account,
      http.get(`${G}/P/published_posts`, ({ request }) =>
        new URL(request.url).searchParams.get('after')
          ? HttpResponse.json({ error: { message: 'caído' } }, { status: 500 })
          : HttpResponse.json({ data: [post('P_1', insights([]))], paging: { next: `${G}/P/published_posts?after=x` } })),
    )
    const stats = await read()
    expect(stats.posts).toHaveLength(1)
    expect(stats.warnings[0]).toContain('caído')
  })
})
