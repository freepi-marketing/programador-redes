import { describe, expect, it } from 'vitest'
import { BOARD_COLUMNS, columnOf, groupBoardItems, isBoardEmpty, sortBoardItems, statusesOf } from './board'
import type { TargetStatus } from './status'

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
    expect(columnOf('removing')).toBe('published')
    expect(columnOf('removed')).toBeNull()
  })
  it('los estados de cada columna son el inverso de columnOf y no se repiten', () => {
    const all = BOARD_COLUMNS.flatMap((c) => statusesOf(c.id))
    expect(new Set(all).size).toBe(all.length)
    expect(all).toHaveLength(10)
    expect(all).not.toContain('removed')
    expect(statusesOf('published').sort()).toEqual(['published', 'removing'])
    for (const c of BOARD_COLUMNS) for (const s of statusesOf(c.id)) expect(columnOf(s)).toBe(c.id)
    expect(statusesOf('scheduled').sort()).toEqual(['publishing', 'scheduled'])
  })
  it('ordena por estado y fecha; lo publicado de lo más reciente a lo más viejo', () => {
    const item = (status: TargetStatus, scheduledAt: string | null, publishedAt: string | null = null) => ({ status, scheduledAt, publishedAt })
    const sorted = sortBoardItems([
      item('expired', '2026-10-02'),
      item('needs_review', '2026-10-05'),
      item('failed', null),
      item('failed', '2026-10-01'),
    ])
    expect(sorted.map((i) => `${i.status}:${i.scheduledAt}`)).toEqual(['needs_review:2026-10-05', 'failed:null', 'failed:2026-10-01', 'expired:2026-10-02'])
    const published = sortBoardItems([item('published', null, '2026-10-01'), item('published', null, '2026-10-03')])
    expect(published.map((i) => i.publishedAt)).toEqual(['2026-10-03', '2026-10-01'])
  })
  it('vacío solo si todas las columnas tienen total cero', () => {
    const board = { draft: { total: 0 }, approval: { total: 0 }, scheduled: { total: 0 }, problems: { total: 0 }, published: { total: 0 } }
    expect(isBoardEmpty(board)).toBe(true)
    expect(isBoardEmpty({ ...board, published: { total: 1 } })).toBe(false)
  })
  it('agrupa canales de la misma publicación con igual texto y separa si cambia el texto o la publicación', () => {
    const groups = groupBoardItems([
      { targetId: 't1', postId: 'p1', caption: 'Hola mundo', thumbUrl: null },
      { targetId: 't2', postId: 'p1', caption: 'Hola mundo', thumbUrl: 'https://img/1.jpg' },
      { targetId: 't3', postId: 'p1', caption: 'Texto distinto para TikTok', thumbUrl: null },
      { targetId: 't4', postId: 'p2', caption: 'Hola mundo', thumbUrl: null },
    ])
    expect(groups).toHaveLength(3)
    expect(groups[0]?.targets.map((t) => t.targetId)).toEqual(['t1', 't2'])
    expect(groups[0]?.thumbUrl).toBe('https://img/1.jpg')
    expect(groups[1]?.targets.map((t) => t.targetId)).toEqual(['t3'])
    expect(groups[2]?.targets.map((t) => t.targetId)).toEqual(['t4'])
  })
})
