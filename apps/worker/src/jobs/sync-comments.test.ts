import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import { GraphError, ZernioError, type CommentPost, type CommentsReader, type RemoteComment } from '@programador/publishers'
import { createCommentReaders, syncComments } from './sync-comments'

const now = new Date('2026-11-01T15:00:00Z')
const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString()

type Row = Record<string, unknown>

function fakeDb(tables: { social_accounts?: Row[]; comment_posts?: Row[]; post_comments?: Row[] }) {
  const data: Record<string, Row[]> = { social_accounts: [], comment_posts: [], post_comments: [], ...tables }
  const inserts: { table: string; rows: Row[]; opts: Record<string, unknown> }[] = []
  const secretReads: string[] = []
  const conflictKey: Record<string, string[]> = {
    comment_posts: ['social_account_id', 'external_post_id'],
    post_comments: ['social_account_id', 'external_comment_id'],
  }
  const db = {
    from(table: string) {
      const filters: ((r: Row) => boolean)[] = []
      let change: Row | null = null
      const q = {
        select: () => q,
        eq(c: string, v: unknown) { filters.push((r) => r[c] === v); return q },
        in(c: string, v: unknown[]) { filters.push((r) => v.includes(r[c])); return q },
        update(value: Row) { change = value; return q },
        async upsert(rows: Row | Row[], opts: Record<string, unknown>) {
          const list = Array.isArray(rows) ? rows : [rows]
          inserts.push({ table, rows: list, opts })
          for (const row of list) {
            const key = conflictKey[table]!
            const existing = data[table]!.find((r) => key.every((k) => r[k] === row[k]))
            if (!existing) data[table]!.push({ ...row })
            else if (!opts.ignoreDuplicates) Object.assign(existing, row)
          }
          return { error: null }
        },
        then(resolve: (r: { data: Row[]; error: null }) => void) {
          const rows = data[table]!.filter((r) => filters.every((f) => f(r)))
          if (change) for (const r of rows) Object.assign(r, change)
          resolve({ data: rows.map((r) => ({ ...r })), error: null })
        },
      }
      return q
    },
    rpc: async (_name: string, args: { p_id: string }) => { secretReads.push(args.p_id); return { data: `token-${args.p_id}`, error: null } },
  }
  return { db: db as unknown as Db, data, inserts, secretReads }
}

const acc = (id: string, extra: Row = {}): Row => ({ id, brand_id: `b-${id}`, network: 'instagram', external_id: `ext-${id}`, display_name: '@marca', meta: {}, status: 'active', access_token_secret_id: `s-${id}`, comments_synced_at: ago(1), comments_error: null, created_at: '2026-01-01T00:00:00Z', quota_high_until: null, ...extra })
const post = (id: string, commentCount: number | null, hoursOld = 24, extra: Partial<CommentPost> = {}): CommentPost => ({ externalId: id, publishedAt: ago(hoursOld), caption: 'Hola', permalink: `https://ig/${id}`, thumbnailUrl: null, commentCount, ...extra })
const comment = (id: string, hoursOld = 1, extra: Partial<RemoteComment> = {}): RemoteComment => ({ externalId: id, parentExternalId: null, authorName: 'ana', text: `texto-${id}`, commentedAt: ago(hoursOld), isOwn: false, ...extra })

function reader(posts: CommentPost[], comments: Record<string, RemoteComment[] | Error> = {}, overQuota = () => false): CommentsReader {
  return {
    directLookups: 50,
    fetchPosts: vi.fn(async () => ({ posts: [], failed: [] })),
    ownerOf: vi.fn(async () => null),
    listPosts: vi.fn(async () => posts),
    listComments: vi.fn(async (id: string) => {
      const result = comments[id] ?? []
      if (result instanceof Error) throw result
      return result
    }),
    overQuota,
  }
}
const run = (db: Db, r: CommentsReader | ((id: string) => CommentsReader)) => {
  const readers = vi.fn((account: { id?: string }) => (typeof r === 'function' ? r(account.id!) : r))
  return syncComments({ db, readers, sleep: async () => {} }, now).then(() => readers)
}
const graphError = (code: number) => new GraphError('fallo', 400, code)

