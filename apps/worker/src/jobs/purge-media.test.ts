import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import type { Storage } from '@programador/storage'
import { purgePublishedMedia } from './purge-media'

function fakeDb(rows: { id: string; storage_path: string; publish_path: string | null }[]) {
  const marked: string[] = []
  const rpc = vi.fn(async () => ({ data: rows, error: null }))
  const db = {
    rpc,
    from: () => ({
      update: (value: { purged_at: string }) => ({
        eq: (_c: string, id: string) => { if (value.purged_at) marked.push(id); return Promise.resolve({ error: null }) },
      }),
    }),
  }
  return { db: db as unknown as Db, rpc, marked }
}

describe('purgePublishedMedia', () => {
  it('borra original y copia para publicar, conserva la miniatura y marca archivado', async () => {
    const { db, rpc, marked } = fakeDb([
      { id: 'a', storage_path: 'b/a/foto.png', publish_path: 'b/a/foto.jpg' },
      { id: 'b', storage_path: 'b/b/video.mp4', publish_path: 'b/b/video.mp4' },
    ])
    const removed: string[] = []
    const storage = { remove: async (k: string) => { removed.push(k) } } as unknown as Storage
    await purgePublishedMedia(db, storage, 30)
    expect(rpc).toHaveBeenCalledWith('purgeable_media', { p_days: 30, p_limit: 50 })
    expect(removed).toEqual(['b/a/foto.png', 'b/a/foto.jpg', 'b/b/video.mp4'])
    expect(marked).toEqual(['a', 'b'])
  })

  it('si falla el borrado en R2 no lo marca (se reintenta otro día)', async () => {
    const { db, marked } = fakeDb([
      { id: 'a', storage_path: 'x', publish_path: null },
      { id: 'b', storage_path: 'y', publish_path: null },
    ])
    const storage = { remove: async (k: string) => { if (k === 'x') throw new Error('R2 caído') } } as unknown as Storage
    await purgePublishedMedia(db, storage, 30)
    expect(marked).toEqual(['b'])
  })
})
