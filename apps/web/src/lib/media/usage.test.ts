import { describe, expect, it } from 'vitest'
import { usageLevel } from './usage'

const GB = 1024 ** 3

describe('usageLevel', () => {
  it('normal, aviso desde 8 GB y costo arriba de 10 GB', () => {
    expect(usageLevel(2 * GB)).toMatchObject({ tone: 'success', percent: 20 })
    expect(usageLevel(8 * GB)).toMatchObject({ tone: 'active', percent: 80 })
    const over = usageLevel(30 * GB)
    expect(over).toMatchObject({ tone: 'danger', percent: 100 })
    expect(over.note).toContain('0.30 USD')
  })
})
