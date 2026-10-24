import { describe, expect, it } from 'vitest'
import { MAX_PROBE_ATTEMPTS, probeRetryDelaySec } from './retry'

describe('probeRetryDelaySec', () => {
  it('espera 1, 5, 15 y 60 minutos', () => {
    expect([1, 2, 3, 4, 5].map(probeRetryDelaySec)).toEqual([60, 300, 900, 3600, 3600])
  })
  it('se rinde en el quinto intento', () => {
    expect(MAX_PROBE_ATTEMPTS).toBe(5)
  })
})