describe('syncComments: selección', () => {
  it('solo activas sin leer en 15 minutos, hasta 10, las más atrasadas primero', async () => {
    const fresh = acc('fresco', { comments_synced_at: ago(0.1) })
    const paused = acc('pausada', { status: 'needs_reconnect', comments_synced_at: null })
    const many = Array.from({ length: 12 }, (_, i) => acc(`a${String(i).padStart(2, '0')}`, { comments_synced_at: ago(i + 1) }))
    const never = acc('nunca', { comments_synced_at: null })
    const { db } = fakeDb({ social_accounts: [fresh, paused, ...many, never] })
    const readers = await run(db, reader([]))
    const ids = readers.mock.calls.map(([a]) => a.id)
    expect(ids).toHaveLength(10)
    expect(ids[0]).toBe('nunca')
    expect(ids[1]).toBe('a11')
    expect(ids).not.toContain('fresco')
    expect(ids).not.toContain('pausada')
  })

  it('una cuenta en dos marcas se lee una vez, siempre por la misma fila', async () => {
    const one = acc('a', { network: 'tiktok', external_id: 'zacc' })
    const two = acc('b', { network: 'tiktok', external_id: 'zacc' })
    const { db, data, secretReads } = fakeDb({ social_accounts: [two, one] })
    const readers = await run(db, reader([post('v1', 1)], { v1: [comment('c1')] }))
    expect(readers.mock.calls.map(([a]) => a.id)).toEqual(['a'])
    expect(secretReads).toEqual(['s-a'])
    expect(data.post_comments!.map((c) => c.social_account_id)).toEqual(['a'])
    expect(data.social_accounts!.every((a) => a.comments_synced_at === now.toISOString())).toBe(true)
  })

  it('una fila nueva con id menor no cambia cuál se lee', async () => {
    const old = acc('z', { network: 'tiktok', external_id: 'zacc', created_at: '2026-01-01T00:00:00Z' })
    const fresh = acc('a', { network: 'tiktok', external_id: 'zacc', created_at: '2026-10-01T00:00:00Z' })
    const { db, data } = fakeDb({ social_accounts: [fresh, old] })
    await run(db, reader([post('v1', 1)], { v1: [comment('c1')] }))
    expect(data.post_comments!.map((c) => c.social_account_id)).toEqual(['z'])
  })

  it('misma red e id en otra red no se confunden', async () => {
    const { db } = fakeDb({ social_accounts: [acc('a', { external_id: 'x' }), acc('b', { external_id: 'x', network: 'facebook' })] })
    const readers = await run(db, reader([]))
    expect(readers.mock.calls).toHaveLength(2)
  })
})

