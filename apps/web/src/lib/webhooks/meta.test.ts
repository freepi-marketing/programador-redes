import { createHmac } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import { handleMetaWebhookPost, handleMetaWebhookVerify } from './meta'

describe('Meta webhook GET verify', () => {
  it('responde challenge cuando el token coincide', async () => {
    const url = new URL('https://example.com/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=secret123&hub.challenge=chal_99')
    const res = handleMetaWebhookVerify(url, 'secret123')
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('chal_99')
  })

  it('rechaza token incorrecto con 403 y sin configuración con 503', () => {
    const url = new URL('https://example.com/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=mal&hub.challenge=chal_99')
    expect(handleMetaWebhookVerify(url, 'secret123').status).toBe(403)
    expect(handleMetaWebhookVerify(url, undefined).status).toBe(503)
  })
})

describe('Meta webhook POST', () => {
  it('rechaza firma inválida con 401', async () => {
    const res = await handleMetaWebhookPost({
      rawBody: '{"object":"instagram"}',
      signature: 'sha256=0000',
      appSecret: 'app_sec',
      db: {} as Db,
    })
    expect(res.status).toBe(401)
  })

  it('guarda story_reply en ig_dm_events con firma válida', async () => {
    const upserts: unknown[] = []
    const db = {
      from: vi.fn((table: string) => {
        if (table === 'social_accounts') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  in: async () => ({ data: [{ id: 'acc_1', brand_id: 'b_1', external_id: 'ig_1' }], error: null }),
                }),
              }),
            }),
          }
        }
        if (table === 'dm_conversations') {
          return {
            select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
            insert: () => ({ select: () => ({ maybeSingle: async () => ({ data: { id: 'conv_1' }, error: null }) }) }),
            update: () => ({ eq: async () => ({ data: null, error: null }) }),
          }
        }
        if (table === 'dm_messages') {
          return { upsert: async () => ({ data: null, error: null }) }
        }
        return {
          upsert: async (rows: unknown[]) => {
            upserts.push(...rows)
            return { data: null, error: null }
          },
        }
      }),
    } as unknown as Db

    const body = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: 'ig_1',
          messaging: [
            {
              sender: { id: 'u_7' },
              recipient: { id: 'ig_1' },
              timestamp: 1733184000000,
              message: { mid: 'm_7', text: 'precio', reply_to: { story: { id: 'st_1' } } },
            },
          ],
        },
      ],
    })
    const sig = `sha256=${createHmac('sha256', 'app_sec').update(body).digest('hex')}`
    const res = await handleMetaWebhookPost({ rawBody: body, signature: sig, appSecret: 'app_sec', db })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, saved: 2 })
    expect(upserts).toHaveLength(1)
    expect(upserts[0]).toMatchObject({
      social_account_id: 'acc_1',
      brand_id: 'b_1',
      external_message_id: 'm_7',
      sender_igsid: 'u_7',
      trigger_type: 'story_reply',
      story_external_id: 'st_1',
      text: 'precio',
    })
  })

  it('guarda comentarios nuevos en post_comments con firma válida', async () => {
    const upserts: Array<{ table: string; rows: unknown[] }> = []
    const db = {
      from: vi.fn((table: string) => {
        if (table === 'social_accounts') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  in: async () => ({ data: [{ id: 'acc_1', brand_id: 'b_1', external_id: 'ig_1' }], error: null }),
                }),
              }),
            }),
          }
        }
        return {
          upsert: async (rows: unknown[]) => {
            upserts.push({ table, rows })
            return { data: null, error: null }
          },
        }
      }),
    } as unknown as Db

    const body = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: 'ig_1',
          time: 1733184000,
          changes: [
            {
              field: 'comments',
              value: { id: 'c_88', text: 'verano', from: { id: 'u_9', username: 'luis' }, media: { id: 'p_5' } },
            },
          ],
        },
      ],
    })
    const sig = `sha256=${createHmac('sha256', 'app_sec').update(body).digest('hex')}`
    const res = await handleMetaWebhookPost({ rawBody: body, signature: sig, appSecret: 'app_sec', db })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, saved: 1 })
    expect(upserts[0]?.table).toBe('post_comments')
    expect(upserts[0]?.rows[0]).toMatchObject({
      social_account_id: 'acc_1',
      brand_id: 'b_1',
      external_comment_id: 'c_88',
      external_post_id: 'p_5',
      author_name: 'luis',
      text: 'verano',
      is_own: false,
      status: 'new',
    })
  })

  it('guarda cierre de métricas story_insights y convierte -1 (privacidad Meta) a null', async () => {
    const upserts: { table: string; rows: unknown[] }[] = []
    const db = {
      from: vi.fn((table: string) => {
        if (table === 'social_accounts') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  in: async () => ({ data: [{ id: 'acc_1', brand_id: 'b_1', external_id: 'ig_1' }], error: null }),
                }),
              }),
            }),
          }
        }
        if (table === 'ig_story_insights') {
          return {
            select: () => ({
              in: () => ({
                in: async () => ({
                  data: [{ social_account_id: 'acc_1', external_story_id: 'st_9', thumbnail_url: 'https://img/thumb.jpg', published_at: '2026-12-24T15:00:00Z' }],
                  error: null,
                }),
              }),
            }),
            upsert: async (rows: unknown[]) => {
              upserts.push({ table, rows })
              return { data: null, error: null }
            },
          }
        }
        return { upsert: async () => ({ data: null, error: null }) }
      }),
    } as unknown as Db

    const body = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: 'ig_1',
          time: 1735140000,
          changes: [
            {
              field: 'story_insights',
              value: { media_id: 'st_9', impressions: 1420, reach: 1150, replies: -1, taps_forward: 310, taps_back: 45, exits: 82 },
            },
          ],
        },
      ],
    })
    const sig = `sha256=${createHmac('sha256', 'app_sec').update(body).digest('hex')}`
    const res = await handleMetaWebhookPost({ rawBody: body, signature: sig, appSecret: 'app_sec', db })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, saved: 1 })
    expect(upserts[0]?.table).toBe('ig_story_insights')
    expect(upserts[0]?.rows[0]).toMatchObject({
      social_account_id: 'acc_1',
      brand_id: 'b_1',
      external_story_id: 'st_9',
      thumbnail_url: 'https://img/thumb.jpg',
      published_at: '2026-12-24T15:00:00Z',
      views: 1420,
      reach: 1150,
      replies: null,
      taps_forward: 310,
      taps_back: 45,
      exits: 82,
      source: 'webhook',
    })
  })
})
