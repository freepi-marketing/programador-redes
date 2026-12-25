import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import type { GraphClient } from '@programador/publishers'
import { syncStories } from './sync-stories'

describe('syncStories', () => {
  it('guarda historias activas y respeta cierres ya recibidos por webhook', async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null })
    const db = {
      from: vi.fn((table: string) => {
        if (table === 'social_accounts') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  not: async () => ({
                    data: [{ id: 'acc-1', brand_id: 'b-1', external_id: 'ig-1', meta: {}, access_token_secret_id: 'sec-1' }],
                    error: null,
                  }),
                }),
              }),
            }),
          }
        }
        if (table === 'ig_story_insights') {
          return {
            select: () => ({
              eq: () => ({
                in: async () => ({
                  data: [
                    { external_story_id: 'st-final', source: 'webhook', views: 500 },
                    { external_story_id: 'st-live', source: 'poll', views: 100, thumbnail_url: 'https://old.jpg' },
                  ],
                  error: null,
                }),
              }),
            }),
            upsert,
          }
        }
        throw new Error(`unexpected table ${table}`)
      }),
      rpc: vi.fn().mockResolvedValue({ data: 'tok-123', error: null }),
    } as unknown as Db

    const readStories = vi.fn().mockResolvedValue([
      { externalId: 'st-final', mediaType: 'IMAGE', thumbnailUrl: 'https://x.jpg', publishedAt: '2026-12-25T10:00:00Z', views: 400, reach: 300, replies: 2, tapsForward: 50, tapsBack: 5, exits: 10 },
      { externalId: 'st-live', mediaType: 'VIDEO', thumbnailUrl: null, publishedAt: '2026-12-25T12:00:00Z', views: 220, reach: 180, replies: 4, tapsForward: 30, tapsBack: 3, exits: 7 },
    ])

    const res = await syncStories({
      db,
      graph: {} as GraphClient,
      instagramGraph: {} as GraphClient,
      readStories,
      now: () => new Date('2026-12-25T14:00:00Z'),
    })

    expect(res).toEqual({ synced: 1 })
    expect(upsert).toHaveBeenCalledWith(
      [expect.objectContaining({
        social_account_id: 'acc-1',
        external_story_id: 'st-live',
        views: 220,
        reach: 180,
        replies: 4,
        thumbnail_url: 'https://old.jpg',
        source: 'poll',
      })],
      { onConflict: 'social_account_id,external_story_id' },
    )
  })
})
