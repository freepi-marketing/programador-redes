import { describe, expect, it } from 'vitest'
import { timelineRange, topPercent } from './timeline'

describe('timelineRange', () => {
  it('7:00 a 22:00 por defecto y se amplía por hora completa', () => {
    expect(timelineRange([])).toEqual({ startMin: 420, endMin: 1320 })
    expect(timelineRange([9 * 60, 13 * 60])).toEqual({ startMin: 420, endMin: 1320 })
    expect(timelineRange([6 * 60 + 30, 23 * 60 + 10])).toEqual({ startMin: 360, endMin: 1440 })
  })
})

describe('topPercent', () => {
  it('posición proporcional, limitada a 0–100', () => {
    const r = { startMin: 420, endMin: 1320 }
    expect(topPercent(420, r)).toBe(0)
    expect(topPercent(870, r)).toBe(50)
    expect(topPercent(100, r)).toBe(0)
    expect(topPercent(1400, r)).toBe(100)
  })
})
