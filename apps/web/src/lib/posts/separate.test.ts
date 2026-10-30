import { describe, expect, it } from 'vitest'
import { separateTimes, separateType } from './separate'

describe('separateType', () => {
  it('imagen o reel según el archivo; respeta story y video', () => {
    expect(separateType('image', 'carrusel')).toBe('imagen')
    expect(separateType('video', 'carrusel')).toBe('reel')
    expect(separateType('video', 'video')).toBe('video')
    expect(separateType('image', 'video')).toBe('imagen')
    expect(separateType('image', 'story')).toBe('story')
  })
})

describe('separateTimes', () => {
  it('reparte las horas y cruza de día', () => {
    expect(separateTimes('2026-10-30T22:00', 3, 2)).toEqual(['2026-10-30T22:00', '2026-10-31T00:00', '2026-10-31T02:00'])
    expect(separateTimes('2026-10-30T10:00', 2, 0)).toEqual(['2026-10-30T10:00', '2026-10-30T10:00'])
  })
  it('sin fecha no inventa horas', () => {
    expect(separateTimes('', 2, 2)).toEqual(['', ''])
  })
})
