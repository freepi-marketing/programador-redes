import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import type { Publisher } from '@programador/publishers'
import type { Store } from './engine'
import { publishDueTargets } from './job'
import type { ClaimedRow } from './load'

const row = (id: string, account: string): ClaimedRow => ({
  id, lease_token: `L-${id}`, attempts: 0, checkpoint: null, committed_at: null, social_account_id: account,
  post_id: 'P', format: 'story', caption_override: null, options: {},
})

function setup(rows: ClaimedRow[], extendHeld: (id: string) => boolean = () => true) {
  const log: string[] = []
  const rpc = vi.fn(async (name: string) => (name === 'claim_due_targets' ? { data: rows, error: null } : { data: [], error: null }))
  const db = { rpc } as unknown as Db
  const publisher: Publisher = {
    network: 'facebook', formats: ['story'], validate: () => [],
    publish: vi.fn(async () => ({ kind: 'done' as const, externalId: 'X', permalink: null })),
  }
  const store = {
    extendLease: vi.fn(async (t: { id: string }) => {
      log.push(`extend ${t.id}`)
      return extendHeld(t.id)
    }),
    markPublished: vi.fn(async (t: { id: string }) => {
      log.push(`published ${t.id}`)
      return true
    }),
    logEvent: vi.fn(async () => {}),
  } as unknown as Store
  const load = vi.fn(async (t: ClaimedRow) => {
    log.push(`start ${t.id}`)
    await new Promise((r) => setTimeout(r, 5))
    return {
      network: 'facebook' as const,
      draft: { format: 'story' as const, caption: '', options: {}, media: [] },
      input: { format: 'story' as const, caption: '', options: {}, media: [] },
      ctx: { accessToken: 't', accountId: 'a', meta: {} },
    }
  })
  return { log, rpc, deps: { db, load, store, publishers: { facebook: publisher } } }
}

describe('publishDueTargets', () => {
  it('una cuenta va en serie en el orden reclamado; cuentas distintas en paralelo', async () => {
    const { log, deps } = setup([row('A1', 'acc1'), row('B1', 'acc2'), row('A2', 'acc1')])
    await publishDueTargets(deps)
    // A1 y B1 arrancan juntos; A2 espera a que A1 termine y renueva su lease antes de empezar.
    expect(log.slice(0, 2)).toEqual(['start A1', 'start B1'])
    expect(log.indexOf('extend A2')).toBeGreaterThan(log.indexOf('published A1'))
    expect(log.indexOf('start A2')).toBeGreaterThan(log.indexOf('extend A2'))
    expect(log.filter((l) => l.startsWith('published'))).toHaveLength(3)
    expect(log).not.toContain('extend A1')
  })

  it('si el lease de un destino en espera ya no es nuestro, lo salta', async () => {
    const { log, deps } = setup([row('A1', 'acc1'), row('A2', 'acc1'), row('A3', 'acc1')], (id) => id !== 'A2')
    await publishDueTargets(deps)
    expect(log).not.toContain('start A2')
    expect(log).toContain('published A3')
  })

  it('si el worker se está deteniendo, no vence ni reclama nada', async () => {
    const { rpc, deps } = setup([row('A1', 'acc1')])
    const controller = new AbortController()
    controller.abort()
    await publishDueTargets(deps, 4, controller.signal)
    expect(rpc).not.toHaveBeenCalled()
  })
})
