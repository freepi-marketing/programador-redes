import { describe, expect, it } from 'vitest'
import { BOARD_COLUMNS, columnOf } from './board'

describe('tablero de Pendientes', () => {
  it('cinco columnas en orden', () => {
    expect(BOARD_COLUMNS.map((c) => c.id)).toEqual(['draft', 'approval', 'scheduled', 'problems', 'published'])
  })
  it('cada estado cae en su columna', () => {
    expect(columnOf('draft')).toBe('draft')
    expect(columnOf('pending_approval')).toBe('approval')
    expect(columnOf('scheduled')).toBe('scheduled')
    expect(columnOf('publishing')).toBe('scheduled')
    for (const s of ['failed', 'expired', 'paused', 'needs_review'] as const) expect(columnOf(s)).toBe('problems')
    expect(columnOf('published')).toBe('published')
  })
})
