import { describe, expect, it } from 'vitest'
import { formatEmailStats } from './email'

describe('formatEmailStats', () => {
  it('returns empty message when no accounts connected', () => {
    const out = formatEmailStats({ days: 30, accounts: [], scheduled: [], sent: [] })
    expect(out).toContain('No hay cuentas de Brevo conectadas')
  })

  it('formats scheduled and sent campaigns with real opens (sin Apple MPP) and bounce alert', () => {
    const out = formatEmailStats({
      days: 30,
      accounts: [
        {
          brand_id: 'b1',
          brand_name: 'Freepi',
          account_name: 'Freepi Marketing',
          status: 'active',
          total_contacts: 2500,
          last_synced_at: '2026-12-15T14:00:00.000Z',
        },
      ],
      scheduled: [
        {
          brand_name: 'Freepi',
          name: 'Promo Navidad',
          subject: 'Descuento especial',
          status: 'queued',
          scheduled_at: '2026-12-16T15:00:00.000Z',
          sent_at: null,
          sent_count: 0,
          delivered_count: 0,
          trackable_views: 0,
          trackable_views_rate: null,
          unique_clicks: 0,
          clickers: 0,
          hard_bounces: 0,
          soft_bounces: 0,
          unsubscriptions: 0,
          complaints: 0,
        },
      ],
      sent: [
        {
          brand_name: 'Freepi',
          name: 'Newsletter Dic',
          subject: 'Novedades',
          status: 'sent',
          scheduled_at: null,
          sent_at: '2026-12-14T16:00:00.000Z',
          sent_count: 1000,
          delivered_count: 940,
          trackable_views: 310,
          trackable_views_rate: 33.0,
          unique_clicks: 45,
          clickers: 42,
          hard_bounces: 40,
          soft_bounces: 20,
          unsubscriptions: 3,
          complaints: 1,
        },
      ],
    })

    expect(out).toContain('Freepi: Freepi Marketing (activa, 2,500 contactos)')
    expect(out).toContain('Campañas programadas (1):')
    expect(out).toContain('Promo Navidad')
    expect(out).toContain('aperturas reales sin Apple MPP')
    expect(out).toContain('310 ap. reales (33.0%)')
    expect(out).toContain('45 clics')
    expect(out).toContain('rebotes altos')
    expect(out).toContain('1 spam')
  })
})