describe('syncComments: cuota', () => {
  it('pide 90 días y, ya leídas, solo comentarios donde el conteo cambió', async () => {
    const r = reader([post('igual', 2), post('cambio', 3), post('sin-dato', null)], { cambio: [comment('c1')] })
    const read = { comments_read_at: ago(100) }
    const { db, data } = fakeDb({
      social_accounts: [acc('a')],
      comment_posts: [
        { social_account_id: 'a', external_post_id: 'igual', seen_count: 2, ...read },
        { social_account_id: 'a', external_post_id: 'cambio', seen_count: 2, ...read },
        { social_account_id: 'a', external_post_id: 'sin-dato', seen_count: 5, ...read },
      ],
    })
    await run(db, r)
    expect(r.listPosts).toHaveBeenCalledWith(new Date('2026-08-03T15:00:00Z'))
    expect(r.listComments).toHaveBeenCalledTimes(1)
    expect(r.listComments).toHaveBeenCalledWith('cambio')
    const seen = Object.fromEntries(data.comment_posts!.map((p) => [p.external_post_id, p.seen_count]))
    expect(seen).toEqual({ igual: 2, cambio: 3, 'sin-dato': 5 })
  })

  it('publicación sin comentarios: queda leída sin llamada', async () => {
    const r = reader([post('vacia', 0, 40 * 24)])
    const { db, data } = fakeDb({ social_accounts: [acc('a')] })
    await run(db, r)
    expect(r.listComments).not.toHaveBeenCalled()
    expect(data.comment_posts![0]).toMatchObject({ seen_count: 0, comments_read_at: now.toISOString() })
  })

  it('hasta 30 cambios por corrida, los más nuevos; el resto no pierde su cambio', async () => {
    const posts = Array.from({ length: 35 }, (_, i) => post(`p${i}`, 2, 35 - i))
    const r = reader(posts)
    const { db, data } = fakeDb({
      social_accounts: [acc('a')],
      comment_posts: posts.map((p) => ({ social_account_id: 'a', external_post_id: p.externalId, seen_count: 1, comments_read_at: ago(100) })),
    })
    await run(db, r)
    expect(r.listComments).toHaveBeenCalledTimes(30)
    expect(r.listComments).toHaveBeenCalledWith('p34')
    expect(r.listComments).not.toHaveBeenCalledWith('p0')
    expect(data.comment_posts!.find((p) => p.external_post_id === 'p0')!.seen_count).toBe(1)
  })

  it('primeras lecturas: 10 por corrida, las más nuevas, y se ponen al día en varias', async () => {
    const posts = Array.from({ length: 25 }, (_, i) => post(`p${i}`, 1, (i + 1) * 24))
    const fake = fakeDb({ social_accounts: [acc('a')] })
    const read: string[][] = []
    for (let i = 0; i < 3; i++) {
      const r = reader(posts)
      await run(fake.db, r)
      read.push((r.listComments as ReturnType<typeof vi.fn>).mock.calls.map(([id]) => id as string))
      fake.data.social_accounts![0]!.comments_synced_at = ago(1)
    }
    expect(read.map((ids) => ids.length)).toEqual([10, 10, 5])
    expect(read[0]!.slice(0, 2)).toEqual(['p0', 'p1'])
    expect(new Set(read.flat()).size).toBe(25)
    expect(fake.data.comment_posts!.every((p) => p.comments_read_at === now.toISOString() && p.seen_count === 1)).toBe(true)
  })

  it('las primeras lecturas no le quitan lugar a un cambio en lo ya leído', async () => {
    const posts = [...Array.from({ length: 12 }, (_, i) => post(`nueva${i}`, 1, i + 1)), post('vieja', 5, 60 * 24)]
    const r = reader(posts)
    const { db } = fakeDb({ social_accounts: [acc('a')], comment_posts: [{ social_account_id: 'a', external_post_id: 'vieja', seen_count: 4, comments_read_at: ago(100) }] })
    await run(db, r)
    expect(r.listComments).toHaveBeenCalledTimes(11)
    expect(r.listComments).toHaveBeenCalledWith('vieja')
  })

  it('el límite de Meta detiene la cuenta, no reconecta, y sigue con las demás', async () => {
    const limited = reader([post('p1', 1, 1), post('p2', 1, 2)], { p1: graphError(80002) })
    const other = reader([post('o1', 1)], { o1: [comment('c1')] })
    const { db, data } = fakeDb({ social_accounts: [acc('a', { comments_synced_at: ago(2) }), acc('b')] })
    await run(db, (id) => (id === 'a' ? limited : other))
    expect(limited.listComments).toHaveBeenCalledTimes(1)
    const a = data.social_accounts!.find((x) => x.id === 'a')!
    expect(a.status).toBe('active')
    expect(a.comments_error).toMatch(/esperar/)
    expect(a.comments_synced_at).toBe(now.toISOString())
    expect(data.comment_posts!.find((p) => p.external_post_id === 'p1')!.seen_count).toBeNull()
    expect(data.post_comments!.map((c) => c.external_comment_id)).toEqual(['c1'])
  })

  it('al pasar del uso permitido deja de pedir en esa cuenta', async () => {
    let calls = 0
    const r = reader([post('p1', 1, 1), post('p2', 1, 2), post('p3', 1, 3)], {}, () => calls > 0)
    ;(r.listComments as ReturnType<typeof vi.fn>).mockImplementation(async () => { calls++; return [] })
    const { db, data } = fakeDb({ social_accounts: [acc('a')] })
    await run(db, r)
    expect(r.listComments).toHaveBeenCalledTimes(1)
    expect(data.social_accounts![0]!.comments_error).toMatch(/cuota/)
  })

  it('pausa entre publicaciones, no antes de la primera', async () => {
    const sleep = vi.fn(async () => {})
    const { db } = fakeDb({ social_accounts: [acc('a')] })
    await syncComments({ db, readers: () => reader([post('p1', 1), post('p2', 1)]), sleep }, now)
    expect(sleep).toHaveBeenCalledTimes(1)
  })
})

describe('syncComments: cuota alta compartida', () => {
  const until = (hours: number) => new Date(now.getTime() + hours * 3_600_000).toISOString()

  it('no lee mientras dure; al vencer, sí', async () => {
    const r = reader([])
    const { db } = fakeDb({ social_accounts: [acc('a', { quota_high_until: until(1) })] })
    await run(db, r)
    expect(r.listPosts).not.toHaveBeenCalled()
    const later = reader([])
    await run(fakeDb({ social_accounts: [acc('a', { quota_high_until: until(-1) })] }).db, later)
    expect(later.listPosts).toHaveBeenCalled()
  })

  it('un límite de Meta la guarda por una hora, también en la otra fila de la cuenta', async () => {
    const r = reader([])
    ;(r.listPosts as ReturnType<typeof vi.fn>).mockRejectedValue(graphError(4))
    const { db, data } = fakeDb({ social_accounts: [acc('a', { external_id: 'x' }), acc('b', { external_id: 'x' })] })
    await run(db, r)
    expect(data.social_accounts!.map((a) => a.quota_high_until)).toEqual([until(1), until(1)])
  })

  it('el uso sobre 75 % la guarda aunque la lectura termine bien', async () => {
    const { db, data } = fakeDb({ social_accounts: [acc('a')] })
    await run(db, reader([], {}, () => true))
    expect(data.social_accounts![0]!.quota_high_until).toBe(until(1))
  })

  it('sin aviso no se escribe', async () => {
    const { db, data } = fakeDb({ social_accounts: [acc('a')] })
    await run(db, reader([]))
    expect(data.social_accounts![0]!.quota_high_until).toBeNull()
  })
})

