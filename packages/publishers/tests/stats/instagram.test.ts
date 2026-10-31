import { describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { createGraphClient, DEFAULT_GRAPH_VERSION } from '../../src/meta/graph'
import { readInstagramStats } from '../../src/stats/instagram'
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
const read = (w = window) => readInstagramStats(graph, 'IG', 'T', since, w)

const media = (id: string, extra: object = {}) => ({ id, caption: 'Hola', media_type: 'IMAGE', media_product_type: 'FEED', permalink: `https://ig/${id}`, media_url: `https://cdn/${id}.jpg`, timestamp: '2026-10-01T12:00:00+0000', ...extra })
const row = (name: string, value: unknown) => ({ name, values: [{ value }] })
const allPost = [row('views', 100), row('reach', 80), row('likes', 0), row('comments', 2), row('shares', 3), row('saved', 4)]
const nested = (id: string, extra: object = {}) => media(id, { insights: { data: allPost }, ...extra })
const metaError = (code: number, message = 'error', status = 400) => HttpResponse.json({ error: { message, code } }, { status })

const account = [
  http.get(`${G}/IG`, () => HttpResponse.json({ followers_count: 500, id: 'IG' })),
  http.get(`${G}/IG/insights`, () => HttpResponse.json({ data: [] })),
]
/** La lista rechaza el anidado, como si Meta no lo aceptara. */
const plainList = (items: object[]) => http.get(`${G}/IG/media`, ({ request }) =>
  new URL(request.url).searchParams.get('fields')!.includes('insights.metric') ? metaError(100, 'no anidado') : HttpResponse.json({ data: items }))

describe('readInstagramStats', () => {
  it('con el anidado solo gasta llamadas en los reels; 0 real se queda en 0', async () => {
    const perPost: string[] = []
    server.use(
      ...account,
      http.get(`${G}/IG/media`, ({ request }) => {
        const q = new URL(request.url).searchParams
        expect(q.get('since')).toBe(String(since.getTime() / 1000))
        expect(q.get('access_token')).toBe('T')
        expect(q.get('fields')).toContain('media_product_type')
        expect(q.get('fields')).toContain('insights.metric(views,reach,likes,comments,shares,saved)')
        return HttpResponse.json({ data: [nested('1'), nested('2', { media_type: 'VIDEO', media_product_type: 'REELS', thumbnail_url: 'https://cdn/t.jpg' })] })
      }),
      http.get(`${G}/:id/insights`, ({ request, params }) => {
        perPost.push(`${params.id}:${new URL(request.url).searchParams.get('metric')}`)
        return HttpResponse.json({ data: [row('ig_reels_avg_watch_time', 4321.6)] })
      }),
    )
    const stats = await read()
    expect(perPost).toEqual(['2:ig_reels_avg_watch_time'])
    expect(stats.warnings).toEqual([])
    expect(stats.followers).toBe(500)
    expect(stats.posts[0]).toEqual({
      externalId: '1', publishedAt: '2026-10-01T12:00:00+0000', caption: 'Hola', permalink: 'https://ig/1', thumbnailUrl: 'https://cdn/1.jpg', mediaType: 'IMAGE',
      views: 100, reach: 80, likes: 0, comments: 2, shares: 3, saves: 4, clicks: null, avgWatchMs: null, completionRate: null, retention: null,
    })
    expect(stats.posts[1]).toMatchObject({ mediaType: 'REELS', thumbnailUrl: 'https://cdn/t.jpg', views: 100, avgWatchMs: 4322 })
  })

  it('devuelve cada día con su fecha real y su propio rango', async () => {
    const ranges: (string | null)[][] = []
    server.use(
      http.get(`${G}/IG`, () => HttpResponse.json({ followers_count: 500 })),
      http.get(`${G}/IG/media`, () => HttpResponse.json({ data: [] })),
      http.get(`${G}/IG/insights`, ({ request }) => {
        const q = new URL(request.url).searchParams
        expect(q.get('metric')).toBe('views,reach,total_interactions')
        expect(q.get('metric_type')).toBe('total_value')
        ranges.push([q.get('since'), q.get('until')])
        const views = q.get('since') === '1000' ? 900 : 0
        return HttpResponse.json({ data: [{ name: 'views', total_value: { value: views } }] })
      }),
    )
    const stats = await read()
    expect(ranges).toEqual([['1000', '2000'], ['500', '1000']])
    expect(stats.days).toEqual([
      { day: '2026-10-31', views: 900, reach: null, interactions: null },
      { day: '2026-10-30', views: 0, reach: null, interactions: null },
    ])
  })

  it('si Meta rechaza el anidado, lista sin él, pide por publicación y hace pausa entre llamadas', async () => {
    const sleep = vi.fn(async () => {})
    server.use(
      ...account,
      plainList([media('1'), media('2')]),
      http.get(`${G}/:id/insights`, ({ request }) => {
        expect(new URL(request.url).searchParams.get('metric')).toBe('views,reach,likes,comments,shares,saved')
        return HttpResponse.json({ data: allPost })
      }),
    )
    const stats = await read({ ...window, pauseMs: 150, sleep })
    expect(stats.posts[1]).toMatchObject({ views: 100, saves: 4 })
    expect(stats.warnings).toEqual([])
    expect(sleep).toHaveBeenCalledTimes(1)
    expect(sleep).toHaveBeenCalledWith(150)
  })

  it('sin permiso de insights el anidado no impide guardar las publicaciones', async () => {
    let calls = 0
    server.use(
      http.get(`${G}/IG`, () => HttpResponse.json({ followers_count: 500 })),
      http.get(`${G}/IG/media`, ({ request }) =>
        new URL(request.url).searchParams.get('fields')!.includes('insights') ? metaError(10, 'Falta permiso', 403) : HttpResponse.json({ data: [media('1'), media('2')] })),
      http.get(`${G}/:id/insights`, () => { calls++; return metaError(10, 'Falta permiso', 403) }),
    )
    const stats = await read()
    expect(calls).toBe(1)
    expect(stats.posts).toHaveLength(2)
    expect(stats.posts[1]!.views).toBeNull()
    expect(stats.warnings).toHaveLength(1)
  })

  it('una publicación sin bloque de insights se pide aparte', async () => {
    const asked: unknown[] = []
    server.use(
      ...account,
      http.get(`${G}/IG/media`, () => HttpResponse.json({ data: [nested('1'), media('2')] })),
      http.get(`${G}/:id/insights`, ({ params }) => { asked.push(params.id); return HttpResponse.json({ data: allPost }) }),
    )
    const stats = await read()
    expect(asked).toEqual(['2'])
    expect(stats.posts[1]!.views).toBe(100)
  })

  it('sigue paginación por tiempo sin cursores y sin reenviar el token de la URL', async () => {
    const seen: (string | null)[] = []
    server.use(
      ...account,
      http.get(`${G}/IG/media`, ({ request }) => {
        const q = new URL(request.url).searchParams
        seen.push(q.get('until'))
        expect(q.get('access_token')).toBe('T')
        return q.get('until')
          ? HttpResponse.json({ data: [nested('2')] })
          : HttpResponse.json({ data: [nested('1')], paging: { next: 'https://evil.example/IG/media?access_token=OTRO&limit=50&until=123' } })
      }),
    )
    const stats = await read()
    expect(seen).toEqual([null, '123'])
    expect(stats.posts.map((p) => p.externalId)).toEqual(['1', '2'])
  })

  it('corta en 100 publicaciones', async () => {
    let pages = 0
    server.use(
      ...account,
      http.get(`${G}/IG/media`, () => {
        pages++
        return HttpResponse.json({ data: Array.from({ length: 50 }, (_, i) => nested(`${pages}-${i}`)), paging: { next: `${G}/IG/media?after=${pages}` } })
      }),
    )
    expect((await read()).posts).toHaveLength(100)
    expect(pages).toBe(2)
  })

  it('métrica rechazada: una por una, guarda las demás y no la repite en otra publicación igual', async () => {
    const calls: Record<string, string[]> = { 1: [], 2: [] }
    server.use(
      ...account,
      plainList([media('1'), media('2')]),
      http.get(`${G}/:id/insights`, ({ request, params }) => {
        const metric = new URL(request.url).searchParams.get('metric')!
        calls[params.id as string]!.push(metric)
        if (metric.includes('shares')) return metaError(100, 'metric invalid')
        return HttpResponse.json({ data: metric.split(',').map((m) => row(m, 7)) })
      }),
    )
    const stats = await read()
    expect(stats.posts[0]).toMatchObject({ views: 7, saves: 7, shares: null })
    expect(stats.posts[1]).toMatchObject({ views: 7, saves: 7, shares: null })
    expect(calls[1]).toHaveLength(7)
    expect(calls[2]).toEqual(['views,reach,likes,comments,saved'])
    expect(stats.warnings).toEqual(['Meta rechazó shares: metric invalid'])
  })

  it('una publicación rechazada en todo no se vuelve a pedir en la corrida, y no afecta a las otras', async () => {
    const calls: string[] = []
    server.use(
      ...account,
      plainList([media('1', { media_type: 'VIDEO', media_product_type: 'REELS' }), media('2')]),
      http.get(`${G}/1/insights`, ({ request }) => {
        calls.push(new URL(request.url).searchParams.get('metric')!)
        return metaError(100, 'antes de ser profesional')
      }),
      http.get(`${G}/2/insights`, () => HttpResponse.json({ data: allPost })),
    )
    const stats = await read()
    expect(calls).toHaveLength(7)
    expect(calls).not.toContain('ig_reels_avg_watch_time')
    expect(stats.posts[0]).toMatchObject({ views: null, avgWatchMs: null })
    expect(stats.posts[1]).toMatchObject({ views: 100, saves: 4 })
    expect(stats.warnings).toEqual(['Publicación 1: antes de ser profesional'])
  })

  it('el tiempo de reel rechazado no se repite en cada reel', async () => {
    const reel = { media_type: 'VIDEO', media_product_type: 'REELS' }
    let asked = 0
    server.use(
      ...account,
      http.get(`${G}/IG/media`, () => HttpResponse.json({ data: [nested('1', reel), nested('2', reel)] })),
      http.get(`${G}/:id/insights`, () => { asked++; return metaError(100, 'invalid') }),
    )
    const stats = await read()
    expect(asked).toBe(1)
    expect(stats.posts[1]!.views).toBe(100)
    expect(stats.warnings).toEqual(['Meta rechazó ig_reels_avg_watch_time: invalid'])
  })

  it.each([80002, 4])('el límite %i en insights corta el resto de la cuenta', async (code) => {
    let calls = 0
    server.use(
      http.get(`${G}/IG/media`, ({ request }) =>
        new URL(request.url).searchParams.get('fields')!.includes('insights') ? metaError(100, 'no') : HttpResponse.json({ data: [media('1'), media('2')] })),
      http.get(`${G}/:id/insights`, () => { calls++; return metaError(code, 'límite') }),
    )
    const stats = await read()
    expect(calls).toBe(1)
    expect(stats.followers).toBeNull()
    expect(stats.posts).toHaveLength(2)
  })

  it('el límite en la lista anidada no reintenta: la cuenta falla', async () => {
    let calls = 0
    server.use(http.get(`${G}/IG/media`, () => { calls++; return metaError(80002, 'límite') }))
    await expect(read()).rejects.toMatchObject({ code: 80002 })
    expect(calls).toBe(1)
  })

  it('arriba de 75% de cuota se omite el resto', async () => {
    const usage = JSON.stringify({ IG: [{ type: 'instagram', call_count: 80, total_cputime: 1, total_time: 1 }] })
    let other = 0
    server.use(
      http.get(`${G}/IG/media`, () => HttpResponse.json({ data: [nested('1'), media('2')], paging: { next: `${G}/IG/media?after=x` } }, { headers: { 'x-business-use-case-usage': usage } })),
      http.get(`${G}/IG`, () => { other++; return HttpResponse.json({}) }),
      http.get(`${G}/:id/insights`, () => { other++; return HttpResponse.json({ data: [] }) }),
    )
    const stats = await read()
    expect(other).toBe(0)
    expect(stats.posts).toHaveLength(2)
    expect(stats.posts[0]!.views).toBe(100)
    expect(stats.warnings[0]).toContain('80%')
  })

  it('tres fallas de red seguidas cortan la cuenta', async () => {
    let calls = 0
    server.use(
      plainList([media('1'), media('2'), media('3'), media('4'), media('5')]),
      http.get(`${G}/:id/insights`, () => { calls++; return HttpResponse.json({ error: { message: 'caído' } }, { status: 500 }) }),
    )
    const stats = await read()
    expect(calls).toBe(3)
    expect(stats.posts).toHaveLength(5)
    expect(stats.warnings.join()).toContain('varias veces')
  })

  it('los avisos no llevan el token', async () => {
    server.use(
      ...account,
      plainList([media('1')]),
      http.get(`${G}/1/insights`, () => metaError(1, 'falló con T-SECRETO y access_token=T-SECRETO')),
    )
    const stats = await readInstagramStats(graph, 'IG', 'T-SECRETO', since, window)
    expect(stats.warnings.join()).not.toContain('T-SECRETO')
  })

  it.each(['media', 'insights', 'account'])('token vencido se propaga (%s)', async (where) => {
    const expired = () => metaError(190, 'Session expired')
    server.use(
      http.get(`${G}/IG`, () => (where === 'account' ? expired() : HttpResponse.json({ followers_count: 1 }))),
      http.get(`${G}/IG/insights`, () => HttpResponse.json({ data: [] })),
      http.get(`${G}/IG/media`, () => (where === 'media' ? expired() : HttpResponse.json({ data: [media('1')] }))),
      http.get(`${G}/1/insights`, () => (where === 'insights' ? expired() : HttpResponse.json({ data: allPost }))),
    )
    await expect(read()).rejects.toMatchObject({ code: 190 })
  })

  it('token vencido durante el una por una también se propaga', async () => {
    server.use(
      plainList([media('1')]),
      http.get(`${G}/1/insights`, ({ request }) =>
        new URL(request.url).searchParams.get('metric')!.includes(',') ? metaError(100) : metaError(190, 'expired')),
    )
    await expect(read()).rejects.toMatchObject({ code: 190 })
  })

  it('funciona contra graph.instagram.com', async () => {
    const I = `https://graph.instagram.com/${DEFAULT_GRAPH_VERSION}`
    server.use(
      http.get(`${I}/IG`, () => HttpResponse.json({ followers_count: 9 })),
      http.get(`${I}/IG/insights`, () => HttpResponse.json({ data: [] })),
      http.get(`${I}/IG/media`, () => HttpResponse.json({ data: [] })),
    )
    const stats = await readInstagramStats(createGraphClient({ host: 'graph.instagram.com' }), 'IG', 'T', since, window)
    expect(stats.followers).toBe(9)
  })
})

describe('cuota alta', () => {
  it('avisa con uso sobre 75 % y con un límite de Meta; sin eso, nada', async () => {
    server.use(...account, http.get(`${G}/IG/media`, () => HttpResponse.json({ data: [] }, { headers: { 'x-business-use-case-usage': JSON.stringify({ a: [{ call_count: 90 }] }) } })))
    expect((await read()).quotaHigh).toBe(true)
    server.resetHandlers()
    server.use(...account, http.get(`${G}/IG/media`, () => HttpResponse.json({ data: [] })))
    expect(await read()).not.toHaveProperty('quotaHigh')
    server.resetHandlers()
    server.use(http.get(`${G}/IG/media`, () => HttpResponse.json({ data: [] })), http.get(`${G}/IG`, () => metaError(4)), http.get(`${G}/IG/insights`, () => HttpResponse.json({ data: [] })))
    expect((await read()).quotaHigh).toBe(true)
  })
})
