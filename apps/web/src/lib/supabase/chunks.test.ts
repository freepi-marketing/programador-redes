import { describe, expect, it } from 'vitest'
import { chunks } from './chunks'

describe('chunks', () => {
  it('parte en grupos del tamaño dado y conserva el orden', () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(chunks([], 2)).toEqual([])
  })
})
