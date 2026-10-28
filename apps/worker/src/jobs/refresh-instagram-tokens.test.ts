import { describe, expect, it, vi } from 'vitest'
import { GraphError } from '@programador/publishers'
import type { Db } from '@programador/db'
import { refreshInstagramTokens, refreshState } from './refresh-instagram-tokens'

const now = new Date('2026-10-28T12:00:00Z')
const inDays = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString()

describe('qué tokens renovar', () => {
  it('menos de 20 días: renovar; vencido: reconectar; si no, nada', () => {
    expect(refreshState(inDays(10), now)).toBe('refresh')
    expect(refreshState(inDays(-1), now)).toBe('expired')
    expect(refreshState(inDays(45), now)).toBe('ok')
    expect(refreshState(null, now)).toBe('ok')
  })
})

function fakeDb(accounts: { id: string; token_expires_at: string | null; access_token_secret_id: string }[]) {
  const updates: { id: string; value: Record<string, unknown> }[] = []
  const stored: string[] = []
  const query = (result: unknown) => {
    const p = Promise.resolve(result) as Promise<unknown> & Record<string, () => unknown>
    for (const m of ['select', 'eq']) p[m] = () => p
    return p
  }
  const db = {
    from: () => ({
      select: () => query({ data: accounts, error: null }),
      update: (value: Record<string, unknown>) => ({ eq: (_c: string, id: string) => { updates.push({ id, value }); return Promise.resolve({ error: null }) } }),
    }),
    rpc: async (name: string, args: { p_secret?: string }) => {
      if (name === 'vault_read_secret') return { data: 'OLD', error: null }
      if (name === 'vault_store_secret') { stored.push(args.p_secret!); return { data: `secret-${stored.length}`, error: null } }
      return { data: null, error: null }
    },
  }
  return { db: db as unknown as Db, updates, stored }
}

describe('refreshInstagramTokens', () => {
  it('renueva, guarda el secreto nuevo y marca vencidas o rechazadas para reconectar', async () => {
    const { db, updates, stored } = fakeDb([
      { id: 'a', token_expires_at: inDays(5), access_token_secret_id: 's-a' },
      { id: 'b', token_expires_at: inDays(-2), access_token_secret_id: 's-b' },
      { id: 'c', token_expires_at: inDays(3), access_token_secret_id: 's-c' },
      { id: 'd', token_expires_at: inDays(50), access_token_secret_id: 's-d' },
    ])
    const refresh = vi.fn(async () => {
      if (refresh.mock.calls.length === 2) throw new GraphError('Session expired', 400, 190)
      return { accessToken: 'NEW', expiresAt: new Date(inDays(60)) }
    })
    await refreshInstagramTokens({ db, refresh }, now)
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(stored).toEqual(['NEW'])
    expect(updates).toEqual(expect.arrayContaining([
      { id: 'a', value: { access_token_secret_id: 'secret-1', token_expires_at: inDays(60) } },
      { id: 'b', value: { status: 'needs_reconnect' } },
      { id: 'c', value: { status: 'needs_reconnect' } },
    ]))
    expect(updates.some((u) => u.id === 'd')).toBe(false)
  })
})
