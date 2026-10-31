import { describe, expect, it } from 'vitest'
import { isEditable, needsAttention, schedulesOnMove, STATUS_LABEL, STATUS_TONE, guardLostResponse, LOST_RESPONSE, needsApproval } from './status'

describe('estados', () => {
  it('cada estado tiene un tono del sistema de diseño', () => {
    expect(STATUS_TONE.scheduled).toBe('info')
    expect(STATUS_TONE.pending_approval).toBe('primary')
    expect(STATUS_TONE.publishing).toBe('active')
    expect(STATUS_TONE.published).toBe('success')
    expect(STATUS_TONE.failed).toBe('danger')
    expect(STATUS_TONE.needs_review).toBe('danger')
    expect(STATUS_TONE.expired).toBe('danger')
    expect(STATUS_TONE.draft).toBe('neutral')
    expect(STATUS_TONE.paused).toBe('neutral')
  })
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

describe('needsApproval', () => {
  it('solo lo de Claude en una marca sin auto-aprobar', () => {
    expect(needsApproval('claude', false)).toBe(true)
    expect(needsApproval('claude', null)).toBe(true)
    expect(needsApproval('claude', true)).toBe(false)
    expect(needsApproval('panel', false)).toBe(false)
    expect(needsApproval(undefined, undefined)).toBe(false)
  })
})

describe('guardLostResponse', () => {
  it('deja pasar la respuesta y convierte un fallo en aviso de duda', async () => {
    expect(await guardLostResponse(async () => ({ ok: true }))).toEqual({ ok: true })
    expect(await guardLostResponse(async () => { throw new Error('red') })).toEqual({ ok: false, lost: true, error: LOST_RESPONSE })
    expect(LOST_RESPONSE).toMatch(/revisa el calendario antes de reintentar/)
  })
})
