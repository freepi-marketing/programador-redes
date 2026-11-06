import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import type { GraphClient } from '@programador/publishers'
import type { Storage } from '@programador/storage'
import { avatarPath, refreshAvatars } from './refresh-avatars'

const accounts = [
  { id: 'fb', network: 'facebook', external_id: 'P1', status: 'active', meta: {}, access_token_secret_id: 's1' },
  { id: 'ig', network: 'instagram', external_id: 'I1', status: 'active', meta: { login: 'instagram' }, access_token_secret_id: 's2' },
  { id: 'tt', network: 'tiktok', external_id: 'Z1', status: 'active', meta: {}, access_token_secret_id: 's3' },
  { id: 'broken', network: 'facebook', external_id: 'P2', status: 'active', meta: {}, access_token_secret_id: 's4' },
]

function setup() {
  const updates: Record<string, unknown>[] = []
  const db = {
    from: () => ({
      select: () => ({ eq: async () => ({ data: accounts, error: null }) }),
      update: (v: Record<string, unknown>) => ({ eq: async (_c: string, id: string) => { updates.push({ id, ...v }); return { error: null } } }),
    }),
    rpc: async (_n: string, args: { p_id: string }) => ({ data: `token-${args.p_id}`, error: null }),
  } as unknown as Db
  const graph = { get: vi.fn(async (id: string) => (id === 'P2' ? { picture: { data: { url: 'https://cdn/bad.jpg' } } } : { picture: { data: { url: `https://cdn/${id}.jpg` } } })) } as unknown as GraphClient
  const instagramGraph = { get: vi.fn(async () => ({ profile_picture_url: 'https://cdn/I1.jpg' })) } as unknown as GraphClient
  const put = vi.fn(async (_key: string, _body: Uint8Array, _type: string) => undefined)
  const storage = { put } as unknown as Storage
  const fetchImpl = vi.fn(async (url: string) => url.endsWith('bad.jpg')
    ? new Response('no', { status: 403 })
    : new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } })) as unknown as typeof fetch
  const zernio = () => ({ listAccounts: async () => [{ _id: 'Z1', platform: 'tiktok', username: 'x', profilePicture: 'https://cdn/Z1.jpg' }] })
  return { db, graph, instagramGraph, storage, put, fetchImpl, zernio, updates }
}

describe('fotos de perfil', () => {
  it('pide una foto fresca a cada red, la guarda en R2 y actualiza el enlace; una que falla no detiene a las demás', async () => {
    const s = setup()
    const log = { error: vi.fn(), log: vi.fn() }
    await refreshAvatars({ ...s, log })
    expect(s.put.mock.calls.map((c) => c[0])).toEqual([avatarPath('fb'), avatarPath('ig'), avatarPath('tt')])
    expect(s.updates).toEqual([{ id: 'fb', avatar_url: 'https://cdn/P1.jpg' }, { id: 'ig', avatar_url: 'https://cdn/I1.jpg' }, { id: 'tt', avatar_url: 'https://cdn/Z1.jpg' }])
    expect(s.instagramGraph.get).toHaveBeenCalledWith('I1', expect.objectContaining({ fields: 'profile_picture_url' }))
    expect(log.error).toHaveBeenCalledTimes(1)
  })
})
