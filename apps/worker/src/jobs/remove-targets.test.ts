import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import type { Network, Remover, RemoveResult } from '@programador/publishers'
import { removeTargets } from './remove-targets'

type Row = { id: string; post_id: string; social_account_id: string; external_id: string | null; removal_attempts: number }
const row = (over: Partial<Row> = {}): Row => ({ id: 't1', post_id: 'p1', social_account_id: 'a1', external_id: 'x1', removal_attempts: 1, ...over })

function fakeDb(rows: Row[]) {
  const finished: Record<string, unknown>[] = []
  const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
    if (name === 'claim_removals') return { data: rows, error: null }
    finished.push(args)
    return { data: null, error: null }
  })
  return { db: { rpc } as unknown as Db, finished }
}

const ctx = { accessToken: 'tok', accountId: 'page', meta: {} }
const account = (network: Network, status = 'active') => async () => ({ network, status, ctx })
const remover = (result: RemoveResult): Remover => ({ remove: vi.fn(async () => result) })

describe('removeTargets', () => {
  it('eliminada en la red', async () => {
    const { db, finished } = fakeDb([row()])
    await removeTargets({ db, removers: { facebook: remover({ kind: 'removed' }) }, loadAccount: account('facebook') })
    expect(finished).toEqual([expect.objectContaining({ p_target_id: 't1', p_outcome: 'removed' })])
  })

  it('error temporal: reintenta hasta el tercer intento', async () => {
    const busy = remover({ kind: 'error', transient: true, message: 'Meta tardó' })
    const first = fakeDb([row({ removal_attempts: 1 })])
    await removeTargets({ db: first.db, removers: { facebook: busy }, loadAccount: account('facebook') })
    expect(first.finished[0]).toMatchObject({ p_outcome: 'retry', p_error: 'Meta tardó', p_retry_sec: 600 })
    const last = fakeDb([row({ removal_attempts: 3 })])
    await removeTargets({ db: last.db, removers: { facebook: busy }, loadAccount: account('facebook') })
    expect(last.finished[0]).toMatchObject({ p_outcome: 'failed', p_error: 'Meta tardó' })
  })

  it('error que no es temporal: regresa a publicada', async () => {
    const { db, finished } = fakeDb([row()])
    await removeTargets({ db, removers: { facebook: remover({ kind: 'error', transient: false, message: 'No se pudo eliminar de Facebook: x' }) }, loadAccount: account('facebook') })
    expect(finished[0]).toMatchObject({ p_outcome: 'failed', p_error: 'No se pudo eliminar de Facebook: x' })
  })

  it('red sin borrado o sin id: manual', async () => {
    const tiktok = fakeDb([row()])
    await removeTargets({ db: tiktok.db, removers: {}, loadAccount: account('tiktok') })
    expect(tiktok.finished[0]).toMatchObject({ p_outcome: 'failed', p_error: expect.stringContaining('bórrala en la app') })
    const noId = fakeDb([row({ external_id: null })])
    await removeTargets({ db: noId.db, removers: { facebook: remover({ kind: 'removed' }) }, loadAccount: account('facebook') })
    expect(noId.finished[0]).toMatchObject({ p_outcome: 'failed' })
  })

  it('cuenta por reconectar', async () => {
    const { db, finished } = fakeDb([row()])
    await removeTargets({ db, removers: { facebook: remover({ kind: 'removed' }) }, loadAccount: account('facebook', 'needs_reconnect') })
    expect(finished[0]).toMatchObject({ p_outcome: 'failed', p_error: 'La cuenta necesita reconectarse.' })
  })

  it('si falla leer la cuenta no la cierra (el candado vence y se reintenta)', async () => {
    const { db, finished } = fakeDb([row()])
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await removeTargets({ db, removers: {}, loadAccount: async () => { throw new Error('base caída') } })
    expect(finished).toEqual([])
    log.mockRestore()
  })
})
