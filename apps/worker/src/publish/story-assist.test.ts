import { describe, expect, it, vi } from 'vitest'
import { TelegramError } from '../notify/telegram'
import { deliverStoryAssist } from './story-assist'

const baseInput = {
  format: 'story' as const,
  caption: '',
  options: {
    storyAssist: {
      enabled: true,
      sticker: 'link' as const,
      linkUrl: 'https://freeleads.io/guia',
      note: 'Poner el sticker arriba del botón',
    },
  },
  media: [
    {
      kind: 'image' as const,
      mime: 'image/jpeg',
      width: 1080,
      height: 1920,
      durationSec: null,
      sizeBytes: 450_000,
      videoCodec: null,
      url: 'https://r2.example/story.jpg',
    },
  ],
}

describe('deliverStoryAssist', () => {
  it('devuelve null si no es historia asistida', async () => {
    const res = await deliverStoryAssist(
      { telegram: null, siteUrl: 'https://p.test', brandName: 'Freeleads', accountName: '@freeleads', network: 'instagram', postId: 'p1' },
      { ...baseInput, options: {} },
    )
    expect(res).toBeNull()
  })

  it('envía imagen directa con sendMedia y marca done sin externalId', async () => {
    const sendMedia = vi.fn().mockResolvedValue(undefined)
    const send = vi.fn().mockResolvedValue(undefined)
    const res = await deliverStoryAssist(
      {
        telegram: { send, sendMedia, paused: () => false },
        siteUrl: 'https://p.test',
        brandName: 'Freeleads',
        accountName: '@freeleads',
        network: 'instagram',
        postId: 'p1',
      },
      baseInput,
    )
    expect(res).toEqual({ kind: 'done', externalId: null, permalink: null })
    expect(sendMedia).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'image',
      url: 'https://r2.example/story.jpg',
      caption: expect.stringContaining('https://freeleads.io/guia'),
    }))
    expect(send).not.toHaveBeenCalled()
  })

  it('hace fallback a mensaje con enlace de descarga si sendMedia rechaza el archivo', async () => {
    const sendMedia = vi.fn().mockRejectedValue(new TelegramError('file too big', 'bad_message'))
    const send = vi.fn().mockResolvedValue(undefined)
    const res = await deliverStoryAssist(
      {
        telegram: { send, sendMedia, paused: () => false },
        siteUrl: 'https://p.test',
        brandName: 'SEAL',
        accountName: '@seal',
        network: 'instagram',
        postId: 'p2',
      },
      baseInput,
    )
    expect(res).toEqual({ kind: 'done', externalId: null, permalink: null })
    expect(send).toHaveBeenCalledWith(expect.stringContaining('https://r2.example/story.jpg'))
  })

  it('reintenta si Telegram está en pausa o devuelve error temporal', async () => {
    const sendMedia = vi.fn().mockRejectedValue(new TelegramError('429', 'retry'))
    const res = await deliverStoryAssist(
      {
        telegram: { send: vi.fn(), sendMedia, paused: () => false },
        siteUrl: 'https://p.test',
        brandName: 'SEAL',
        accountName: '@seal',
        network: 'instagram',
        postId: 'p3',
      },
      baseInput,
    )
    expect(res).toMatchObject({ kind: 'error', category: 'transient' })
  })
})
