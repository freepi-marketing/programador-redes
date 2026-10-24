import { describe, expect, it } from 'vitest'
import { thumbnailPathFor } from './paths'

describe('thumbnailPathFor', () => {
  it('usa el prefijo thumbs/ con el id del asset', () => {
    expect(thumbnailPathFor('abc-123')).toBe('thumbs/abc-123.jpg')
  })

  it('nunca coincide con una ruta de subida de la web', () => {
    // Las subidas son <brandId>/<assetId>/<nombre>: siempre 3 segmentos.
    const upload = 'brand-1/abc-123/thumb.jpg'
    expect(thumbnailPathFor('abc-123')).not.toBe(upload)
    expect(thumbnailPathFor('abc-123').split('/')).toHaveLength(2)
    expect(upload.split('/')).toHaveLength(3)
  })
})
