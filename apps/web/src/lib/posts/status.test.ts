import { describe, expect, it } from 'vitest'
import { isEditable, needsAttention, schedulesOnMove, STATUS_LABEL } from './status'

describe('estados', () => {
  it('etiquetas en español', () => {
    expect(STATUS_LABEL.needs_review).toBe('Revisar')
    expect(STATUS_LABEL.pending_approval).toBe('Por aprobar')
  })
  it('una publicación es editable si ningún destino está en curso, publicado, en revisión o comprometido', () => {
    expect(isEditable([{ status: 'draft', committed_at: null }, { status: 'failed', committed_at: null }])).toBe(true)
    expect(isEditable([{ status: 'scheduled', committed_at: null }])).toBe(true)
    expect(isEditable([{ status: 'published', committed_at: 'x' }])).toBe(false)
    expect(isEditable([{ status: 'scheduled', committed_at: '2026-10-25T00:00:00Z' }])).toBe(false)
    expect(isEditable([{ status: 'needs_review', committed_at: 'x' }])).toBe(false)
  })
  it('lo que necesita a una persona', () => {
    expect(['needs_review', 'failed', 'expired', 'paused', 'pending_approval'].every(needsAttention)).toBe(true)
    expect(needsAttention('scheduled')).toBe(false)
  })
  it('mover en el calendario reprograma lo programado, vencido o fallido, pero no los borradores ni lo pausado', () => {
    expect(schedulesOnMove([{ status: 'scheduled' }])).toBe(true)
    expect(schedulesOnMove([{ status: 'pending_approval' }])).toBe(true)
    expect(schedulesOnMove([{ status: 'expired' }, { status: 'expired' }])).toBe(true)
    expect(schedulesOnMove([{ status: 'failed' }])).toBe(true)
    expect(schedulesOnMove([{ status: 'draft' }])).toBe(false)
    expect(schedulesOnMove([{ status: 'paused' }])).toBe(false)
  })
})
