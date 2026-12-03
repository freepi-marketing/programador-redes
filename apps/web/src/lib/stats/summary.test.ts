import { describe, expect, it } from 'vitest'
import {
  dedupeAccounts, periodStart, safeHttpUrl, dedupeFollowerRows, dedupePosts, followerSeries, followersDelta, followersSummary, formatCount, formatPercent, formatWatchTime,
  interactionsOf, monthWindow, parseMonth, parseNetwork, parsePeriod, parseRetention, parseSort, recentMonths, retentionSummary, sumPosts, timeAgo, topPosts, type StatsPost,
} from './summary'

const post = (over: Partial<StatsPost> = {}): StatsPost => ({
  accountKey: 'instagram:1', externalPostId: 'p', publishedAt: '2026-10-01T00:00:00Z', syncedAt: '2026-10-02T00:00:00Z',
  views: null, reach: null, likes: null, comments: null, shares: null, saves: null, completionRate: null,
  ...over,
})

describe('sumPosts', () => {
  it('ignora null y devuelve null si todo es null', () => {
    const totals = sumPosts([post({ views: 10, saves: null }), post({ views: null, saves: null }), post({ views: 5 })])
    expect(totals.views).toBe(15)
    expect(totals.saves).toBeNull()
  })
  it('conserva el 0 real', () => {
    expect(sumPosts([post({ shares: 0 })]).shares).toBe(0)
  })
  it('sin publicaciones todo es null', () => {
    expect(sumPosts([])).toEqual({ views: null, reach: null, likes: null, comments: null, shares: null, saves: null, interactions: null })
  })
  it('interacciones = me gusta + comentarios + compartidos + guardados', () => {
    expect(sumPosts([post({ likes: 1, comments: 2, shares: 3, saves: 4 }), post({ likes: 10 })]).interactions).toBe(20)
    expect(interactionsOf(post())).toBeNull()
    expect(interactionsOf(post({ likes: 0 }))).toBe(0)
  })
})

describe('dedupeAccounts', () => {
  const account = (id: string, external: string, stats_synced_at: string | null, network = 'tiktok') => ({ id, network, external_id: external, stats_synced_at })
  it('deja una sola vez la misma cuenta ligada a dos marcas, la sincronizada más reciente', () => {
    const result = dedupeAccounts([account('a', 'x', '2026-10-01T00:00:00Z'), account('b', 'x', '2026-10-02T00:00:00Z'), account('c', 'y', null)])
    expect(result.map((r) => r.id)).toEqual(['b', 'c'])
  })
  it('red distinta con el mismo id son cuentas distintas', () => {
    expect(dedupeAccounts([account('a', 'x', null), account('b', 'x', null, 'facebook')])).toHaveLength(2)
  })
  it('una cuenta sin sincronizar no gana a una sincronizada', () => {
    const result = dedupeAccounts([account('a', 'x', null), account('b', 'x', '2026-10-02T00:00:00Z')])
    expect(result.map((r) => r.id)).toEqual(['b'])
  })
})

describe('dedupePosts', () => {
  it('quita la misma publicación de la cuenta repetida y deja la más reciente', () => {
    const result = dedupePosts([
      post({ accountKey: 'tiktok:x', externalPostId: '1', views: 1, syncedAt: '2026-10-01T00:00:00Z' }),
      post({ accountKey: 'tiktok:x', externalPostId: '1', views: 2, syncedAt: '2026-10-02T00:00:00Z' }),
      post({ accountKey: 'tiktok:x', externalPostId: '2' }),
      post({ accountKey: 'tiktok:y', externalPostId: '1' }),
    ])
    expect(result).toHaveLength(3)
    expect(result[0].views).toBe(2)
  })
})

