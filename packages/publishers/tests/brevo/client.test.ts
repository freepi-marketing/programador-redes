import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { BREVO_API, BrevoError, createBrevoClient } from '../../src/brevo/client'
import { server, useMsw } from '../msw'

useMsw()

describe('createBrevoClient', () => {
  const client = createBrevoClient('xkeysib-test-123')

  it('valida la cuenta y lee nombre, correo y plan', async () => {
    let sentKey = ''
    server.use(http.get(`${BREVO_API}/account`, ({ request }) => {
      sentKey = request.headers.get('api-key') ?? ''
      return HttpResponse.json({ companyName: 'Freepi', email: 'hola@freepi.io', plan: [{ type: 'starter' }] })
    }))
    expect(await client.getAccount()).toEqual({ companyName: 'Freepi', email: 'hola@freepi.io', planType: 'starter' })
    expect(sentKey).toBe('xkeysib-test-123')
  })

  it('lee campañas con métricas reales sin Apple MPP (trackableViews) y clics únicos', async () => {
    server.use(http.get(`${BREVO_API}/emailCampaigns`, () => HttpResponse.json({
      campaigns: [{
        id: 42,
        name: 'Newsletter Dic',
        subject: 'Novedades de diciembre',
        status: 'sent',
        scheduledAt: '2026-12-15T15:00:00Z',
        sentDate: '2026-12-15T15:01:00Z',
        statistics: {
          globalStats: {
            sent: 1000,
            delivered: 980,
            uniqueViews: 520,
            trackableViews: 310,
            trackableViewsRate: 31.63,
            uniqueClicks: 75,
            clickers: 68,
            hardBounces: 12,
            softBounces: 8,
            unsubscriptions: 4,
            complaints: 0,
          },
        },
      }],
    })))
    const list = await client.listCampaigns({ status: 'sent' })
    expect(list).toEqual([{
      externalId: 42,
      name: 'Newsletter Dic',
      subject: 'Novedades de diciembre',
      status: 'sent',
      scheduledAt: '2026-12-15T15:00:00Z',
      sentAt: '2026-12-15T15:01:00Z',
      sentCount: 1000,
      deliveredCount: 980,
      uniqueViews: 520,
      trackableViews: 310,
      trackableViewsRate: 31.63,
      uniqueClicks: 75,
      clickers: 68,
      hardBounces: 12,
      softBounces: 8,
      unsubscriptions: 4,
      complaints: 0,
    }])
  })

  it('lanza BrevoError en 401', async () => {
    server.use(http.get(`${BREVO_API}/account`, () => HttpResponse.json({ code: 'unauthorized', message: 'Key not found' }, { status: 401 })))
    await expect(client.getAccount()).rejects.toBeInstanceOf(BrevoError)
  })
})
