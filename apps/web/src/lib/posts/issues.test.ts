import { describe, expect, it } from 'vitest'
import { groupIssues } from './issues'

describe('avisos agrupados', () => {
  it('junta los avisos iguales y los cuenta, con los errores primero', () => {
    const ratio = { severity: 'error' as const, code: 'image_ratio', message: 'Proporción' }
    const warn = { severity: 'warning' as const, code: 'carousel_ratio', message: 'Recorte' }
    expect(groupIssues([warn, ratio, ratio, ratio])).toEqual([
      { ...ratio, count: 3 },
      { ...warn, count: 1 },
    ])
  })
  it('lista vacía sin avisos', () => expect(groupIssues([])).toEqual([]))
})
