import { describe, expect, it } from 'vitest'
import { packWeekSpans } from './spans'

const WEEK = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']

describe('packWeekSpans', () => {
  it('crea un solo segmento continuo del martes al viernes', () => {
    const lanes = packWeekSpans(WEEK, [
      { id: 'ad-1', startsOn: '2026-12-22', endsOn: '2026-12-25' },
    ])
    expect(lanes).toHaveLength(1)
    expect(lanes[0]).toEqual([
      {
        item: { id: 'ad-1', startsOn: '2026-12-22', endsOn: '2026-12-25' },
        startCol: 1,
        spanCols: 4,
        startsHere: true,
        endsHere: true,
      },
    ])
  })

  it('recorta a la semana actual e indica continuación en bordes', () => {
    const lanes = packWeekSpans(WEEK, [
      { id: 'ad-cross', startsOn: '2026-12-18', endsOn: '2026-12-30' },
    ])
    expect(lanes[0][0]).toMatchObject({
      startCol: 0,
      spanCols: 7,
      startsHere: false,
      endsHere: false,
    })
  })

  it('empaca ítems sin traslape en el mismo carril y apila los traslapados', () => {
    const lanes = packWeekSpans(WEEK, [
      { id: 'a', startsOn: '2026-12-21', endsOn: '2026-12-23' },
      { id: 'b', startsOn: '2026-12-24', endsOn: '2026-12-26' },
      { id: 'c', startsOn: '2026-12-22', endsOn: '2026-12-25' },
    ])
    expect(lanes).toHaveLength(2)
    expect(lanes[0].map((s) => s.item.id)).toEqual(['a', 'b'])
    expect(lanes[1].map((s) => s.item.id)).toEqual(['c'])
  })

  it('extiende anuncios activos sin fecha de fin hasta el final de la semana', () => {
    const lanes = packWeekSpans(WEEK, [
      { id: 'ongoing', startsOn: '2026-12-23', endsOn: null, ongoing: true },
      { id: 'single', startsOn: '2026-12-21', endsOn: null, ongoing: false },
    ])
    expect(lanes).toHaveLength(1)
    expect(lanes[0]).toEqual([
      expect.objectContaining({ item: expect.objectContaining({ id: 'single' }), startCol: 0, spanCols: 1, startsHere: true, endsHere: true }),
      expect.objectContaining({ item: expect.objectContaining({ id: 'ongoing' }), startCol: 2, spanCols: 5, startsHere: true, endsHere: false }),
    ])
  })
})
