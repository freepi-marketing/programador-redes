import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { createGraphClient, DEFAULT_GRAPH_VERSION, GraphError } from '../../src/meta/graph'
import { readInstagramStats } from '../../src/stats/instagram'
import { server, useMsw } from '../msw'

useMsw()
const G = `https://graph.facebook.com/${DEFAULT_GRAPH_VERSION}`
const graph = createGraphClient()
const since = new Date('2026-08-01T00:00:00Z')
const now = new Date('2026-11-01T15:00:00Z')

const media = (id: string, extra: object = {}) => ({ id, caption: 'Hola', media_type: 'IMAGE', media_product_type: 'FEED', permalink: `https://ig/${id}`, media_url: `https://cdn/${id}.jpg`, timestamp: '2026-10-01T12:00:00+0000', ...extra })
const row = (name: string, value: unknown) => ({ name, values: [{ value }] })
const allPost = [row('views', 100), row('reach', 80), row('likes', 0), row('comments', 2), row('shares', 3), row('saved', 4)]

function account(metrics: unknown = []) {
  return [
    http.get(`${G}/IG`, () => HttpResponse.json({ followers_count: 500, id: 'IG' })),
    http.get(`${G}/IG/insights`, ({ request }) => {
      const q = new URL(request.url).searchParams
      expect(q.get('metric')).toBe('views,reach,total_interactions')
      expect(q.get('metric_type')).toBe('total_value')
      expect(q.get('since')).toBe(String(Date.parse('2026-10-31T00:00:00Z') / 1000))
      expect(q.get('until')).toBe(String(Date.parse('2026-11-01T00:00:00Z') / 1000))
      return HttpResponse.json({ data: metrics })
    }),
  ]
}

