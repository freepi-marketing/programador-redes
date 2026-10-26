import { describe, expect, it } from 'vitest'
import { canPublish, formatFor, suggestType, typeFromFormats, typesFor } from './content-type'

describe('tipo de contenido', () => {
  it('traduce el tipo al formato de cada red', () => {
    expect(formatFor('instagram', 'carrusel')).toBe('carousel')
    expect(formatFor('facebook', 'carrusel')).toBe('post')
    expect(formatFor('facebook', 'video')).toBe('video')
    expect(formatFor('instagram', 'video')).toBeNull()
    expect(formatFor('instagram', 'imagen')).toBe('post')
  })
  it('ofrece Video solo si hay Facebook', () => {
    expect(typesFor(['instagram'])).toEqual(['imagen', 'carrusel', 'story', 'reel'])
    expect(typesFor(['instagram', 'facebook'])).toEqual(['imagen', 'carrusel', 'story', 'reel', 'video'])
  })
  it('sugiere según los archivos', () => {
    expect(suggestType([])).toBe('imagen')
    expect(suggestType([{ kind: 'video' }])).toBe('reel')
    expect(suggestType([{ kind: 'image' }, { kind: 'image' }])).toBe('carrusel')
  })
  it('recupera el tipo de una publicación guardada', () => {
    expect(typeFromFormats(['carousel'], 3)).toBe('carrusel')
    expect(typeFromFormats(['post'], 3)).toBe('carrusel')
    expect(typeFromFormats(['post'], 1)).toBe('imagen')
    expect(typeFromFormats(['reel'], 1)).toBe('reel')
    expect(typeFromFormats([], 0)).toBeNull()
  })
  it('por ahora solo se publica en Instagram y Facebook', () => {
    expect(canPublish('instagram')).toBe(true)
    expect(canPublish('facebook')).toBe(true)
    expect(canPublish('tiktok')).toBe(false)
  })
})
