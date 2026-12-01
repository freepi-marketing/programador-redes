import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import { requestRemoval, restorePost, trashPosts } from './trash'
import { LOST_RESPONSE } from './status'

const dbWith = (rpc: (name: string, args: Record<string, unknown>) => unknown) => ({ rpc: vi.fn(async (n: string, a: Record<string, unknown>) => rpc(n, a)) }) as unknown as Db

describe('trash', () => {
  it('trashPosts sigue con las demás si una falla', async () => {
    const db = dbWith((_n, a) => (a.p_post_id === 'b' ? { error: { message: 'post_has_published', code: 'P0001' } } : { error: null }))
    expect(await trashPosts(db, ['a', 'b', 'c'])).toEqual({
      trashed: ['a', 'c'],
      failed: [{ postId: 'b', error: 'Ya salió en alguna red: elimínala primero de las redes donde salió.' }],
    })
  })

  it('sin código de la base puede haberse hecho', async () => {
    const db = dbWith(() => ({ error: { message: 'fetch failed' } }))
    expect(await restorePost(db, 'a')).toEqual({ ok: false, error: LOST_RESPONSE })
  })

  it('requestRemoval da el modo y el enlace', async () => {
    const db = dbWith(() => ({ data: { mode: 'manual', network: 'tiktok', permalink: 'https://tiktok.com/x' }, error: null }))
    expect(await requestRemoval(db, 't')).toEqual({ ok: true, mode: 'manual', network: 'tiktok', permalink: 'https://tiktok.com/x' })
  })
})
