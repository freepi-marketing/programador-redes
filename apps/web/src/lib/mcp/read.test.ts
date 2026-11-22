import { describe, expect, it } from 'vitest'
import { permalinkKey } from './read'

describe('permalinkKey', () => {
  it('normaliza el enlace para emparejar destino y estadística', () => {
    expect(permalinkKey('https://www.facebook.com/reel/3905393409614638/')).toBe('www.facebook.com/reel/3905393409614638')
    expect(permalinkKey('https://facebook.com/reel/3905393409614638?s=1#x')).toBe('facebook.com/reel/3905393409614638')
    expect(permalinkKey(null)).toBeNull()
    expect(permalinkKey('no es url')).toBeNull()
  })
})
