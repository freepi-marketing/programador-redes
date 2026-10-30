import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { createGraphClient, GraphError } from '../../src/meta/graph'
import { fetchCampaignInsights, listAdAccounts, listCampaigns, parseInsight } from '../../src/meta/ads'
import { server, useMsw } from '../msw'

useMsw()
const client = () => createGraphClient({ version: 'v26.0' })
const G = 'https://graph.facebook.com/v26.0'

describe('Meta Ads', () => {
  it('lista cuentas publicitarias con paginación', async () => {
    server.use(
      http.get(`${G}/me/adaccounts`, ({ request }) => {
        const p = new URL(request.url).searchParams
        expect(p.get('access_token')).toBe('U')
        return HttpResponse.json(
          p.get('after') === 'c1'
            ? { data: [{ id: 'act_2', name: 'Dos', currency: 'USD', account_status: 2 }] }
            : { data: [{ id: 'act_1', name: 'Uno', currency: 'MXN', account_status: 1 }], paging: { cursors: { after: 'c1' }, next: `${G}/me/adaccounts?after=c1` } },
        )
      }),
    )
    expect(await listAdAccounts(client(), 'U')).toEqual([
      { id: 'act_1', name: 'Uno', currency: 'MXN', active: true },
      { id: 'act_2', name: 'Dos', currency: 'USD', active: false },
    ])
  })

  it('lista campañas de una cuenta', async () => {
    server.use(http.get(`${G}/act_1/campaigns`, () => HttpResponse.json({ data: [{ id: '9', name: 'Leads', effective_status: 'ACTIVE', objective: 'OUTCOME_LEADS' }] })))
    expect(await listCampaigns(client(), 'U', 'act_1')).toEqual([{ id: '9', name: 'Leads', status: 'ACTIVE', objective: 'OUTCOME_LEADS' }])
  })

  it('lee una fila de insights con sus acciones', () => {
    expect(
      parseInsight(
        {
          date_start: '2026-11-01', date_stop: '2026-11-01', spend: '120.50', impressions: '1000', reach: '800', clicks: '40', inline_link_clicks: '30',
          actions: [
            { action_type: 'onsite_conversion.lead_grouped', value: '4' },
            { action_type: 'lead', value: '5' },
            { action_type: 'post_engagement', value: '60' },
            { action_type: 'offsite_conversion.fb_pixel_purchase', value: '2' },
          ],
        },
        true,
      ),
    ).toEqual({ day: '2026-11-01', spend: 120.5, impressions: 1000, reach: 800, clicks: 40, linkClicks: 30, leads: 5, purchases: 2, engagements: 60 })
    expect(parseInsight({ date_start: '2026-11-01', date_stop: '2026-11-30' }, false)).toEqual({
      day: null, spend: null, impressions: null, reach: null, clicks: null, linkClicks: 0, leads: 0, purchases: 0, engagements: 0,
    })
  })

  it('en una fila, la acción ausente es 0; un valor que no es número es null', () => {
    const r = parseInsight({ date_start: '2026-11-01', date_stop: '2026-11-01', spend: 'x', actions: [{ action_type: 'lead', value: '0' }] }, true)
    expect(r).toMatchObject({ spend: null, leads: 0, purchases: 0, engagements: 0, linkClicks: 0 })
    const bad = parseInsight({ date_start: '2026-11-01', date_stop: '2026-11-01', inline_link_clicks: 'x', actions: [{ action_type: 'lead', value: 'x' }] }, true)
    expect(bad).toMatchObject({ linkClicks: null, leads: null })
  })

  it('pide insights diarios o totales del rango', async () => {
    server.use(
      http.get(`${G}/9/insights`, ({ request }) => {
        const p = new URL(request.url).searchParams
        expect(JSON.parse(p.get('time_range')!)).toEqual({ since: '2026-11-01', until: '2026-11-02' })
        const daily = p.get('time_increment') === '1'
        return HttpResponse.json({
          data: daily
            ? [{ date_start: '2026-11-01', date_stop: '2026-11-01', spend: '10' }, { date_start: '2026-11-02', date_stop: '2026-11-02', spend: '20' }]
            : [{ date_start: '2026-11-01', date_stop: '2026-11-02', spend: '30', reach: '500' }],
        })
      }),
    )
    const daily = await fetchCampaignInsights(client(), 'U', '9', '2026-11-01', '2026-11-02', true)
    expect(daily.map((r) => [r.day, r.spend])).toEqual([['2026-11-01', 10], ['2026-11-02', 20]])
    const totals = await fetchCampaignInsights(client(), 'U', '9', '2026-11-01', '2026-11-02', false)
    expect(totals).toEqual([expect.objectContaining({ day: null, spend: 30, reach: 500 })])
  })
})