describe('syncComments: publicaciones viejas', () => {
  const due = (fake: ReturnType<typeof fakeDb>) => { fake.data.social_accounts![0]!.comments_synced_at = ago(1) }

  it('el comentario reciente en una publicación de hace 45 días llega a la bandeja y al aviso', async () => {
    const fake = fakeDb({ social_accounts: [acc('a')] })
    await run(fake.db, reader([post('sep', 3, 45 * 24)], { sep: [comment('viejo1', 40 * 24), comment('viejo2', 30 * 24), comment('perdido', 2)] }))
    const byId = Object.fromEntries(fake.data.post_comments!.map((c) => [c.external_comment_id, c]))
    expect(byId.viejo1).toMatchObject({ status: 'read', notified_at: now.toISOString() })
    expect(byId.viejo2).toMatchObject({ status: 'read', notified_at: now.toISOString() })
    expect(byId.perdido).toMatchObject({ status: 'new', notified_at: null })
    expect(fake.data.comment_posts![0]).toMatchObject({ seen_count: 3, comments_read_at: now.toISOString() })
  })

  it('una publicación que quedó solo anotada, aunque el conteo no cambie, se lee y sus viejos no avisan', async () => {
    const fake = fakeDb({
      social_accounts: [acc('a')],
      comment_posts: [{ social_account_id: 'a', external_post_id: 'anotada', seen_count: 9, comments_read_at: null }],
    })
    const r = reader([post('anotada', 9, 20 * 24)], { anotada: [comment('v', 200)] })
    await run(fake.db, r)
    expect(r.listComments).toHaveBeenCalledWith('anotada')
    expect(fake.data.post_comments![0]).toMatchObject({ status: 'read', notified_at: now.toISOString() })
  })

  it('sin avalancha: 25 comentarios de agosto entran leídos y avisados', async () => {
    const fake = fakeDb({ social_accounts: [acc('a')] })
    const comments = Array.from({ length: 25 }, (_, i) => comment(`c${i}`, 70 * 24 + i))
    await run(fake.db, reader([post('ago', 25, 80 * 24)], { ago: comments }))
    expect(fake.data.post_comments!).toHaveLength(25)
    expect(fake.data.post_comments!.every((c) => c.status === 'read' && c.notified_at === now.toISOString())).toBe(true)
  })

  it('una lectura aplazada o fallida conserva el cambio pendiente', async () => {
    const first = reader([post('p', 2, 5 * 24)], { p: new GraphError('caído', 500) })
    const fake = fakeDb({ social_accounts: [acc('a')], comment_posts: [{ social_account_id: 'a', external_post_id: 'p', seen_count: 1, comments_read_at: ago(100) }] })
    await run(fake.db, first)
    expect(fake.data.comment_posts![0]).toMatchObject({ seen_count: 1, comments_read_at: ago(100) })
    due(fake)
    const second = reader([post('p', 2, 5 * 24)], { p: [comment('c', 1)] })
    await run(fake.db, second)
    expect(second.listComments).toHaveBeenCalledWith('p')
    expect(fake.data.comment_posts![0]!.seen_count).toBe(2)
  })

  it('una primera lectura que falla sigue sin leerse', async () => {
    const fake = fakeDb({ social_accounts: [acc('a')] })
    await run(fake.db, reader([post('p', 2, 5 * 24)], { p: graphError(4) }))
    expect(fake.data.comment_posts![0]).toMatchObject({ seen_count: null })
    expect(fake.data.comment_posts![0]!.comments_read_at ?? null).toBeNull()
  })

  it('ya leída, un comentario que aparece después es nuevo aunque sea viejo', async () => {
    const fake = fakeDb({ social_accounts: [acc('a')] })
    await run(fake.db, reader([post('p', 1, 20 * 24)], { p: [comment('v', 200)] }))
    due(fake)
    await run(fake.db, reader([post('p', 2, 20 * 24)], { p: [comment('tardio', 200)] }))
    expect(fake.data.post_comments!.at(-1)).toMatchObject({ status: 'new', notified_at: null })
  })
})

