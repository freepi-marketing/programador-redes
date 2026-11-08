import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import { GraphError, ZernioError, type AccountStats, type PostStat } from '@programador/publishers'
import { createStatsReaders, syncStats, type StatsReaders } from './sync-stats'

const now = new Date('2026-11-01T15:00:00Z')

type Acc = { id: string; brand_id: string; network: string; external_id: string; meta: object; access_token_secret_id: string | null; stats_full_synced_at?: string | null; brands: { timezone: string } | null }
const acc = (id: string, network = 'instagram', extra: Partial<Acc> = {}): Acc => ({ id, brand_id: `b-${id}`, network, external_id: `ext-${id}`, meta: {}, access_token_secret_id: `s-${id}`, brands: { timezone: 'UTC' }, ...extra })

function fakeDb(accounts: Acc[], existing: Record<string, unknown>[] = [], lastOldSync: string | null = null, fresh: { stats?: string[]; targets?: string[] } = {}) {
  const selection: { or?: string; order?: unknown[]; limit?: number; status?: string } = {}
  const updates: { id: string; value: Record<string, unknown>; filters: [string, unknown][] }[] = []
  const upserts: { table: string; rows: Record<string, unknown>[]; onConflict?: string }[] = []
  const db = {
    from: (table: string) => ({
      select: () => {
        if (table === 'post_targets') {
          const q = { eq: () => q, gte: async () => ({ data: (fresh.targets ?? []).map((social_account_id) => ({ social_account_id })), error: null }) }
          return q
        }
        if (table === 'post_stats') {
          const q = {
            eq: () => q, lt: () => q, order: () => q,
            gte: async () => ({ data: (fresh.stats ?? []).map((social_account_id) => ({ social_account_id })), error: null }),
            in: async () => ({ data: existing, error: null }),
            limit: async () => ({ data: lastOldSync ? [{ synced_at: lastOldSync }] : [], error: null }),
          }
          return q
        }
        const q = {
          eq: (_c: string, v: string) => { selection.status = v; return q },
          or: (v: string) => { selection.or = v; return q },
          in: () => q,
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
const result = (extra: Partial<AccountStats> = {}): AccountStats => ({ posts: [], followers: null, days: [], warnings: [], ...extra })
const readers = (over: Partial<StatsReaders> = {}): StatsReaders => ({
  instagram: vi.fn(async () => result()),
  facebook: vi.fn(async () => result()),
  tiktok: vi.fn(async () => result()),
  ...over,
})

describe('syncStats: cuota alta compartida', () => {
  const inAnHour = '2026-11-01T16:00:00.000Z'
  it('no elige cuentas con la cuota alta vigente', async () => {
    const ors: string[] = []
    const { db } = fakeDb([])
    const from = db.from.bind(db)
    ;(db as unknown as { from: unknown }).from = (table: string) => {
      const q = from(table as never) as unknown as { select: (...a: unknown[]) => Record<string, unknown> }
      if (table !== 'social_accounts') return q
      return { ...q, select: (...a: unknown[]) => {
        const chain = q.select(...a) as { or: (v: string) => unknown }
        const or = chain.or
        chain.or = (v: string) => { ors.push(v); return or(v) }
        return chain
      } }
    }
    await syncStats({ db, readers: readers() }, now)
    expect(ors[0]).toBe('quota_high_until.is.null,quota_high_until.lt.2026-11-01T15:00:00.000Z')
  })

  it('guarda una hora si el lector avisó uso alto', async () => {
    const { db, updates } = fakeDb([acc('a')])
    await syncStats({ db, readers: readers({ instagram: async () => result({ quotaHigh: true }) }) }, now)
    expect(updates.find((u) => u.id === 'a')!.value.quota_high_until).toBe(inAnHour)
  })

  it('guarda una hora con un límite de Meta', async () => {
    const { db, updates } = fakeDb([acc('a')])
    await syncStats({ db, readers: readers({ instagram: async () => { throw new GraphError('x', 400, 80002) } }) }, now)
    expect(updates.find((u) => u.id === 'a')!.value.quota_high_until).toBe(inAnHour)
  })

  it('sin aviso no la toca', async () => {
    const { db, updates } = fakeDb([acc('a')])
    await syncStats({ db, readers: readers() }, now)
    expect(updates.find((u) => u.id === 'a')!.value).not.toHaveProperty('quota_high_until')
  })
})

describe('syncStats', () => {
  it('elige hasta 10 activas, sin sincronizar o de hace más de 3 horas, la más vieja primero', async () => {
    const { db, selection } = fakeDb([])
    await syncStats({ db, readers: readers() }, now)
    expect(selection.status).toBe('active')
    expect(selection.or).toBe('stats_synced_at.is.null,stats_full_synced_at.is.null,stats_full_synced_at.lt.2026-11-01T12:00:00.000Z')
    expect(selection.order).toEqual(['stats_synced_at', { ascending: true, nullsFirst: true }])
    expect(selection.limit).toBe(10)
  })

  it('con publicación de 48 horas (por lectura o por Planner), la cuenta entra cada hora', async () => {
    const { db, selection } = fakeDb([], [], null, { stats: ['a', 'b'], targets: ['b', 'c'] })
    await syncStats({ db, readers: readers() }, now)
    expect(selection.or).toBe('stats_synced_at.is.null,stats_full_synced_at.is.null,stats_full_synced_at.lt.2026-11-01T12:00:00.000Z,and(id.in.(a,b,c),stats_synced_at.lt.2026-11-01T14:00:00.000Z)')
  })

  it('lectura corta: solo 3 días y sin mover la marca de la lectura normal', async () => {
    const r = readers()
    const { db, updates } = fakeDb([acc('a', 'instagram', { stats_full_synced_at: '2026-11-01T13:00:00.000Z' })], [], null, { stats: ['a'] })
    await syncStats({ db, readers: r }, now)
    expect((r.instagram as ReturnType<typeof vi.fn>).mock.calls[0]![2]).toEqual(new Date('2026-10-29T00:00:00Z'))
    expect(updates[0]!.value).toEqual({ stats_synced_at: now.toISOString(), stats_error: null })
  })

  it('pasadas 3 horas toca la lectura normal aunque haya publicación reciente', async () => {
    const r = readers()
    const { db, updates } = fakeDb([acc('a', 'instagram', { stats_full_synced_at: '2026-11-01T11:00:00.000Z' })], [], '2026-11-01T11:00:00Z', { stats: ['a'] })
    await syncStats({ db, readers: r }, now)
    expect((r.instagram as ReturnType<typeof vi.fn>).mock.calls[0]![2]).toEqual(new Date('2026-10-02T00:00:00Z'))
    expect(updates[0]!.value).toMatchObject({ stats_full_synced_at: now.toISOString() })
  })

  it('llama al lector de cada red con su token y 90 días atrás', async () => {
    const r = readers()
    const { db } = fakeDb([acc('i'), acc('f', 'facebook'), acc('t', 'tiktok')])
    await syncStats({ db, readers: r }, now)
    const since = new Date('2026-08-03T00:00:00Z')
    const window = expect.objectContaining({ today: '2026-11-01' })
    expect(r.instagram).toHaveBeenCalledWith(expect.objectContaining({ id: 'i' }), 'token-s-i', since, window)
    expect(r.facebook).toHaveBeenCalledWith(expect.objectContaining({ id: 'f' }), 'token-s-f', since, window)
    expect(r.tiktok).toHaveBeenCalledWith(expect.objectContaining({ external_id: 'ext-t' }), 'token-s-t', since, window)
  })

  it('las publicaciones viejas se releen una vez al día; si no, solo 30 días', async () => {
    const since = (lastOldSync: string | null) => {
      const r = readers()
      return syncStats({ db: fakeDb([acc('a')], [], lastOldSync).db, readers: r }, now).then(() => (r.instagram as ReturnType<typeof vi.fn>).mock.calls[0]![2])
    }
    expect(await since('2026-11-01T10:00:00Z')).toEqual(new Date('2026-10-02T00:00:00Z'))
    expect(await since('2026-10-31T10:00:00Z')).toEqual(new Date('2026-08-03T00:00:00Z'))
    expect(await since(null)).toEqual(new Date('2026-08-03T00:00:00Z'))
  })

  it('usa la zona de la marca para hoy, los días y el inicio', async () => {
    const r = readers({ instagram: vi.fn(async () => result({ followers: 7 })) })
    const { db, upserts } = fakeDb([acc('a', 'instagram', { brands: { timezone: 'America/Mexico_City' } })])
    await syncStats({ db, readers: r }, new Date('2026-11-01T03:00:00Z'))
    const [, , since, window] = (r.instagram as ReturnType<typeof vi.fn>).mock.calls[0]!
    expect(window.today).toBe('2026-10-31')
    expect(window.days.map((d: { day: string }) => d.day)).toEqual(['2026-10-30', '2026-10-29'])
    expect(since).toEqual(new Date('2026-08-02T06:00:00Z'))
    expect(upserts[0]!.rows).toEqual([{ social_account_id: 'a', brand_id: 'b-a', day: '2026-10-31', followers: 7 }])
  })

  it('guarda publicaciones y el día de hoy; marca la sincronización y limpia el error', async () => {
    const { db, upserts, updates } = fakeDb([acc('a')])
    const r = readers({ instagram: async () => result({
      posts: [stat('p1', { retention: [{ sec: 0, share: 1 }], completionRate: 0.5, avgWatchMs: 1000.4, views: 10.6, shares: Infinity })],
      followers: 100,
      days: [
        { day: '2026-10-31', views: 0, reach: null, interactions: 2.5 },
        { day: '2026-10-30', views: null, reach: null, interactions: null },
      ],
    }) })
    await syncStats({ db, readers: r }, now)
    const posts = upserts.find((u) => u.table === 'post_stats')!
    expect(posts.onConflict).toBe('social_account_id,external_post_id')
    expect(posts.rows[0]).toMatchObject({
      social_account_id: 'a', brand_id: 'b-a', external_post_id: 'p1', views: 11, likes: 0, reach: null, shares: null, avg_watch_ms: 1000, completion_rate: 0.5,
      retention: [{ sec: 0, share: 1 }], synced_at: now.toISOString(),
    })
    const days = upserts.filter((u) => u.table === 'account_stats_daily')
    expect(days.every((u) => u.onConflict === 'social_account_id,day')).toBe(true)
    // Cada día con su fecha; sin columnas null para no borrar lo guardado; seguidores solo en hoy.
    expect(days.map((u) => u.rows)).toEqual([
      [{ social_account_id: 'a', brand_id: 'b-a', day: '2026-10-31', views: 0, interactions: 3 }],
      [{ social_account_id: 'a', brand_id: 'b-a', day: '2026-11-01', followers: 100 }],
    ])
    expect(updates).toEqual([expect.objectContaining({ id: 'a', value: { stats_synced_at: now.toISOString(), stats_full_synced_at: now.toISOString(), stats_error: null } })])
  })

  it('un null nuevo no borra el último valor conocido; un 0 nuevo sí lo reemplaza', async () => {
    const { db, upserts } = fakeDb([acc('a')], [{ external_post_id: 'p1', views: 99, reach: 50, likes: 7, permalink: 'https://vieja', retention: [{ sec: 0, share: 1 }] }])
    await syncStats({ db, readers: readers({ instagram: async () => result({ posts: [stat('p1', { views: null, likes: 0 })] }) }) }, now)
    expect(upserts.find((u) => u.table === 'post_stats')!.rows[0]).toMatchObject({
      views: 99, reach: 50, likes: 0, permalink: 'https://vieja', retention: [{ sec: 0, share: 1 }],
    })
  })

  it('alcance 0 con vistas no es dato, ni aunque ya estuviera guardado; sin vistas sí vale 0', async () => {
    const { db, upserts } = fakeDb([acc('a')], [{ external_post_id: 'p2', reach: 0, views: 5 }])
    const posts = [stat('p1', { views: 6432, reach: 0 }), stat('p2', { views: null, reach: null }), stat('p3', { views: 0, reach: 0 })]
    await syncStats({ db, readers: readers({ instagram: vi.fn(async () => result({ posts })) }) }, now)
    const rows = upserts.find((u) => u.table === 'post_stats')!.rows
    expect(rows.map((r) => r.reach)).toEqual([null, null, 0])
  })

  it('no repite una publicación en el mismo lote', async () => {
    const { db, upserts } = fakeDb([acc('a')])
    await syncStats({ db, readers: readers({ instagram: async () => result({ posts: [stat('p1'), stat('p1')] }) }) }, now)
    expect(upserts.find((u) => u.table === 'post_stats')!.rows).toHaveLength(1)
  })

  it('el historial solo escribe seguidores con su fecha; sin datos no crea filas', async () => {
    const { db, upserts } = fakeDb([acc('t', 'tiktok')])
    await syncStats({ db, readers: readers({ tiktok: async () => result({
      history: [{ day: '2026-10-30', followers: 9 }, { day: '2026-10-31', followers: 10 }],
    }) }) }, now)
    expect(upserts.filter((u) => u.table === 'account_stats_daily').flatMap((u) => u.rows)).toEqual([
      { social_account_id: 't', brand_id: 'b-t', day: '2026-10-30', followers: 9 },
      { social_account_id: 't', brand_id: 'b-t', day: '2026-10-31', followers: 10 },
    ])

    const empty = fakeDb([acc('a')])
    await syncStats({ db: empty.db, readers: readers() }, now)
    expect(empty.upserts).toEqual([])
  })

  it('los avisos van a stats_error sin tocar status', async () => {
    const { db, updates } = fakeDb([acc('a')])
    await syncStats({ db, readers: readers({ instagram: async () => result({ warnings: ['uno', 'dos'] }) }) }, now)
    expect(updates[0]!.value).toEqual({ stats_synced_at: now.toISOString(), stats_full_synced_at: now.toISOString(), stats_error: 'uno; dos' })
  })

  it('un error de permiso no pausa la cuenta; la 190 sí', async () => {
    const { db, updates } = fakeDb([acc('a'), acc('b')])
    const ig = vi.fn(async (a: { id: string }) => {
      if (a.id === 'a') throw new GraphError('Falta permiso', 403, 10)
      throw new GraphError('Session expired', 400, 190)
    })
    await syncStats({ db, readers: readers({ instagram: ig }) }, now)
    expect(updates.filter((u) => u.id === 'a').map((u) => u.value)).toEqual([{ stats_synced_at: now.toISOString(), stats_full_synced_at: now.toISOString(), stats_error: 'Falta permiso' }])
    const b = updates.filter((u) => u.id === 'b')
    expect(b.map((u) => u.value)).toEqual([
      { stats_synced_at: now.toISOString(), stats_full_synced_at: now.toISOString(), stats_error: 'Meta rechazó el token; reconecta la cuenta' },
      { status: 'needs_reconnect' },
    ])
    // Si la reconectaron mientras se leía, el token ya es otro y no se pausa.
    expect(b[1]!.filters).toEqual([['id', 'b'], ['access_token_secret_id', 's-b']])
  })

  it.each([401, 403, 402])('Zernio %i va a stats_error, no a reconectar', async (status) => {
    const { db, updates } = fakeDb([acc('t', 'tiktok')])
    await syncStats({ db, readers: readers({ tiktok: async () => { throw new ZernioError('rechazada', status, null) } }) }, now)
    expect(updates.map((u) => u.value)).toEqual([{ stats_synced_at: now.toISOString(), stats_full_synced_at: now.toISOString(), stats_error: 'rechazada' }])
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

  it('ni stats_error ni el registro llevan el token', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { db, updates } = fakeDb([acc('a'), acc('b')])
    const ig = vi.fn(async (a: { id: string }) => {
      if (a.id === 'a') throw new Error('falló con token-s-a en x?access_token=OTRO')
      return result({ warnings: ['aviso con token-s-b'] })
    })
    await syncStats({ db, readers: readers({ instagram: ig }) }, now)
    const logged = JSON.stringify(log.mock.calls)
    log.mockRestore()
    const saved = JSON.stringify(updates)
    for (const text of [saved, logged]) expect(text).not.toMatch(/token-s-|OTRO/)
    expect(updates[0]!.value.stats_error).toBe('falló con *** en x?access_token=***')
    expect(updates[1]!.value.stats_error).toBe('aviso con ***')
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
    const window = { today: '2026-11-01', days: [], pauseMs: 0 }
    await r.instagram(acc('a', 'instagram', { meta: { login: 'instagram' } }), 'T', now, window)
    expect(new Set(seen)).toEqual(new Set(['instagram']))
    seen.length = 0
    await r.instagram(acc('b'), 'T', now, window)
    expect(new Set(seen)).toEqual(new Set(['facebook']))
  })
  it('solo guarda enlaces http o https', async () => {
    const { db, upserts } = fakeDb([acc('a')])
    const readers = {
      instagram: vi.fn(async () => ({
        followers: null, days: [], warnings: [],
        posts: [
          { externalId: 'p1', publishedAt: '2026-10-01T12:00:00Z', caption: '', permalink: 'javascript:alert(1)', thumbnailUrl: null, mediaType: null, views: null, reach: null, likes: null, comments: null, shares: null, saves: null, clicks: null, avgWatchMs: null, completionRate: null, retention: null },
          { externalId: 'p2', publishedAt: '2026-10-01T12:00:00Z', caption: '', permalink: 'https://x.com/p', thumbnailUrl: null, mediaType: null, views: null, reach: null, likes: null, comments: null, shares: null, saves: null, clicks: null, avgWatchMs: null, completionRate: null, retention: null },
        ],
      })),
    } as unknown as StatsReaders
    await syncStats({ db, readers }, now)
    const rows = upserts.find((u) => u.table === 'post_stats')!.rows
    expect(rows.map((r) => r.permalink)).toEqual([null, 'https://x.com/p'])
  })
})