describe('readInstagramStats', () => {
  it('lee publicaciones y cuenta; 0 real se queda en 0 y lo vacío en null', async () => {
    server.use(
      ...account([{ name: 'views', total_value: { value: 900 } }, { name: 'reach', total_value: { value: 0 } }]),
      http.get(`${G}/IG/media`, ({ request }) => {
        const q = new URL(request.url).searchParams
        expect(q.get('since')).toBe(String(since.getTime() / 1000))
        expect(q.get('access_token')).toBe('T')
        expect(q.get('fields')).toContain('media_product_type')
        return HttpResponse.json({ data: [media('1'), media('2', { media_type: 'VIDEO', media_product_type: 'REELS', thumbnail_url: 'https://cdn/t.jpg' })] })
      }),
      http.get(`${G}/1/insights`, ({ request }) => {
        expect(new URL(request.url).searchParams.get('metric')).toBe('views,reach,likes,comments,shares,saved')
        return HttpResponse.json({ data: allPost })
      }),
      http.get(`${G}/2/insights`, ({ request }) => {
        expect(new URL(request.url).searchParams.get('metric')).toBe('views,reach,likes,comments,shares,saved,ig_reels_avg_watch_time')
        return HttpResponse.json({ data: [...allPost, row('ig_reels_avg_watch_time', 4321.6)] })
      }),
    )
    const stats = await readInstagramStats(graph, 'IG', 'T', since, now)
    expect(stats.warnings).toEqual([])
    expect(stats.today).toEqual({ followers: 500, views: 900, reach: 0, interactions: null })
    expect(stats.posts[0]).toEqual({
      externalId: '1', publishedAt: '2026-10-01T12:00:00+0000', caption: 'Hola', permalink: 'https://ig/1', thumbnailUrl: 'https://cdn/1.jpg', mediaType: 'IMAGE',
      views: 100, reach: 80, likes: 0, comments: 2, shares: 3, saves: 4, clicks: null, avgWatchMs: null, completionRate: null, retention: null,
    })
    expect(stats.posts[1]).toMatchObject({ mediaType: 'REELS', thumbnailUrl: 'https://cdn/t.jpg', avgWatchMs: 4322, completionRate: null, retention: null })
  })

  it('sigue paginación por tiempo sin cursores y sin reenviar el token de la URL', async () => {
    const seen: (string | null)[] = []
    server.use(
      ...account(),
      http.get(`${G}/IG/media`, ({ request }) => {
        const q = new URL(request.url).searchParams
        seen.push(q.get('until'))
        expect(q.get('access_token')).toBe('T')
        return q.get('until')
          ? HttpResponse.json({ data: [media('2')] })
          : HttpResponse.json({ data: [media('1')], paging: { next: `https://evil.example/IG/media?access_token=OTRO&limit=50&until=123` } })
      }),
      http.get(`${G}/:id/insights`, () => HttpResponse.json({ data: allPost })),
    )
    const stats = await readInstagramStats(graph, 'IG', 'T', since, now)
    expect(seen).toEqual([null, '123'])
    expect(stats.posts.map((p) => p.externalId)).toEqual(['1', '2'])
  })

  it('corta en 100 publicaciones y no pide insights de más', async () => {
    let pages = 0
    let insights = 0
    server.use(
      ...account(),
      http.get(`${G}/IG/media`, () => {
        pages++
        return HttpResponse.json({ data: Array.from({ length: 50 }, (_, i) => media(`${pages}-${i}`)), paging: { next: `${G}/IG/media?after=${pages}` } })
      }),
      http.get(`${G}/:id/insights`, () => { insights++; return HttpResponse.json({ data: allPost }) }),
    )
    const stats = await readInstagramStats(graph, 'IG', 'T', since, now)
    expect(stats.posts).toHaveLength(100)
    expect(pages).toBe(2)
    expect(insights).toBe(100)
  })

  it('métrica rechazada: pide una por una, guarda las demás y no la repite en otra publicación igual', async () => {
    const calls: Record<string, string[]> = { 1: [], 2: [] }
    server.use(
      ...account(),
      http.get(`${G}/IG/media`, () => HttpResponse.json({ data: [media('1'), media('2')] })),
      http.get(`${G}/:id/insights`, ({ request, params }) => {
        const metric = new URL(request.url).searchParams.get('metric')!
        calls[params.id as string]!.push(metric)
        if (metric.includes('shares')) return HttpResponse.json({ error: { message: 'metric invalid', code: 100 } }, { status: 400 })
        return HttpResponse.json({ data: metric.split(',').map((m) => row(m, 7)) })
      }),
    )
    const stats = await readInstagramStats(graph, 'IG', 'T', since, now)
    expect(stats.posts[0]).toMatchObject({ views: 7, saves: 7, shares: null })
    expect(stats.posts[1]).toMatchObject({ views: 7, saves: 7, shares: null })
    expect(calls[1]).toHaveLength(7)
    expect(calls[2]).toEqual(['views,reach,likes,comments,saved'])
    expect(stats.warnings).toEqual(['Meta rechazó shares: metric invalid'])
  })

  it('una publicación que falla no quita las métricas de las otras', async () => {
    server.use(
      ...account(),
      http.get(`${G}/IG/media`, () => HttpResponse.json({ data: [media('1'), media('2')] })),
      http.get(`${G}/1/insights`, () => HttpResponse.json({ error: { message: 'antes de ser profesional', code: 100 } }, { status: 400 })),
      http.get(`${G}/2/insights`, () => HttpResponse.json({ data: allPost })),
    )
    const stats = await readInstagramStats(graph, 'IG', 'T', since, now)
    expect(stats.posts[0]).toMatchObject({ views: null, saves: null })
    expect(stats.posts[1]).toMatchObject({ views: 100, saves: 4 })
    expect(stats.warnings).toEqual(['Publicación 1: antes de ser profesional'])
  })

  it('sin permiso de insights: un aviso, una llamada, y las publicaciones se guardan', async () => {
    let calls = 0
    server.use(
      http.get(`${G}/IG`, () => HttpResponse.json({ followers_count: 500 })),
      http.get(`${G}/IG/media`, () => HttpResponse.json({ data: [media('1'), media('2')] })),
      http.get(`${G}/:id/insights`, () => { calls++; return HttpResponse.json({ error: { message: 'Falta permiso', code: 10 } }, { status: 403 }) }),
    )
    const stats = await readInstagramStats(graph, 'IG', 'T', since, now)
    expect(calls).toBe(1)
    expect(stats.posts).toHaveLength(2)
    expect(stats.posts[1]!.views).toBeNull()
    expect(stats.today.followers).toBe(500)
    expect(stats.warnings).toHaveLength(1)
  })

  it.each(['media', 'insights', 'account'])('token vencido se propaga (%s)', async (where) => {
    const expired = () => HttpResponse.json({ error: { message: 'Session expired', code: 190 } }, { status: 400 })
    server.use(
      http.get(`${G}/IG`, () => (where === 'account' ? expired() : HttpResponse.json({ followers_count: 1 }))),
      http.get(`${G}/IG/insights`, () => HttpResponse.json({ data: [] })),
      http.get(`${G}/IG/media`, () => (where === 'media' ? expired() : HttpResponse.json({ data: [media('1')] }))),
      http.get(`${G}/1/insights`, () => (where === 'insights' ? expired() : HttpResponse.json({ data: allPost }))),
    )
    await expect(readInstagramStats(graph, 'IG', 'T', since, now)).rejects.toMatchObject({ code: 190 })
  })

  it('token vencido durante el una por una también se propaga', async () => {
    server.use(
      http.get(`${G}/IG/media`, () => HttpResponse.json({ data: [media('1')] })),
      http.get(`${G}/1/insights`, ({ request }) => {
        const metric = new URL(request.url).searchParams.get('metric')!
        return metric.includes(',')
          ? HttpResponse.json({ error: { message: 'x', code: 100 } }, { status: 400 })
          : HttpResponse.json({ error: { message: 'expired', code: 190 } }, { status: 400 })
      }),
    )
    await expect(readInstagramStats(graph, 'IG', 'T', since, now)).rejects.toBeInstanceOf(GraphError)
  })

  it('funciona contra graph.instagram.com', async () => {
    const I = `https://graph.instagram.com/${DEFAULT_GRAPH_VERSION}`
    server.use(
      http.get(`${I}/IG`, () => HttpResponse.json({ followers_count: 9 })),
      http.get(`${I}/IG/insights`, () => HttpResponse.json({ data: [] })),
      http.get(`${I}/IG/media`, () => HttpResponse.json({ data: [] })),
    )
    const stats = await readInstagramStats(createGraphClient({ host: 'graph.instagram.com' }), 'IG', 'T', since, now)
    expect(stats.today.followers).toBe(9)
  })
})
