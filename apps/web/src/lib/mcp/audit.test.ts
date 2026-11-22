import { describe, expect, it } from 'vitest'
import { sanitizeArgs } from './audit'

describe('sanitizeArgs', () => {
  it('deja los enlaces sin query y recorta textos largos', () => {
    expect(sanitizeArgs({ url: 'https://drive.google.com/file/d/abc/view?usp=sharing&token=x', caption: 'a'.repeat(600), n: 1 })).toEqual({
      url: 'https://drive.google.com/file/d/abc/view',
      caption: `${'a'.repeat(500)}…`,
      n: 1,
    })
  })
})
