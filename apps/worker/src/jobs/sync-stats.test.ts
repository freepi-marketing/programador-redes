import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import { GraphError, ZernioError, type AccountStats, type PostStat } from '@programador/publishers'
import { createStatsReaders, syncStats, type StatsReaders } from './sync-stats'

const now = new Date('2026-11-01T15:00:00Z')

type Acc = { id: string; brand_id: string; network: string; external_id: string; meta: object; access_token_secret_id: string | null }
const acc = (id: string, network = 'instagram', extra: Partial<Acc> = {}): Acc => ({ id, brand_id: `b-${id}`, network, external_id: `ext-${id}`, meta: {}, access_token_secret_id: `s-${id}`, ...extra })

function fakeDb(accounts: Acc[], existing: Record<string, unknown>[] = []) {
  const selection: { or?: string; order?: unknown[]; limit?: number; status?: string } = {}
  const updates: { id: string; value: Record<string, unknown>; filters: [string, unknown][] }[] = []
  const upserts: { table: string; rows: Record<string, unknown>[]; onConflict?: string }[] = []
  const db = {
    from: (table: string) => ({
      select: () => {
        if (table === 'post_stats') {
          const q = { eq: () => q, in: async () => ({ data: existing, error: null }) }
          return q
        }
        const q = {
          eq: (_c: string, v: string) => { selection.status = v; return q },
          or: (v: string) => { selection.or = v; return q },
          order: (...args: unknown[]) => { selection.order = args; return q },
          limit: async (n: number) => { selection.limit = n; return { data: accounts, error: null } },
        }
        return q
      },
      upsert: async (rows: Record<string, unknown> | Record<string, unknown>[], opts: { onConflict?: string }) => {
        upserts.push({ table, rows: Array.isArray(rows) ? rows : [rows], onConflict: opts?.onConflict })
        return { error: null }
      },
      update: (value: Record<string, unknown>) => {
        const entry = { id: '', value, filters: [] as [string, unknown][] }
        updates.push(entry)
        const q = {
          eq: (c: string, v: unknown) => { if (c === 'id') entry.id = v as string; entry.filters.push([c, v]); return q },
          then: (resolve: (r: { error: null }) => void) => resolve({ error: null }),
        }
        return q
      },
    }),
    rpc: async (_name: string, args: { p_id: string }) => ({ data: `token-${args.p_id}`, error: null }),
  }
  return { db: db as unknown as Db, selection, updates, upserts }
}

const stat = (id: string, extra: Partial<PostStat> = {}): PostStat => ({
  externalId: id, publishedAt: '2026-10-01T12:00:00Z', caption: 'Hola', permalink: null, thumbnailUrl: null, mediaType: null,
  views: 10, reach: null, likes: 0, comments: null, shares: null, saves: null, clicks: null, avgWatchMs: null, completionRate: null, retention: null, ...extra,
})
const result = (extra: Partial<AccountStats> = {}): AccountStats => ({ posts: [], today: { followers: null, views: null, reach: null, interactions: null }, warnings: [], ...extra })
const readers = (over: Partial<StatsReaders> = {}): StatsReaders => ({
  instagram: vi.fn(async () => result()),
  facebook: vi.fn(async () => result()),
  tiktok: vi.fn(async () => result()),
  ...over,
})

