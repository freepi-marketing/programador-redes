import { describe, expect, it } from 'vitest'
import { normalizeOverride, validatePost, type EditorMediaMeta } from './validate'

const jpg: EditorMediaMeta = { id: 'm1', ready: true, kind: 'image', mime: 'image/jpeg', width: 1080, height: 1350, durationSec: null, sizeBytes: 1000, videoCodec: null }

describe('validatePost', () => {
  it('valida cada destino con las reglas de su red y el texto que le toca', () => {
    const result = validatePost({
      caption: 'Hola',
      media: [jpg],
      targets: [
        { accountId: 'ig', network: 'instagram', format: 'post', captionOverride: '' },
        { accountId: 'fb', network: 'facebook', format: 'post', captionOverride: 'a'.repeat(63207) },
      ],
    })
    expect(result.ig.filter((i) => i.severity === 'error')).toEqual([])
    expect(result.fb.map((i) => i.code)).toContain('caption_length')
  })

  it('un archivo sin procesar es un error para todos los destinos', () => {
    const result = validatePost({
      caption: 'Hola',
      media: [{ ...jpg, ready: false }],
      targets: [{ accountId: 'ig', network: 'instagram', format: 'post', captionOverride: '' }],
    })
    expect(result.ig.map((i) => i.code)).toContain('media_not_ready')
  })

  it('sin destinos no hay nada que validar', () => {
    expect(validatePost({ caption: '', media: [], targets: [] })).toEqual({})
  })

  it('un texto propio vacío o de puros espacios cuenta como "usar el texto base"', () => {
    expect(normalizeOverride('   \n ')).toBe('')
    expect(normalizeOverride('')).toBe('')
    expect(normalizeOverride(' Hola ')).toBe(' Hola ')
  })
})