describe('seguidores', () => {
  it('dedupeFollowerRows deja un valor por cuenta real y día, sin perder el dato no nulo', () => {
    const result = dedupeFollowerRows([
      { accountKey: 'tiktok:x', day: '2026-10-01', followers: null },
      { accountKey: 'tiktok:x', day: '2026-10-01', followers: 7 },
      { accountKey: 'tiktok:x', day: '2026-10-02', followers: 8 },
      { accountKey: 'tiktok:x', day: '2026-10-02', followers: null },
    ])
    expect(result).toEqual([
      { accountKey: 'tiktok:x', day: '2026-10-01', followers: 7 },
      { accountKey: 'tiktok:x', day: '2026-10-02', followers: 8 },
    ])
  })
  it('followerSeries ordena por día y omite días sin dato', () => {
    const series = followerSeries([
      { accountKey: 'a', day: '2026-10-03', followers: 12 },
      { accountKey: 'a', day: '2026-10-01', followers: 10 },
      { accountKey: 'a', day: '2026-10-02', followers: null },
      { accountKey: 'b', day: '2026-10-01', followers: 0 },
    ])
    expect(series.get('a')).toEqual([{ day: '2026-10-01', followers: 10 }, { day: '2026-10-03', followers: 12 }])
    expect(series.get('b')).toEqual([{ day: '2026-10-01', followers: 0 }])
  })
  it('una foto sin seguidores en D-1 y D-2 no rompe la curva ni el cambio', () => {
    const rows = [
      { accountKey: 'a', day: '2026-10-28', followers: 100 },
      { accountKey: 'a', day: '2026-10-29', followers: null },
      { accountKey: 'a', day: '2026-10-30', followers: null },
      { accountKey: 'a', day: '2026-10-31', followers: 104 },
      { accountKey: 'b', day: '2026-10-30', followers: null },
    ]
    const series = followerSeries(dedupeFollowerRows(rows))
    expect(series.get('a')).toEqual([{ day: '2026-10-28', followers: 100 }, { day: '2026-10-31', followers: 104 }])
    expect(followersDelta(series.get('a')!)).toBe(4)
    expect(series.has('b')).toBe(false)
  })
  it('el periodo son días completos: 7 días son 7 fechas', () => {
    const { day, iso } = periodStart(Date.parse('2026-10-30T18:00:00Z'), 7, 'America/Mexico_City')
    expect(day).toBe('2026-10-24')
    expect(iso).toBe('2026-10-24T06:00:00.000Z')
  })
  it('safeHttpUrl deja pasar solo http y https', () => {
    expect(safeHttpUrl('https://x.com/p')).toBe('https://x.com/p')
    expect(safeHttpUrl('http://x.com')).toBe('http://x.com')
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull()
    expect(safeHttpUrl('nada')).toBeNull()
    expect(safeHttpUrl(null)).toBeNull()
  })
  it('followersDelta es último menos primero; con menos de 2 puntos, null', () => {
    expect(followersDelta([{ day: 'a', followers: 10 }, { day: 'b', followers: 7 }])).toBe(-3)
    expect(followersDelta([{ day: 'a', followers: 10 }, { day: 'b', followers: 10 }])).toBe(0)
    expect(followersDelta([{ day: 'a', followers: 10 }])).toBeNull()
    expect(followersDelta([])).toBeNull()
  })
  it('followersSummary resume para lector de pantalla', () => {
    expect(followersSummary([{ day: '2026-10-01', followers: 1000 }, { day: '2026-10-05', followers: 1200 }]))
      .toBe('De 1,000 a 1,200 seguidores entre el 1 oct y el 5 oct (+200).')
  })
})

describe('topPosts', () => {
  const a = post({ externalPostId: 'a', views: 100, likes: 1, saves: 3, shares: 0, completionRate: 0.2 })
  const b = post({ externalPostId: 'b', views: 100, likes: 5, saves: null, shares: 2, completionRate: 0.6 })
  const c = post({ externalPostId: 'c', views: 200, saves: 0, shares: null, completionRate: null })
  const d = post({ externalPostId: 'd', views: null })
  const ids = (list: StatsPost[]) => list.map((p) => p.externalPostId)

  it('por vistas, luego interacciones; null al final', () => {
    expect(ids(topPosts([d, a, b, c], 10))).toEqual(['c', 'b', 'a', 'd'])
  })
  it('ordena por guardados: 0 real antes que null', () => {
    expect(ids(topPosts([d, b, a, c], 10, 'saves')).slice(0, 2)).toEqual(['a', 'c'])
  })
  it('ordena por compartidos y por vista completa', () => {
    expect(ids(topPosts([a, b, c], 10, 'shares'))).toEqual(['b', 'a', 'c'])
    expect(ids(topPosts([a, b, c], 10, 'completionRate'))).toEqual(['b', 'a', 'c'])
  })
  it('corta en n y no muta la entrada', () => {
    const input = [a, c]
    expect(topPosts(input, 1)).toHaveLength(1)
    expect(ids(input)).toEqual(['a', 'c'])
  })
})

