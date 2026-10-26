import { describe, expect, it } from 'vitest'
import { feedAspect, IG_CAPTION, truncateCaption } from './preview'

describe('vista previa', () => {
  it('corta el texto en líneas y caracteres como Instagram', () => {
    expect(truncateCaption('hola', IG_CAPTION)).toEqual({ text: 'hola', truncated: false })
    expect(truncateCaption('uno\ndos\ntres', IG_CAPTION)).toEqual({ text: 'uno\ndos', truncated: true })
    const long = 'a'.repeat(200)
    expect(truncateCaption(long, IG_CAPTION)).toEqual({ text: 'a'.repeat(125), truncated: true })
  })
  it('la proporción del feed queda entre 3:4 y 1.91:1', () => {
    expect(feedAspect(2160, 2880)).toBe('750 / 1000')
    expect(feedAspect(1080, 1920)).toBe('750 / 1000')
    expect(feedAspect(3000, 1000)).toBe('1910 / 1000')
    expect(feedAspect(1080, 1080)).toBe('1000 / 1000')
    expect(feedAspect(0, 0)).toBe('4 / 5')
  })
})
