import { describe, expect, it } from 'vitest'
import { FORMAT_LABEL, formatsFor, suggestFormat } from './formats'

const image = { kind: 'image' as const }
const video = { kind: 'video' as const }

describe('formatos', () => {
  it('lista los formatos de cada red', () => {
    expect(formatsFor('instagram')).toEqual(['post', 'carousel', 'reel', 'story'])
    expect(FORMAT_LABEL.carousel).toBe('Carrusel')
  })
  it('sugiere el formato según los archivos', () => {
    expect(suggestFormat('instagram', [image])).toBe('post')
    expect(suggestFormat('instagram', [image, image])).toBe('carousel')
    expect(suggestFormat('facebook', [image, image])).toBe('post')
    expect(suggestFormat('instagram', [video])).toBe('reel')
    expect(suggestFormat('facebook', [video])).toBe('reel')
    expect(suggestFormat('facebook', [])).toBe('post')
  })
})