describe('syncComments: guardar', () => {
  const save = async (comments: RemoteComment[], extra: { account?: Row; seen?: number | null; existing?: Row[] } = {}) => {
    const fake = fakeDb({
      social_accounts: [acc('a', extra.account)],
      comment_posts: extra.seen === undefined ? [] : [{ social_account_id: 'a', external_post_id: 'p1', seen_count: extra.seen, comments_read_at: ago(5) }],
      post_comments: extra.existing ?? [],
    })
    await run(fake.db, reader([post('p1', 99)], { p1: comments }))
    return fake
  }

  it('comentario normal: nuevo y sin avisar, con la marca y cuenta', async () => {
    const { data } = await save([comment('c1', 1, { parentExternalId: 'c0' })], { seen: 0 })
    expect(data.post_comments![0]).toMatchObject({ social_account_id: 'a', brand_id: 'b-a', external_post_id: 'p1', external_comment_id: 'c1', parent_external_id: 'c0', author_name: 'ana', status: 'new', is_own: false, notified_at: null, synced_at: now.toISOString() })
  })

  it('primer llenado de la cuenta: lo viejo leído, nada pendiente de avisar', async () => {
    const { data } = await save([comment('viejo', 49), comment('reciente', 47)], { account: { comments_synced_at: null } })
    const [viejo, reciente] = data.post_comments!
    expect(viejo).toMatchObject({ status: 'read', notified_at: now.toISOString() })
    expect(reciente).toMatchObject({ status: 'new', notified_at: now.toISOString() })
  })

  it('publicación nueva con la cuenta ya sincronizada: lo reciente sí se avisará', async () => {
    const { data } = await save([comment('viejo', 49), comment('reciente', 1)])
    const [viejo, reciente] = data.post_comments!
    expect(viejo).toMatchObject({ status: 'read', notified_at: now.toISOString() })
    expect(reciente).toMatchObject({ status: 'new', notified_at: null })
  })

  it('un comentario viejo que aparece en una publicación ya leída es nuevo', async () => {
    const { data } = await save([comment('c1', 100)], { seen: 1 })
    expect(data.post_comments![0]).toMatchObject({ status: 'new', notified_at: null })
  })

  it('lo propio entra leído y avisado', async () => {
    const { data } = await save([comment('c1', 1, { isOwn: true })], { seen: 0 })
    expect(data.post_comments![0]).toMatchObject({ is_own: true, status: 'read', notified_at: now.toISOString() })
  })

  it('releer no pisa el estado y sí actualiza un texto editado', async () => {
    const existing = { social_account_id: 'a', external_comment_id: 'c1', text: 'antes', status: 'answered', replied_by: 'u1', notified_at: null }
    const { data, inserts } = await save([comment('c1', 1, { text: 'después' }), comment('c2')], { seen: 0, existing: [existing] })
    const c1 = data.post_comments!.find((c) => c.external_comment_id === 'c1')!
    expect(c1).toMatchObject({ status: 'answered', replied_by: 'u1', text: 'después' })
    const write = inserts.find((i) => i.table === 'post_comments')!
    expect(write.opts).toEqual(expect.objectContaining({ ignoreDuplicates: true }))
    expect(write.rows.map((r) => r.external_comment_id)).toEqual(['c2'])
  })

  it('no borra lo que la red ya no devuelve', async () => {
    const existing = { social_account_id: 'a', external_comment_id: 'borrado', text: 'x', status: 'new' }
    const { data } = await save([], { seen: 1, existing: [existing] })
    expect(data.post_comments!.map((c) => c.external_comment_id)).toEqual(['borrado'])
  })

  it('guarda datos de la publicación y refresca miniatura sin perder el conteo', async () => {
    const fake = fakeDb({
      social_accounts: [acc('a')],
      comment_posts: [{ social_account_id: 'a', external_post_id: 'p1', seen_count: 2, thumbnail_url: 'https://vieja' }],
    })
    await run(fake.db, reader([post('p1', 2, 24, { thumbnailUrl: 'https://nueva', caption: 'Nuevo' })]))
    expect(fake.data.comment_posts![0]).toMatchObject({ seen_count: 2, thumbnail_url: 'https://nueva', caption: 'Nuevo', brand_id: 'b-a' })
  })

  it('descarta un enlace que no es web', async () => {
    const fake = fakeDb({ social_accounts: [acc('a')] })
    await run(fake.db, reader([post('p1', 0, 24, { permalink: 'javascript:alert(1)' })]))
    expect(fake.data.comment_posts![0]!.permalink).toBeNull()
  })
})

