import { describe, expect, it } from 'vitest'
import { buckets, byFormat, byNetwork, change, dailySeries, formatLabel, heatmap, hourLabel, type BreakdownPost } from './breakdown'

const post = (over: Partial<BreakdownPost>): BreakdownPost => ({
  accountKey: 'instagram:1', externalPostId: Math.random().toString(), publishedAt: '2026-11-04T21:00:00Z', syncedAt: '2026-11-05T00:00:00Z',
  views: 100, reach: 80, likes: 5, comments: 1, shares: 2, saves: 3, completionRate: null,
  network: 'instagram', mediaType: 'REELS', timezone: 'America/Mexico_City', ...over,
})

describe('change', () => {
  it('porcentaje entero contra el periodo anterior', () => {
    expect(change(42124, 21584)).toBe(95)
    expect(change(50, 100)).toBe(-50)
  })
  it('sin con qué comparar: null', () => {
    expect(change(10, 0)).toBeNull()
    expect(change(10, null)).toBeNull()
    expect(change(null, 5)).toBeNull()
  })
})

describe('dailySeries', () => {
  it('una entrada por día, también los vacíos, en el día local de la marca', () => {
    const series = dailySeries([post({}), post({ views: 50 }), post({ publishedAt: '2026-11-06T05:30:00Z', views: 7 })], '2026-11-03', 4)
    expect(series).toEqual([
      { day: '2026-11-03', value: 0, posts: 0 },
      { day: '2026-11-04', value: 150, posts: 2 },
      // 05:30 UTC del 6 todavía es 5 de noviembre en CDMX.
      { day: '2026-11-05', value: 7, posts: 1 },
      { day: '2026-11-06', value: 0, posts: 0 },
    ])
  })
  it('otras métricas', () => {
    expect(dailySeries([post({})], '2026-11-04', 1, 'interactions')[0].value).toBe(11)
  })
})

it('buckets resume la serie en tramos', () => {
  expect(buckets(Array.from({ length: 30 }, (_, i) => ({ value: i < 15 ? 1 : 2 })), 8)).toHaveLength(8)
  expect(buckets([{ value: 1 }, { value: 2 }, { value: 3 }], 8)).toEqual([1, 2, 3])
})

describe('byNetwork y byFormat', () => {
  const posts = [post({}), post({ views: 300 }), post({ network: 'tiktok', mediaType: 'video', views: 50 }), post({ network: 'facebook', mediaType: null, views: 500 })]
  it('por red, de más a menos vistas', () => {
    expect(byNetwork(posts).map((s) => [s.key, s.posts, s.views, s.perPost])).toEqual([['facebook', 1, 500, 500], ['instagram', 2, 400, 200], ['tiktok', 1, 50, 50]])
  })
  it('por formato, ordenado por vistas por pieza', () => {
    expect(byFormat(posts).map((s) => s.key)).toEqual(['Publicaciones de Facebook', 'Reels', 'Videos de TikTok'])
  })
  it('nombres de formato', () => {
    expect(formatLabel('instagram', 'CAROUSEL_ALBUM')).toBe('Carruseles')
    expect(formatLabel('tiktok', 'carousel')).toBe('Carruseles')
    expect(formatLabel('instagram', 'IMAGE')).toBe('Imágenes')
  })
})

describe('heatmap', () => {
  it('agrupa por día y hora local y encuentra el mejor', () => {
    // Miércoles 4 nov, 21:00 UTC = 3 pm en CDMX.
    const { cells, hours, best } = heatmap([post({}), post({ views: 300 }), post({ publishedAt: '2026-11-07T02:00:00Z', views: 50 })])
    expect(hours).toEqual([15, 20])
    expect(cells).toContainEqual({ weekday: 2, hour: 15, posts: 2, perPost: 200 })
    expect(cells).toContainEqual({ weekday: 4, hour: 20, posts: 1, perPost: 50 })
    expect(best).toEqual({ weekday: 2, hour: 15, posts: 2, perPost: 200 })
  })
  it('horas en formato de 12', () => {
    expect([0, 9, 12, 15].map(hourLabel)).toEqual(['12 am', '9 am', '12 pm', '3 pm'])
  })
})