describe('retención', () => {
  it('parseRetention ordena por segundo y descarta lo que no sirve', () => {
    expect(parseRetention([{ sec: 2, share: 0.5 }, { sec: 0, share: 1 }, { sec: 'x', share: 1 }])).toEqual([{ sec: 0, share: 1 }, { sec: 2, share: 0.5 }])
  })
  it('sin curva dibujable devuelve null', () => {
    expect(parseRetention(null)).toBeNull()
    expect(parseRetention([])).toBeNull()
    expect(parseRetention({ a: 1 })).toBeNull()
    expect(parseRetention([{ sec: 0, share: 1 }])).toBeNull()
  })
  it('retentionSummary da inicio, mitad y final', () => {
    const curve = [0, 1, 2, 3, 4].map((sec) => ({ sec, share: 1 - sec * 0.2 }))
    expect(retentionSummary(curve)).toBe('Al segundo 0 sigue viendo 100%; al segundo 2, 60%; al segundo 4, 20%.')
  })
})

describe('filtros de la URL', () => {
  it('valores inválidos caen en el valor por defecto', () => {
    expect(parsePeriod('7')).toBe(7)
    expect(parsePeriod('8')).toBe(30)
    expect(parsePeriod()).toBe(30)
    expect(parseNetwork('tiktok')).toBe('tiktok')
    expect(parseNetwork('youtube')).toBeNull()
    expect(parseSort('completa')).toBe('completionRate')
    expect(parseSort('x')).toBe('views')
  })
})

describe('formato', () => {
  it('null es raya y 0 es 0', () => {
    expect(formatCount(null)).toBe('—')
    expect(formatCount(0)).toBe('0')
    expect(formatCount(1234567)).toBe('1,234,567')
    expect(formatPercent(null)).toBe('—')
    expect(formatPercent(0)).toBe('0%')
    expect(formatPercent(0.423)).toBe('42%')
    expect(formatWatchTime(null)).toBe('—')
    expect(formatWatchTime(0)).toBe('0 s')
    expect(formatWatchTime(12340)).toBe('12.3 s')
    expect(formatWatchTime(125000)).toBe('2 min 5 s')
  })
  it('timeAgo', () => {
    const now = Date.parse('2026-10-30T12:00:00Z')
    expect(timeAgo('2026-10-30T11:59:40Z', now)).toBe('hace un momento')
    expect(timeAgo('2026-10-30T11:30:00Z', now)).toBe('hace 30 min')
    expect(timeAgo('2026-10-30T09:00:00Z', now)).toBe('hace 3 h')
    expect(timeAgo('2026-10-28T12:00:00Z', now)).toBe('hace 2 días')
    expect(timeAgo('2026-10-29T12:00:00Z', now)).toBe('hace 1 día')
  })
})

describe('mes calendario', () => {
  it('parseMonth acepta AAAA-MM válido y rechaza inválidos', () => {
    expect(parseMonth('2026-11')).toBe('2026-11')
    expect(parseMonth('2026-13')).toBeNull()
    expect(parseMonth('noviembre')).toBeNull()
    expect(parseMonth()).toBeNull()
  })

  it('monthWindow devuelve mes exacto y mes anterior en zona del equipo', () => {
    const w = monthWindow('2026-11', 'America/Mexico_City')
    expect(w.days).toBe(30)
    expect(w.startDay).toBe('2026-11-01')
    expect(w.endDay).toBe('2026-11-30')
    expect(w.prevStartDay).toBe('2026-10-01')
    expect(w.label).toBe('noviembre 2026')
    expect(w.prevLabel).toBe('octubre 2026')
  })

  it('recentMonths devuelve los últimos 3 meses ordenados', () => {
    const list = recentMonths(Date.parse('2026-12-02T18:00:00Z'), 3, 'America/Mexico_City')
    expect(list.map((m) => m.ym)).toEqual(['2026-10', '2026-11', '2026-12'])
    expect(list.map((m) => m.shortLabel)).toEqual(['Oct', 'Nov', 'Dic'])
  })
})
