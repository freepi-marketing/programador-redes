import { describe, expect, it } from 'vitest'
import { formatBytes, formatDuration } from './format'

describe('formatBytes', () => {
  it('usa KB, MB y GB', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2 KB')
    expect(formatBytes(15.5 * 1024 * 1024)).toBe('15.5 MB')
    expect(formatBytes(1024 ** 3)).toBe('1 GB')
  })
})

describe('formatDuration', () => {
  it('muestra m:ss', () => {
    expect(formatDuration(7.4)).toBe('0:07')
    expect(formatDuration(95)).toBe('1:35')
  })
})
