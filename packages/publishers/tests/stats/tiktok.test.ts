import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { createZernioClient, ZERNIO_API } from '../../src/zernio/client'
import { readTikTokStats } from '../../src/stats/tiktok'
import { server, useMsw } from '../msw'

useMsw()
const zernio = createZernioClient('sk_test')
const post = (id: string, accountId = 'acc', analytics: object = { views: 10 }) => ({
  publishedAt: '2026-10-01T12:00:00Z', content: 'Hola', thumbnailUrl: 'https://cdn/t.jpg', mediaType: 'video',
  platforms: [{ accountId, platformPostId: id, platformPostUrl: `https://tiktok/${id}`, analytics }],
})
const followers = (points: unknown[] = []) => http.get(`${ZERNIO_API}/accounts/follower-stats`, ({ request }) => {
  const q = new URL(request.url).searchParams
  expect(q.get('accountIds')).toBe('acc')
  expect(q.get('fromDate')).toBe('2026-08-01')
  return HttpResponse.json({ stats: { acc: points, otra: [{ date: '2026-10-31', followers: 1 }] } })
})

describe('readTikTokStats', () => {
  it('lee métricas y retención; ceros reales se conservan y la curva se ordena', async () => {
    server.use(
      followers([{ date: '2026-10-30', followers: 90 }, { date: '2026-10-31', followers: 100 }]),
      http.get(`${ZERNIO_API}/analytics`, ({ request }) => {
        const q = new URL(request.url).searchParams
        expect(request.headers.get('authorization')).toBe('Bearer sk_test')
        expect(q.get('platform')).toBe('tiktok')
        expect(q.get('accountId')).toBe('acc')
        expect(q.get('sortBy')).toBe('date')
        expect(q.get('order')).toBe('desc')
        expect(q.get('fromDate')).toBe('2026-08-01')
        return HttpResponse.json({
          posts: [post('t1', 'acc', { views: 10, reach: 8, likes: 0, comments: 1, shares: 2, saves: 3, igReelsAvgWatchTime: 2500, completionRate: 0.25, retentionCurve: { 10: 0.1, 1: 0.59, 0: 1 } })],
          pagination: { pages: 1 },
        })
      }),
    )
    const stats = await readTikTokStats(zernio, 'acc', '2026-08-01', '2026-10-31')
    expect(stats.posts).toEqual([{
      externalId: 't1', publishedAt: '2026-10-01T12:00:00Z', caption: 'Hola', permalink: 'https://tiktok/t1', thumbnailUrl: 'https://cdn/t.jpg', mediaType: 'video',
      views: 10, reach: 8, likes: 0, comments: 1, shares: 2, saves: 3, clicks: null, avgWatchMs: 2500, completionRate: 0.25,
      retention: [{ sec: 0, share: 1 }, { sec: 1, share: 0.59 }, { sec: 10, share: 0.1 }],
    }])
    expect(stats.followers).toBe(100)
    expect(stats.days).toEqual([])
    expect(stats.history).toEqual([{ day: '2026-10-30', followers: 90 }, { day: '2026-10-31', followers: 100 }])
    expect(stats.warnings).toEqual([])
  })

  it('sin datos de video queda null, no 0; una tasa fuera de rango se descarta', async () => {
    server.use(followers(), http.get(`${ZERNIO_API}/analytics`, () => HttpResponse.json({
      posts: [post('t1', 'acc', { views: 0, reach: null, igReelsAvgWatchTime: null, completionRate: 7, retentionCurve: {} })],
    })))
    const stats = await readTikTokStats(zernio, 'acc', '2026-08-01', '2026-10-31')
    expect(stats.posts[0]).toMatchObject({ views: 0, reach: null, likes: null, avgWatchMs: null, completionRate: null, retention: null })
    expect(stats.followers).toBeNull()
    expect(stats.history).toBeUndefined()
  })

  it('si el último punto no es de hoy no hay foto, pero el historial conserva sus fechas', async () => {
    server.use(followers([{ date: '2026-10-30', followers: 90 }]), http.get(`${ZERNIO_API}/analytics`, () => HttpResponse.json({ posts: [] })))
    const stats = await readTikTokStats(zernio, 'acc', '2026-08-01', '2026-10-31')
    expect(stats.followers).toBeNull()
    expect(stats.history).toEqual([{ day: '2026-10-30', followers: 90 }])
  })

  it('filtra publicaciones de otra cuenta', async () => {
    server.use(followers(), http.get(`${ZERNIO_API}/analytics`, () => HttpResponse.json({ posts: [post('t1', 'otra'), post('t2')], pagination: { pages: 1 } })))
    expect((await readTikTokStats(zernio, 'acc', '2026-08-01', '2026-10-31')).posts.map((p) => p.externalId)).toEqual(['t2'])
  })

  it('pagina y corta en 100', async () => {
    const pages: string[] = []
    server.use(followers(), http.get(`${ZERNIO_API}/analytics`, ({ request }) => {
      const page = new URL(request.url).searchParams.get('page')!
      pages.push(page)
      return HttpResponse.json({ posts: Array.from({ length: 60 }, (_, i) => post(`${page}-${i}`)), pagination: { pages: 9 } })
    }))
    const stats = await readTikTokStats(zernio, 'acc', '2026-08-01', '2026-10-31')
    expect(stats.posts).toHaveLength(100)
    expect(pages).toEqual(['1', '2'])
  })

  it('401 en la lectura se propaga; 403 de seguidores queda como aviso', async () => {
    server.use(followers(), http.get(`${ZERNIO_API}/analytics`, () => HttpResponse.json({ error: 'mala llave' }, { status: 401 })))
    await expect(readTikTokStats(zernio, 'acc', '2026-08-01', '2026-10-31')).rejects.toMatchObject({ status: 401 })
    server.use(
      http.get(`${ZERNIO_API}/analytics`, () => HttpResponse.json({ posts: [post('t1')] })),
      http.get(`${ZERNIO_API}/accounts/follower-stats`, () => HttpResponse.json({ error: 'Analytics add-on' }, { status: 403 })),
    )
    const stats = await readTikTokStats(zernio, 'acc', '2026-08-01', '2026-10-31')
    expect(stats.posts).toHaveLength(1)
    expect(stats.warnings).toEqual(['Seguidores: Analytics add-on'])
  })
})
