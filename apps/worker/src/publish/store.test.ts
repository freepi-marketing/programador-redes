import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import { createStore, summarize } from './store'

const t = { id: 'T1', lease_token: 'L1', attempts: 0, checkpoint: null, committed_at: null, social_account_id: 'A1' }

/** db falso: cada update().eq().eq().select() devuelve el siguiente resultado de la cola. */
function fakeDb(results: Array<{ data: unknown; error: unknown }>) {
  const updates: unknown[] = []
  const chain = { eq: () => chain, select: async () => results.shift()! }
  const db = { from: () => ({ update: (fields: unknown) => { updates.push(fields); return chain } }) } as unknown as Db
  return { db, updates }
}

describe('summarize', () => {
  it('de un error de Graph guarda solo los campos útiles', () => {
    const raw = { error: { message: 'x', code: 100, error_subcode: 33, error_user_msg: 'Mal', fbtrace_id: 'AbC', extra: 'no' } }
    expect(summarize({ kind: 'error', category: 'content', message: 'Rechazado', raw })).toEqual({
      category: 'content', message: 'Rechazado', code: 100, subcode: 33, userMessage: 'Mal', fbtrace_id: 'AbC',
    })
  })

  it('sin cuerpo de Graph deja los campos en null', () => {
    expect(summarize({ kind: 'error', category: 'transient', message: 'Sin red', raw: new Error('x') })).toEqual({
      category: 'transient', message: 'Sin red', code: null, subcode: null, userMessage: null, fbtrace_id: null,
    })
  })
})

describe('createStore', () => {
  it('markCommitting guarda el checkpoint y committed_at', async () => {
    const { db, updates } = fakeDb([{ data: [{ id: 'T1' }], error: null }])
    expect(await createStore(db).markCommitting(t, { step: 'committing', action: 'video' })).toBe(true)
    expect(updates[0]).toMatchObject({ checkpoint: { step: 'committing', action: 'video' }, committed_at: expect.any(String) })
  })

  it('uncommit borra committed_at y vuelve al checkpoint indicado', async () => {
    const { db, updates } = fakeDb([{ data: [{ id: 'T1' }], error: null }, { data: [], error: null }])
    const store = createStore(db)
    expect(await store.uncommit(t, { step: 'ready', action: 'video' })).toBe(true)
    expect(updates[0]).toEqual({ committed_at: null, checkpoint: { step: 'ready', action: 'video' } })
    expect(await store.uncommit(t, null)).toBe(false)
    expect(updates[1]).toEqual({ committed_at: null, checkpoint: null })
  })

  it('markNeedsReview conserva checkpoint y committed_at', async () => {
    const { db, updates } = fakeDb([{ data: [{ id: 'T1' }], error: null }])
    await createStore(db).markNeedsReview(t, 'No sabemos')
    expect(updates[0]).toEqual({ status: 'needs_review', last_error: 'No sabemos', next_attempt_at: null, lease_token: null, claim_count: 0 })
  })

  it('markPublished reintenta si la base falla', async () => {
    vi.useFakeTimers()
    try {
      const { db, updates } = fakeDb([
        { data: null, error: new Error('db caída') },
        { data: null, error: new Error('db caída') },
        { data: [{ id: 'T1' }], error: null },
      ])
      const p = createStore(db).markPublished(t, 'X', null)
      await vi.runAllTimersAsync()
      expect(await p).toBe(true)
      expect(updates).toHaveLength(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('markPublished lanza el error tras 3 intentos', async () => {
    vi.useFakeTimers()
    try {
      const err = new Error('db caída')
      const { db, updates } = fakeDb([{ data: null, error: err }, { data: null, error: err }, { data: null, error: err }])
      const p = createStore(db).markPublished(t, 'X', null)
      const settled = p.catch((e) => e)
      await vi.runAllTimersAsync()
      expect(await settled).toBe(err)
      expect(updates).toHaveLength(3)
    } finally {
      vi.useRealTimers()
    }
  })
})
