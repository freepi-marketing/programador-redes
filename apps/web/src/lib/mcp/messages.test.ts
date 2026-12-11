import { describe, expect, it } from 'vitest'
import { formatDmConfirmation, formatDmConversations, formatDmThread } from './messages'

describe('MCP messages formatting', () => {
  const now = Date.parse('2026-12-11T18:00:00Z')
  const conv = {
    id: 'c-1',
    social_account_id: 'acc-1',
    brand_id: 'b-1',
    network: 'instagram' as const,
    participant_id: '17841400123456',
    participant_name: '@ana.lopez',
    status: 'new' as const,
    last_message_at: '2026-12-11T16:00:00Z',
    last_inbound_at: '2026-12-11T16:00:00Z',
    last_message_preview: 'Hola, ¿cuánto cuesta el viaje a Dublín?',
    unread_count: 1,
  }

  it('lista conversaciones en formato compacto con ventana de 24 h', () => {
    const text = formatDmConversations({
      conversations: [conv],
      brands: new Map([['b-1', 'SEAL Internacional']]),
      accounts: new Map([['acc-1', '@seal.internacional']]),
      status: 'nuevos',
      now,
    })
    expect(text).toContain('[c-1] @ana.lopez')
    expect(text).toContain('Instagram (@seal.internacional)')
    expect(text).toContain('22h ventana')
    expect(text).toContain('¿cuánto cuesta el viaje a Dublín?')
  })

  it('formatea el hilo y la confirmación', () => {
    const thread = formatDmThread({
      conv,
      messages: [
        { id: 'm1', conversation_id: 'c-1', direction: 'inbound', text: 'Hola!', attachment_type: null, sent_at: '2026-12-11T16:00:00Z' },
        { id: 'm2', conversation_id: 'c-1', direction: 'outbound', text: '¡Hola Ana!', attachment_type: null, sent_at: '2026-12-11T16:05:00Z' },
      ],
      brand: 'SEAL Internacional',
      account: '@seal.internacional',
      now,
    })
    expect(thread).toContain('@ana.lopez: Hola!')
    expect(thread).toContain('Marca: ¡Hola Ana!')

    const conf = formatDmConfirmation({
      confirmationId: 'conf-1',
      brand: 'SEAL Internacional',
      network: 'instagram',
      account: '@seal.internacional',
      participant: '@ana.lopez',
      replyText: 'Te mando los detalles',
    })
    expect(conf).toContain('Confirmación: conf-1')
    expect(conf).toContain('Te mando los detalles')
  })
})
