import { describe, expect, it } from 'vitest'
import { duePautas, type PautaToSync } from './sync-pauta-spend'

// 12:00 en Ciudad de México.
const now = new Date('2026-11-15T18:00:00Z')
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString()
const pauta = (id: string, extra: Partial<PautaToSync> = {}): PautaToSync => ({ id, starts_on: '2026-11-01', ends_on: null, spend_synced_at: null, ...extra })

describe('pautas por leer', () => {
  it('las nunca leídas siempre; las abiertas cada hora; las cerradas ya no', () => {
    const list = [
      pauta('nueva'),
      pauta('abierta-reciente', { spend_synced_at: ago(0.5) }),
      pauta('abierta-vieja', { spend_synced_at: ago(2) }),
      pauta('cerrada', { ends_on: '2026-11-05', spend_synced_at: ago(48) }),
      pauta('recien-cerrada', { ends_on: '2026-11-13', spend_synced_at: ago(2) }),
      pauta('futura', { starts_on: '2026-11-20' }),
    ]
    expect(duePautas(list, now).map((p) => p.id)).toEqual(['nueva', 'abierta-vieja', 'recien-cerrada'])
  })
  it('respeta el límite, lo más atrasado primero', () => {
    const list = [pauta('a', { spend_synced_at: ago(3) }), pauta('b'), pauta('c', { spend_synced_at: ago(5) })]
    expect(duePautas(list, now, 2).map((p) => p.id)).toEqual(['b', 'c'])
  })
})
