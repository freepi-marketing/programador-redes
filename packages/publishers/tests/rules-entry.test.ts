import { describe, expect, it } from 'vitest'
import { FORMATS_BY_NETWORK, validateDraft } from '../src/rules'

describe('reglas sin dependencias de Node', () => {
  it('expone los formatos por red', () => {
    expect(FORMATS_BY_NETWORK.instagram).toEqual(['post', 'carousel', 'reel', 'story'])
    expect(FORMATS_BY_NETWORK.facebook).toEqual(['post', 'video', 'reel', 'story'])
    expect(FORMATS_BY_NETWORK.tiktok).toEqual(['video', 'photo_carousel'])
  })

  it('valida según la red', () => {
    const draft = { format: 'post' as const, caption: 'Hola', options: {}, media: [] }
    expect(validateDraft('facebook', draft)).toEqual([])
    expect(validateDraft('instagram', draft).map((i) => i.code)).toContain('media_count')
    expect(validateDraft('youtube', draft)).toEqual([{ severity: 'error', code: 'network', message: 'Todavía no se puede publicar en youtube.' }])
  })
})
