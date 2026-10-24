import { describe, expect, it } from 'vitest'
import { PART_SIZE, partCount } from '../src/parts'

describe('partCount', () => {
  it('usa al menos una parte', () => {
    expect(partCount(1)).toBe(1)
    expect(partCount(PART_SIZE)).toBe(1)
  })
  it('agrega una parte por cada 16 MB', () => {
    expect(PART_SIZE).toBe(16 * 1024 * 1024)
    expect(partCount(PART_SIZE + 1)).toBe(2)
    expect(partCount(1024 ** 3)).toBe(64)
  })
})
