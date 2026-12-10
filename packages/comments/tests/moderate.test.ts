import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import { GraphError } from '@programador/publishers'
import { moderateComment, type CommentModerator } from '../src/moderate'

const now = new Date('2026-12-10T18:00:00Z')
type Row = Record<string, unknown>

function fakeDb(over: { comment?: Row | null; account?: Row | null; secret?: string | null } = {}) {
  const comment: Row | null = over.comment === null ? null : {
    id: 'c1',
    social_account_id: 'acc',
    external_comment_id: 'ext-c1',
    is_own: false,
    auto_state: null,
    dm_state: null,
    status: 'new',
    ...over.comment,
  }
  const account: Row | null = over.account === null ? null : {
    id: 'acc',
    network: 'instagram',
    status: 'active',
    access_token_secret_id: 'sec',
    meta: { login: 'instagram' },
    ...over.account,
  }
  const deletes: [string, unknown][][] = []
  const updates: { table: string; patch: Row }[] = []

  const db = {
    from(table: string) {
      const filters: [string, unknown][] = []
      let mode: 'select' | 'update' | 'delete' = 'select'
      let patch: Row = {}
      const q = {
        select: () => q,
        eq(c: string, v: unknown) { filters.push([c, v]); return q },
        update(v: Row) { mode = 'update'; patch = v; return q },
        delete() { mode = 'delete'; return q },
        maybeSingle: async () => ({ data: table === 'post_comments' ? comment : account, error: null }),
        then(resolve: (r: unknown) => void) {
          if (mode === 'delete') deletes.push(filters)
          if (mode === 'update') {
            updates.push({ table, patch })
            if (table === 'social_accounts' && account && filters.every(([c, v]) => account[c] === v)) Object.assign(account, patch)
            if (table === 'post_comments' && comment) Object.assign(comment, patch)
          }
          resolve({ data: [], error: null })
        },
      }
      return q
    },
    rpc: async () => ({ data: over.secret === undefined ? 'SECRET_TOKEN' : over.secret, error: null }),
  }
  return { db: db as unknown as Db, comment, account, deletes, updates }
}

const runner = (impl: CommentModerator = vi.fn(async () => undefined)) => vi.fn(impl)

describe('moderateComment', () => {
  it('elimina en Meta y borra tanto las respuestas hijas como el comentario', async () => {
    const fake = fakeDb()
    const run = runner()
    expect(await moderateComment({ service: fake.db, run, now }, { commentId: 'c1', action: 'delete' })).toEqual({ ok: true })
    expect(run).toHaveBeenCalledWith({
      action: 'delete',
      network: 'instagram',
      meta: { login: 'instagram' },
      token: 'SECRET_TOKEN',
      commentExternalId: 'ext-c1',
    })
    expect(fake.deletes).toEqual([
      [['social_account_id', 'acc'], ['parent_external_id', 'ext-c1']],
      [['id', 'c1']],
    ])
  })

  it('permite eliminar comentarios propios de la marca, pero no ocultarlos', async () => {
    const run = runner()
    expect(await moderateComment({ service: fakeDb({ comment: { is_own: true } }).db, run, now }, { commentId: 'c1', action: 'hide' }))
      .toEqual({ ok: false, error: 'Los comentarios de la marca solo se pueden eliminar.' })
    expect(run).not.toHaveBeenCalled()

    const fakeOwn = fakeDb({ comment: { is_own: true } })
    expect(await moderateComment({ service: fakeOwn.db, run, now }, { commentId: 'c1', action: 'delete' })).toEqual({ ok: true })
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('oculta el comentario, lo marca leído y cancela auto-respuesta/DM en cola', async () => {
    const fake = fakeDb({ comment: { auto_state: 'queued', dm_state: 'queued' }, account: { network: 'facebook', meta: {} } })
    const run = runner()
    expect(await moderateComment({ service: fake.db, run, now }, { commentId: 'c1', action: 'hide' })).toEqual({ ok: true })
    expect(fake.comment).toMatchObject({
      status: 'read',
      notified_at: now.toISOString(),
      auto_state: 'cancelled',
      dm_state: 'cancelled',
    })
  })

  it('rechaza TikTok con un mensaje claro', async () => {
    const run = runner()
    const res = await moderateComment({ service: fakeDb({ account: { network: 'tiktok' } }).db, run, now }, { commentId: 'c1', action: 'delete' })
    expect(res).toEqual({ ok: false, error: 'En esta red los comentarios se moderan directo desde la app.' })
    expect(run).not.toHaveBeenCalled()
  })

  it('marca needs_reconnect si Meta rechaza el token y nunca filtra el token en errores', async () => {
    const fakeToken = fakeDb()
    const resToken = await moderateComment(
      { service: fakeToken.db, run: runner(async () => { throw new GraphError('expired', 400, 190) }), now },
      { commentId: 'c1', action: 'delete' },
    )
    expect(resToken.ok).toBe(false)
    expect(fakeToken.account?.status).toBe('needs_reconnect')

    const resOther = await moderateComment(
      { service: fakeDb().db, run: runner(async () => { throw new GraphError('falló con SECRET_TOKEN', 400, 999) }), now },
      { commentId: 'c1', action: 'hide' },
    )
    expect(resOther).toEqual({ ok: false, error: expect.not.stringContaining('SECRET_TOKEN') })
  })
})
