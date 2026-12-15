import { describe, expect, it } from 'vitest'
import type { Db } from '@programador/db'
import { createBrevoNotices } from './brevo-notices'

function fakeDb(campaigns: Record<string, unknown>[]) {
  const accounts = [{
    id: 'acc-1',
    brand_id: 'b-1',
    account_name: 'Freepi',
    total_contacts: 1200,
    created_at: '2026-12-10T00:00:00Z',
    brands: { name: 'Freepi' },
  }]
  return {
    from(table: string) {
      const q = {
        select: () => q,
        eq: () => q,
        in: () => q,
        order: () => q,
        limit: async () => ({ data: campaigns, error: null }),
        then(resolve: (r: unknown) => void) {
          resolve({ data: table === 'brevo_accounts' ? accounts : campaigns, error: null })
        },
      }
      return q
    },
  } as unknown as Db
}

describe('createBrevoNotices', () => {
  it('genera aviso de campaña enviada, alerta de rebotes y resumen diario a las 9:00 am CDMX', async () => {
    // 2026-12-15 09:30 America/Mexico_City = 15:30Z
    const now = () => new Date('2026-12-15T15:30:00Z')
    const db = fakeDb([
      {
        id: 'c-sent',
        brevo_account_id: 'acc-1',
        name: 'Promo Navidad',
        subject: 'Últimos lugares',
        status: 'sent',
        sent_at: '2026-12-15T14:00:00Z',
        scheduled_at: '2026-12-15T14:00:00Z',
        sent_count: 200,
        delivered_count: 185,
        unique_views: 110,
        trackable_views: 64,
        trackable_views_rate: 34.6,
        unique_clicks: 18,
        clickers: 16,
        hard_bounces: 12,
        soft_bounces: 3,
        unsubscriptions: 2,
        complaints: 0,
      },
      {
        id: 'c-queued',
        brevo_account_id: 'acc-1',
        name: 'Recordatorio Enero',
        subject: 'Prepárate',
        status: 'queued',
        sent_at: null,
        scheduled_at: '2026-12-16T16:00:00Z',
        sent_count: 0,
        delivered_count: 0,
        unique_views: 0,
        trackable_views: 0,
        trackable_views_rate: null,
        unique_clicks: 0,
        clickers: 0,
        hard_bounces: 0,
        soft_bounces: 0,
        unsubscriptions: 0,
        complaints: 0,
      },
    ])
    const list = await createBrevoNotices({ db, siteUrl: 'https://panel.test', now })()
    expect(list.map((n) => n.kind)).toEqual(['brevo_sent', 'brevo_alert', 'brevo_daily'])
    const daily = list.find((n) => n.kind === 'brevo_daily')!
    expect(daily.threshold).toBe(20261215)
    expect(daily.text).toContain('Recordatorio Enero')
    expect(daily.text).toContain('64 ap. reales (34.6%)')
    expect(daily.text).toContain('18 clics')
  })

  it('antes de las 9:00 am CDMX no manda el resumen diario', async () => {
    // 08:30 America/Mexico_City = 14:30Z
    const now = () => new Date('2026-12-15T14:30:00Z')
    const list = await createBrevoNotices({ db: fakeDb([]), now })()
    expect(list.some((n) => n.kind === 'brevo_daily')).toBe(false)
  })
})
