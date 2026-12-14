import { describe, expect, it } from 'vitest'
import { parseMetaDirectMessages } from '../../src/meta/dm'

describe('parseMetaDirectMessages', () => {
  it('extrae mensajes entrantes y ecos salientes de Instagram DM', () => {
    const msgs = parseMetaDirectMessages({
      object: 'instagram',
      entry: [{
        id: 'ig-acc-1',
        messaging: [
          {
            sender: { id: 'user-123' },
            recipient: { id: 'ig-acc-1' },
            timestamp: 1765400000000,
            message: { mid: 'm-in', text: 'Hola, info porfa' },
          },
          {
            sender: { id: 'ig-acc-1' },
            recipient: { id: 'user-123' },
            timestamp: 1765400005000,
            message: { mid: 'm-out', text: '¡Claro! Te comparto', is_echo: true },
          },
        ],
      }],
    })
    expect(msgs).toHaveLength(2)
    expect(msgs[0]).toMatchObject({ network: 'instagram', accountExternalId: 'ig-acc-1', participantId: 'user-123', direction: 'inbound', text: 'Hola, info porfa' })
    expect(msgs[1]).toMatchObject({ network: 'instagram', accountExternalId: 'ig-acc-1', participantId: 'user-123', direction: 'outbound', text: '¡Claro! Te comparto' })
  })

  it('extrae mensajes de Facebook Messenger (object: page) con adjuntos', () => {
    const msgs = parseMetaDirectMessages({
      object: 'page',
      entry: [{
        id: 'page-99',
        messaging: [
          {
            sender: { id: 'psid-7' },
            recipient: { id: 'page-99' },
            timestamp: 1765400010000,
            message: { mid: 'fb-1', attachments: [{ type: 'image' }] },
          },
        ],
      }],
    })
    expect(msgs).toEqual([
      expect.objectContaining({
        network: 'facebook',
        accountExternalId: 'page-99',
        participantId: 'psid-7',
        externalMessageId: 'fb-1',
        direction: 'inbound',
        attachmentType: 'image',
      }),
    ])
  })

  it('extrae texto y botones cuando el eco es una plantilla (Button Template)', () => {
    const msgs = parseMetaDirectMessages({
      object: 'instagram',
      entry: [{
        id: 'ig-acc-1',
        messaging: [
          {
            sender: { id: 'ig-acc-1' },
            recipient: { id: 'user-9' },
            timestamp: 1765400020000,
            message: {
              mid: 'm-tpl',
              is_echo: true,
              attachments: [{
                type: 'template',
                payload: {
                  text: '¡Hola! Aquí tienes la info de Dublín',
                  buttons: [{ title: '¡Inscríbete aquí!' }],
                },
              }],
            },
          },
        ],
      }],
    })
    expect(msgs[0]?.text).toBe('¡Hola! Aquí tienes la info de Dublín\n[¡Inscríbete aquí!]')
  })
})
