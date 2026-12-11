import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import type { Pauta } from './calc'
import { buildQuarterlyReportPdf } from './report-pdf'

function pauta(over: Partial<Pauta> = {}): Pauta {
  return {
    id: 'p1',
    brandId: 'b1',
    client: 'Seal Servicios Internacionales',
    color: '#ff0066',
    name: 'SEAL - VISAS - NOV',
    platform: 'meta',
    internal: false,
    price: 2000,
    commissionPct: null,
    budget: null,
    startsOn: '2025-11-24',
    endsOn: '2025-11-30',
    manualCost: null,
    cancelled: false,
    paid: true,
    paidOn: '2025-11-24',
    imported: false,
    cost: 1098.05,
    currency: 'MXN',
    campaigns: 1,
    running: false,
    createdAt: '2025-11-24T00:00:00Z',
    ...over,
  }
}

describe('buildQuarterlyReportPdf', () => {
  it('genera un PDF válido en Carta horizontal con clientes e internas vacías', async () => {
    const bytes = await buildQuarterlyReportPdf({
      from: '2025-12-01',
      to: '2026-02-28',
      rows: [
        pauta({ id: '1', name: 'SEAL - VISAS - NOV', cost: 1098.05 }),
        pauta({ id: '2', name: 'SEAL VISAS DIC', startsOn: '2025-12-16', endsOn: '2025-12-20', cost: 1340.85 }),
        pauta({ id: '3', name: 'SEAL - VISAS - ENERO - 2026 🚀', startsOn: '2026-01-22', endsOn: '2026-01-27', cost: 1210.49 }),
      ],
    })
    expect(Buffer.from(bytes.slice(0, 5)).toString('ascii')).toBe('%PDF-')
    const doc = await PDFDocument.load(bytes)
    expect(doc.getPageCount()).toBe(1)
    const { width, height } = doc.getPage(0).getSize()
    expect(width).toBe(792)
    expect(height).toBe(612)
  })

  it('pagina automáticamente cuando hay muchas campañas', async () => {
    const many = Array.from({ length: 28 }, (_, i) =>
      pauta({ id: `p${i}`, name: `Campaña ${i + 1}`, cost: 500 + i * 10 }),
    )
    const bytes = await buildQuarterlyReportPdf({ from: '2026-01-01', to: '2026-03-31', rows: many })
    const doc = await PDFDocument.load(bytes)
    expect(doc.getPageCount()).toBeGreaterThan(1)
  })
})