describe('syncComments: errores', () => {
  it('token de Meta rechazado: pide reconectar solo con el token que falló', async () => {
    const r = reader([])
    ;(r.listPosts as ReturnType<typeof vi.fn>).mockRejectedValue(graphError(190))
    const { db, data } = fakeDb({ social_accounts: [acc('a')] })
    await run(db, r)
    const a = data.social_accounts![0]!
    expect(a.status).toBe('needs_reconnect')
    expect(a.comments_error).toMatch(/reconecta/)
  })

  it('si la reconectaron mientras se leía, no se pausa', async () => {
    const r = reader([])
    const { db, data } = fakeDb({ social_accounts: [acc('a')] })
    ;(r.listPosts as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      data.social_accounts![0]!.access_token_secret_id = 's-nuevo'
      throw graphError(190)
    })
    await run(db, r)
    expect(data.social_accounts![0]!.status).toBe('active')
  })

  it('falta de permiso: detiene la cuenta, no reconecta y no sigue pidiendo', async () => {
    const r = reader([post('p1', 1, 1), post('p2', 1, 2)], { p1: graphError(200) })
    const { db, data } = fakeDb({ social_accounts: [acc('a')] })
    await run(db, r)
    expect(r.listComments).toHaveBeenCalledTimes(1)
    expect(data.social_accounts![0]).toMatchObject({ status: 'active', comments_error: expect.stringContaining('fallo') })
  })

  it('una publicación que falla no frena las demás y se reintenta después', async () => {
    const r = reader([post('p1', 1, 1), post('p2', 1, 2)], { p1: graphError(100), p2: [comment('c1')] })
    const { db, data } = fakeDb({ social_accounts: [acc('a')] })
    await run(db, r)
    expect(data.post_comments!).toHaveLength(1)
    expect(data.comment_posts!.find((p) => p.external_post_id === 'p1')!.seen_count).toBeNull()
    expect(data.social_accounts![0]!.comments_error).toMatch(/p1/)
  })

  it('tres fallas seguidas dejan la cuenta para la siguiente corrida', async () => {
    const posts = [1, 2, 3, 4, 5].map((n) => post(`p${n}`, 1, n))
    const r = reader(posts)
    ;(r.listComments as ReturnType<typeof vi.fn>).mockRejectedValue(new GraphError('caído', 500))
    const { db } = fakeDb({ social_accounts: [acc('a')] })
    await run(db, r)
    expect(r.listComments).toHaveBeenCalledTimes(3)
  })

  it('Zernio sin acceso a la bandeja: aviso claro, sin reconectar', async () => {
    const r = reader([])
    ;(r.listPosts as ReturnType<typeof vi.fn>).mockRejectedValue(new ZernioError('x', 400, null, 'PLATFORM_LIMITATION'))
    const { db, data } = fakeDb({ social_accounts: [acc('a', { network: 'tiktok' })] })
    await run(db, r)
    expect(data.social_accounts![0]).toMatchObject({ status: 'active', comments_error: expect.stringContaining('TikTok for Business') })
  })

  it('una corrida sin problemas limpia el error anterior', async () => {
    const { db, data } = fakeDb({ social_accounts: [acc('a', { comments_error: 'antes' })] })
    await run(db, reader([]))
    expect(data.social_accounts![0]!.comments_error).toBeNull()
  })

  it('sin token no llama a la red', async () => {
    const r = reader([])
    const { db, data } = fakeDb({ social_accounts: [acc('a', { access_token_secret_id: null })] })
    await run(db, r)
    expect(r.listPosts).not.toHaveBeenCalled()
    expect(data.social_accounts![0]).toMatchObject({ status: 'active', comments_error: expect.stringContaining('token') })
  })

  it('no registra tokens ni el texto de los comentarios', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = reader([post('p1', 1)], { p1: new GraphError('malo access_token=token-s-a y token-s-a', 500) })
    const { db, data } = fakeDb({ social_accounts: [acc('a')] })
    await run(db, r)
    const logged = JSON.stringify(log.mock.calls)
    expect(logged).not.toContain('token-s-a')
    expect(String(data.social_accounts![0]!.comments_error)).not.toContain('token-s-a')
    log.mockRestore()
  })
})

describe('createCommentReaders', () => {
  const graph = {} as never
  const direct = {} as never
  it('elige lector por red; quita la arroba del usuario', () => {
    const readers = createCommentReaders(graph, direct)
    for (const network of ['instagram', 'facebook', 'tiktok']) {
      const r = readers({ network, external_id: 'x', display_name: '@marca', meta: {} }, 'T')
      expect(typeof r.listPosts).toBe('function')
    }
    expect(() => readers({ network: 'youtube', external_id: 'x', display_name: 'y', meta: {} }, 'T')).toThrow(/Red sin/)
  })
})