describe('syncStats', () => {
  it('elige hasta 10 activas, sin sincronizar o de hace más de 3 horas, la más vieja primero', async () => {
    const { db, selection } = fakeDb([])
    await syncStats({ db, readers: readers() }, now)
    expect(selection.status).toBe('active')
    expect(selection.or).toBe('stats_synced_at.is.null,stats_synced_at.lt.2026-11-01T12:00:00.000Z')
    expect(selection.order).toEqual(['stats_synced_at', { ascending: true, nullsFirst: true }])
    expect(selection.limit).toBe(10)
  })

  it('llama al lector de cada red con su token y 90 días atrás', async () => {
    const r = readers()
    const { db } = fakeDb([acc('i'), acc('f', 'facebook'), acc('t', 'tiktok')])
    await syncStats({ db, readers: r }, now)
    const since = new Date('2026-08-03T15:00:00Z')
    expect(r.instagram).toHaveBeenCalledWith(expect.objectContaining({ id: 'i' }), 'token-s-i', since)
    expect(r.facebook).toHaveBeenCalledWith(expect.objectContaining({ id: 'f' }), 'token-s-f', since)
    expect(r.tiktok).toHaveBeenCalledWith(expect.objectContaining({ external_id: 'ext-t' }), 'token-s-t', since)
  })

  it('guarda publicaciones y el día de hoy; marca la sincronización y limpia el error', async () => {
    const { db, upserts, updates } = fakeDb([acc('a')])
    const r = readers({ instagram: async () => result({
      posts: [stat('p1', { retention: [{ sec: 0, share: 1 }], completionRate: 0.5, avgWatchMs: 1000 })],
      today: { followers: 100, views: 0, reach: null, interactions: null },
    }) })
    await syncStats({ db, readers: r }, now)
    const posts = upserts.find((u) => u.table === 'post_stats')!
    expect(posts.onConflict).toBe('social_account_id,external_post_id')
    expect(posts.rows[0]).toMatchObject({
      social_account_id: 'a', brand_id: 'b-a', external_post_id: 'p1', views: 10, likes: 0, reach: null, avg_watch_ms: 1000, completion_rate: 0.5,
      retention: [{ sec: 0, share: 1 }], synced_at: now.toISOString(),
    })
    const days = upserts.filter((u) => u.table === 'account_stats_daily')
    expect(days).toHaveLength(1)
    expect(days[0]!.onConflict).toBe('social_account_id,day')
    // Sin las columnas null: una lectura sin dato no borra lo guardado hoy.
    expect(days[0]!.rows).toEqual([{ social_account_id: 'a', brand_id: 'b-a', day: '2026-11-01', followers: 100, views: 0 }])
    expect(updates).toEqual([expect.objectContaining({ id: 'a', value: { stats_synced_at: now.toISOString(), stats_error: null } })])
  })

  it('un null nuevo no borra el último valor conocido; un 0 nuevo sí lo reemplaza', async () => {
    const { db, upserts } = fakeDb([acc('a')], [{ external_post_id: 'p1', views: 99, reach: 50, likes: 7, permalink: 'https://vieja', retention: [{ sec: 0, share: 1 }] }])
    await syncStats({ db, readers: readers({ instagram: async () => result({ posts: [stat('p1', { views: null, likes: 0 })] }) }) }, now)
    expect(upserts.find((u) => u.table === 'post_stats')!.rows[0]).toMatchObject({
      views: 99, reach: 50, likes: 0, permalink: 'https://vieja', retention: [{ sec: 0, share: 1 }],
    })
  })

  it('no repite una publicación en el mismo lote', async () => {
    const { db, upserts } = fakeDb([acc('a')])
    await syncStats({ db, readers: readers({ instagram: async () => result({ posts: [stat('p1'), stat('p1')] }) }) }, now)
    expect(upserts.find((u) => u.table === 'post_stats')!.rows).toHaveLength(1)
  })

  it('el historial solo escribe seguidores y no duplica hoy; sin datos no crea fila de hoy', async () => {
    const { db, upserts } = fakeDb([acc('t', 'tiktok')])
    await syncStats({ db, readers: readers({ tiktok: async () => result({
      today: { followers: 10, views: null, reach: null, interactions: null },
      history: [{ day: '2026-10-31', followers: 9 }, { day: '2026-11-01', followers: 10 }],
    }) }) }, now)
    const rows = upserts.filter((u) => u.table === 'account_stats_daily').flatMap((u) => u.rows)
    expect(rows).toEqual(expect.arrayContaining([
      { social_account_id: 't', brand_id: 'b-t', day: '2026-11-01', followers: 10 },
      { social_account_id: 't', brand_id: 'b-t', day: '2026-10-31', followers: 9 },
    ]))
    expect(rows).toHaveLength(2)

    const empty = fakeDb([acc('a')])
    await syncStats({ db: empty.db, readers: readers() }, now)
    expect(empty.upserts).toEqual([])
  })

  it('los avisos van a stats_error sin tocar status', async () => {
    const { db, updates } = fakeDb([acc('a')])
    await syncStats({ db, readers: readers({ instagram: async () => result({ warnings: ['uno', 'dos'] }) }) }, now)
    expect(updates[0]!.value).toEqual({ stats_synced_at: now.toISOString(), stats_error: 'uno; dos' })
  })

  it('un error de permiso no pausa la cuenta; la 190 sí', async () => {
    const { db, updates } = fakeDb([acc('a'), acc('b')])
    const ig = vi.fn(async (a: { id: string }) => {
      if (a.id === 'a') throw new GraphError('Falta permiso', 403, 10)
      throw new GraphError('Session expired', 400, 190)
    })
    await syncStats({ db, readers: readers({ instagram: ig }) }, now)
    expect(updates.filter((u) => u.id === 'a').map((u) => u.value)).toEqual([{ stats_synced_at: now.toISOString(), stats_error: 'Falta permiso' }])
    const b = updates.filter((u) => u.id === 'b')
    expect(b.map((u) => u.value)).toEqual([
      { stats_synced_at: now.toISOString(), stats_error: 'Session expired' },
      { status: 'needs_reconnect' },
    ])
    // Si la reconectaron mientras se leía, el token ya es otro y no se pausa.
    expect(b[1]!.filters).toEqual([['id', 'b'], ['access_token_secret_id', 's-b']])
  })

  it.each([401, 403, 402])('Zernio %i va a stats_error, no a reconectar', async (status) => {
    const { db, updates } = fakeDb([acc('t', 'tiktok')])
    await syncStats({ db, readers: readers({ tiktok: async () => { throw new ZernioError('rechazada', status, null) } }) }, now)
    expect(updates.map((u) => u.value)).toEqual([{ stats_synced_at: now.toISOString(), stats_error: 'rechazada' }])
  })

  it('una cuenta que falla no frena a la siguiente; sin token no llama a la red', async () => {
    const { db, updates, upserts } = fakeDb([acc('a'), acc('n', 'instagram', { access_token_secret_id: null }), acc('c', 'facebook')])
    const ig = vi.fn(async () => { throw new Error('caído') })
    await syncStats({ db, readers: readers({ instagram: ig, facebook: async () => result({ posts: [stat('p')] }) }) }, now)
    expect(ig).toHaveBeenCalledTimes(1)
    expect(updates.find((u) => u.id === 'n')!.value.stats_error).toContain('token')
    expect(updates.find((u) => u.id === 'c')!.value.stats_error).toBeNull()
    expect(upserts.some((u) => u.rows[0]!.social_account_id === 'c')).toBe(true)
  })

  it('stats_error no crece sin límite', async () => {
    const { db, updates } = fakeDb([acc('a')])
    await syncStats({ db, readers: readers({ instagram: async () => result({ warnings: Array.from({ length: 200 }, (_, i) => `aviso largo número ${i}`) }) }) }, now)
    expect((updates[0]!.value.stats_error as string).length).toBeLessThanOrEqual(1000)
  })
})

describe('createStatsReaders', () => {
  it('Instagram usa el host según el login', async () => {
    const seen: string[] = []
    const graphOf = (name: string) => ({ get: async () => { seen.push(name); return { data: [] } } })
    const r = createStatsReaders(graphOf('facebook') as never, graphOf('instagram') as never)
    await r.instagram(acc('a', 'instagram', { meta: { login: 'instagram' } }), 'T', now)
    expect(new Set(seen)).toEqual(new Set(['instagram']))
    seen.length = 0
    await r.instagram(acc('b'), 'T', now)
    expect(new Set(seen)).toEqual(new Set(['facebook']))
  })
})
