import { createHmac } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { createGraphClient } from '../../src/meta/graph'
import { buildIgDmPayload, parseInstagramWebhookComments, parseInstagramWebhookEvents, sendInstagramDm, verifyMetaWebhookSignature } from '../../src/meta/dm'

describe('Instagram DM payload y envío', () => {
  it('arma texto simple cuando no hay botones', () => {
    expect(buildIgDmPayload('  Hola mundo  ', [])).toEqual({ text: 'Hola mundo' })
  })

  it('arma Button Template con hasta 3 botones web_url', () => {
    const payload = buildIgDmPayload('Aquí tienes el acceso', [
      { title: 'Ver guía', url: 'https://example.com/guia' },
      { title: 'Agendar', url: 'https://example.com/cita' },
    ])
    expect(payload).toEqual({
      attachment: {
        type: 'template',
        payload: {
          template_type: 'button',
          text: 'Aquí tienes el acceso',
          buttons: [
            { type: 'web_url', url: 'https://example.com/guia', title: 'Ver guía' },
            { type: 'web_url', url: 'https://example.com/cita', title: 'Agendar' },
          ],
        },
      },
    })
  })

  it('envía POST JSON con access_token y appsecret_proof en query', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ message_id: 'm_123' }), { status: 200 }))
    const client = createGraphClient({ fetch: fetchMock as typeof fetch, appSecret: 'sec_test', version: 'v26.0' })
    const res = await sendInstagramDm(client, {
      accountExternalId: '17841400001',
      recipient: { comment_id: '179999' },
      text: 'Te mando el enlace',
      buttons: [{ title: 'Abrir', url: 'https://example.com' }],
      token: 'tok_abc',
    })
    expect(res).toEqual({ messageId: 'm_123' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit]
    expect(url.origin + url.pathname).toBe('https://graph.facebook.com/v26.0/17841400001/messages')
    expect(url.searchParams.get('access_token')).toBe('tok_abc')
    expect(url.searchParams.get('appsecret_proof')).toMatch(/^[0-9a-f]{64}$/)
    expect(init.method).toBe('POST')
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json')
    expect(JSON.parse(String(init.body))).toEqual({
      recipient: { comment_id: '179999' },
      message: {
        attachment: {
          type: 'template',
          payload: {
            template_type: 'button',
            text: 'Te mando el enlace',
            buttons: [{ type: 'web_url', url: 'https://example.com', title: 'Abrir' }],
          },
        },
      },
    })
  })
})

describe('verifyMetaWebhookSignature', () => {
  it('valida firma SHA-256 correcta y rechaza firmas alteradas', () => {
    const body = '{"object":"instagram"}'
    const secret = 'mi_secreto'
    const sig = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`
    expect(verifyMetaWebhookSignature(body, sig, secret)).toBe(true)
    expect(verifyMetaWebhookSignature(body + ' ', sig, secret)).toBe(false)
    expect(verifyMetaWebhookSignature(body, 'sha256=deadbeef', secret)).toBe(false)
    expect(verifyMetaWebhookSignature(body, null, secret)).toBe(false)
  })
})

describe('parseInstagramWebhookEvents', () => {
  it('extrae story_reply y story_mention e ignora ecos y DMs normales', () => {
    const payload = {
      object: 'instagram',
      entry: [
        {
          id: 'ig_acc_1',
          messaging: [
            {
              sender: { id: 'user_1' },
              recipient: { id: 'ig_acc_1' },
              timestamp: 1733184000000,
              message: {
                mid: 'mid_reply',
                text: 'info porfa',
                reply_to: { story: { id: 'story_99', url: 'https://cdn.example/s' } },
              },
            },
            {
              sender: { id: 'user_2' },
              recipient: { id: 'ig_acc_1' },
              timestamp: 1733184005,
              message: {
                mid: 'mid_mention',
                attachments: [{ type: 'story_mention', payload: { url: 'https://cdn.example/m' } }],
              },
            },
            {
              sender: { id: 'ig_acc_1' },
              recipient: { id: 'user_1' },
              timestamp: 1733184010000,
              message: {
                mid: 'mid_echo',
                is_echo: true,
                text: 'respuesta nuestra',
                reply_to: { story: { id: 'story_99' } },
              },
            },
            {
              sender: { id: 'user_3' },
              recipient: { id: 'ig_acc_1' },
              timestamp: 1733184020000,
              message: {
                mid: 'mid_normal',
                text: 'hola normal',
              },
            },
          ],
        },
      ],
    }

    const events = parseInstagramWebhookEvents(payload)
    expect(events).toHaveLength(2)
    expect(events[0]).toEqual({
      igAccountId: 'ig_acc_1',
      externalMessageId: 'mid_reply',
      senderIgsid: 'user_1',
      triggerType: 'story_reply',
      storyExternalId: 'story_99',
      text: 'info porfa',
      eventAt: new Date(1733184000000),
    })
    expect(events[1]).toEqual({
      igAccountId: 'ig_acc_1',
      externalMessageId: 'mid_mention',
      senderIgsid: 'user_2',
      triggerType: 'story_mention',
      storyExternalId: null,
      text: '',
      eventAt: new Date(1733184005 * 1000),
    })
  })
})

describe('parseInstagramWebhookComments', () => {
  it('extrae comentarios de terceros e ignora comentarios propios', () => {
    const payload = {
      object: 'instagram',
      entry: [
        {
          id: 'ig_acc_1',
          time: 1733184000,
          changes: [
            {
              field: 'comments',
              value: {
                id: 'c_100',
                text: 'verano',
                from: { id: 'u_5', username: 'ana_mx' },
                media: { id: 'post_9' },
              },
            },
            {
              field: 'comments',
              value: {
                id: 'c_101',
                text: 'respuesta nuestra',
                from: { id: 'ig_acc_1', username: 'seal' },
                media: { id: 'post_9' },
              },
            },
          ],
        },
      ],
    }
    expect(parseInstagramWebhookComments(payload)).toEqual([
      {
        igAccountId: 'ig_acc_1',
        externalCommentId: 'c_100',
        externalPostId: 'post_9',
        parentExternalId: null,
        authorName: 'ana_mx',
        text: 'verano',
        commentedAt: new Date(1733184000 * 1000),
      },
    ])
  })
})