describe('syncComments: anuncios', () => {
  const adRow = (id: string, extra: Row = {}): Row => ({ social_account_id: 'a', brand_id: 'b-a', external_post_id: id, published_at: ago(100), caption: '', permalink: null, thumbnail_url: null, seen_count: null, comments_read_at: null, is_ad: true, ad_name: 'Anuncio', ad_seen_at: ago(1), ad_checked_at: null, ad_unreadable_until: null, ...extra })

  const fakeTables2 = () => fakeDb({ social_accounts: [acc('a')], comment_posts: [adRow('malo')] })

  it('pide directo los oscuros, no los de la lista; lee y conserva la marca', async () => {
    const { db, data } = fakeDb({ social_accounts: [acc('a')], comment_posts: [adRow('oscuro'), adRow('organico')] })
    const r = reader([post('organico', 0)], { oscuro: [comment('c1')] })
    r.fetchPosts = vi.fn(async () => ({ posts: [post('oscuro', 1, 24, { caption: 'Real' })], failed: [] }))
    await run(db, r)
    expect(r.fetchPosts).toHaveBeenCalledWith(['oscuro'])
    const row = data.comment_posts!.find((p) => p.external_post_id === 'oscuro')!
    expect(row).toMatchObject({ is_ad: true, ad_name: 'Anuncio', caption: 'Real', seen_count: 1 })
    expect(row.ad_checked_at).toBe(now.toISOString())
    expect(data.post_comments!.map((c) => c.external_comment_id)).toEqual(['c1'])
  })

  it('primera lectura: más viejo de 48 h queda leído y sin aviso', async () => {
    const { db, data } = fakeDb({ social_accounts: [acc('a')], comment_posts: [adRow('oscuro')] })
    const r = reader([], { oscuro: [comment('viejo', 72), comment('nuevo', 1)] })
    r.fetchPosts = vi.fn(async () => ({ posts: [post('oscuro', 2)], failed: [] }))
    await run(db, r)
    const by = new Map(data.post_comments!.map((c) => [c.external_comment_id, c]))
    expect(by.get('viejo')).toMatchObject({ status: 'read', notified_at: now.toISOString() })
    expect(by.get('nuevo')).toMatchObject({ status: 'new', notified_at: null })
  })

  it('sin cambio de conteo no gasta en comentarios', async () => {
    const { db } = fakeDb({ social_accounts: [acc('a')], comment_posts: [adRow('oscuro', { seen_count: 2, comments_read_at: ago(1) })] })
    const r = reader([])
    r.fetchPosts = vi.fn(async () => ({ posts: [post('oscuro', 2)], failed: [] }))
    await run(db, r)
    expect(r.listComments).not.toHaveBeenCalled()
  })

  it('el mismo comentario en dos medios de un anuncio queda una vez', async () => {
    const { db, data } = fakeDb({ social_accounts: [acc('a')], comment_posts: [adRow('m1'), adRow('m2')] })
    const r = reader([], { m1: [comment('c1')], m2: [comment('c1')] })
    r.fetchPosts = vi.fn(async () => ({ posts: [post('m1', 1), post('m2', 1)], failed: [] }))
    await run(db, r)
    expect(data.post_comments!.filter((c) => c.external_comment_id === 'c1')).toHaveLength(1)
  })

  it('no pide lo que dejó de verse hace más de 7 días, ni lo que descansa', async () => {
    const { db } = fakeDb({ social_accounts: [acc('a')], comment_posts: [adRow('viejo', { ad_seen_at: ago(24 * 8) }), adRow('descansa', { ad_unreadable_until: ago(-1) })] })
    const r = reader([])
    await run(db, r)
    expect(r.fetchPosts).not.toHaveBeenCalled()
  })

  it('lo que Meta no deja leer descansa 24 h y lo orgánico sigue', async () => {
    const { db, data } = fakeDb({ social_accounts: [acc('a')], comment_posts: [adRow('malo')] })
    const r = reader([post('org', 1)], { org: [comment('c1')] })
    r.fetchPosts = vi.fn(async () => ({ posts: [], failed: ['malo'] }))
    await run(db, r)
    expect(data.comment_posts!.find((p) => p.external_post_id === 'malo')!.ad_unreadable_until).toBe(new Date(now.getTime() + 24 * 3_600_000).toISOString())
    expect(data.post_comments).toHaveLength(1)
  })

  it('si fallan los comentarios de un anuncio: descansa, se anota y sigue lo orgánico', async () => {
    for (const failure of [graphError(200), graphError(100), new Error('caído')]) {
      const { db, data } = fakeTables2()
      const r = reader([post('org', 1, 1)], { malo: failure, org: [comment('c1')] })
      r.fetchPosts = vi.fn(async () => ({ posts: [post('malo', 1, 24)], failed: [] }))
      await run(db, r)
      expect(data.comment_posts!.find((p) => p.external_post_id === 'malo')!.ad_unreadable_until).toBe(new Date(now.getTime() + 24 * 3_600_000).toISOString())
      expect(data.post_comments!.map((c) => c.external_comment_id)).toEqual(['c1'])
      expect(data.social_accounts![0]!.comments_error).toContain('Anuncio malo')
      expect(data.social_accounts![0]!.status).toBe('active')
    }
  })

  it('token o límite al leer un anuncio sí detienen la cuenta', async () => {
    const { db, data } = fakeTables2()
    const r = reader([], { malo: graphError(190) })
    r.fetchPosts = vi.fn(async () => ({ posts: [post('malo', 1)], failed: [] }))
    await run(db, r)
    expect(data.social_accounts![0]!.status).toBe('needs_reconnect')
  })

  it('un lote detenido queda anotado', async () => {
    const { db, data } = fakeTables2()
    const r = reader([])
    r.fetchPosts = vi.fn(async () => ({ posts: [], failed: [], stopped: true }))
    await run(db, r)
    expect(data.social_accounts![0]!.comments_error).toContain('lote')
  })

  it('orgánico viejo ya leído y luego promocionado: lo antiguo no entra como nuevo', async () => {
    const { db, data } = fakeDb({ social_accounts: [acc('a')], comment_posts: [adRow('org', { seen_count: 1, comments_read_at: ago(500) })] })
    const r = reader([post('org', 3, 600)], { org: [comment('antiguo', 300), comment('reciente', 1)] })
    await run(db, r)
    const by = new Map(data.post_comments!.map((c) => [c.external_comment_id, c]))
    expect(by.get('antiguo')).toMatchObject({ status: 'read', notified_at: now.toISOString() })
    expect(by.get('reciente')).toMatchObject({ status: 'new', notified_at: null })
  })

  it('en un orgánico sin anuncio la regla no cambia', async () => {
    const { db, data } = fakeDb({ social_accounts: [acc('a')], comment_posts: [adRow('org', { is_ad: false, seen_count: 1, comments_read_at: ago(500) })] })
    await run(db, reader([post('org', 2, 600)], { org: [comment('antiguo', 300)] }))
    expect(data.post_comments![0]).toMatchObject({ status: 'new', notified_at: null })
  })

  it('un token rechazado al pedir anuncios pide reconectar; otro error no detiene lo orgánico', async () => {
    const one = fakeDb({ social_accounts: [acc('a')], comment_posts: [adRow('x')] })
    const bad = reader([])
    bad.fetchPosts = vi.fn(async () => { throw graphError(190) })
    await run(one.db, bad)
    expect(one.data.social_accounts![0]!.status).toBe('needs_reconnect')

    const two = fakeDb({ social_accounts: [acc('a')], comment_posts: [adRow('x')] })
    const flaky = reader([post('org', 1)], { org: [comment('c1')] })
    flaky.fetchPosts = vi.fn(async () => { throw new Error('caído') })
    await run(two.db, flaky)
    expect(two.data.post_comments).toHaveLength(1)
    expect(two.data.social_accounts![0]!.comments_error).toContain('Anuncios: caído')
  })

  it('marca como respondido un comentario cuando detecta una respuesta propia hecha directo en la red', async () => {
    const dbState = fakeDb({
      social_accounts: [acc('a')],
      post_comments: [
        { social_account_id: 'a', brand_id: 'b-a', external_comment_id: 'c_old', external_post_id: 'p1', text: 'precio', is_own: false, status: 'new', notified_at: null },
      ],
    })
    const r = reader([post('p1', 4)], {
      p1: [
        comment('c_old', 2, { text: 'precio' }),
        comment('r_old', 1, { parentExternalId: 'c_old', isOwn: true, text: 'Te mandé DM' }),
        comment('c_new', 1, { text: 'info' }),
        comment('r_new', 0.5, { parentExternalId: 'c_new', isOwn: true, text: 'Listo!' }),
      ],
    })
    await run(dbState.db, r)
    const oldRow = dbState.data.post_comments!.find((c) => c.external_comment_id === 'c_old')
    const newRow = dbState.data.post_comments!.find((c) => c.external_comment_id === 'c_new')
    expect(oldRow?.status).toBe('answered')
    expect(newRow?.status).toBe('answered')
    expect(newRow?.notified_at).not.toBeNull()
  })
})
