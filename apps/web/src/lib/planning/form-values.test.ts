import { describe, expect, it } from 'vitest'
import { activityToForm, adToForm, newActivityForm, newAdForm, newCampaignForm } from './form-values'

describe('valores iniciales de las ventanas', () => {
  it('actividad nueva con fecha y marca', () => {
    expect(newActivityForm('2026-11-16', 'b1')).toMatchObject({ id: '', date: '2026-11-16', startTime: '10:00', endTime: '11:00', brandId: 'b1', kind: 'junta', checklist: [] })
  })
  it('actividad guardada a valores del formulario en su zona', () => {
    const form = activityToForm(
      {
        id: 'a1', brand_id: null, campaign_id: null, kind: 'grabacion', title: 'Reels', starts_at: '2026-11-17T22:00:00Z', ends_at: '2026-11-17T23:30:00Z',
        all_day: false, recurrence: 'weekly', recurrence_until: '2026-12-31', location: 'Estudio', color: '#0057AD', assignees: ['a@x.com'], notes: 'n',
      },
      [{ id: 'c1', text: 'Guion', done: true, assignee: null }],
      'America/Mexico_City',
    )
    expect(form).toMatchObject({ id: 'a1', date: '2026-11-17', startTime: '16:00', endTime: '17:30', recurrenceUntil: '2026-12-31', brandId: '', campaignId: '', color: '#0057AD' })
    expect(form.checklist).toEqual([{ key: 'c1', text: 'Guion', done: true, assignee: null }])
  })
  it('sin cuenta publicitaria, el anuncio ignora la campaña de Meta', () => {
    const base = {
      id: 'a', brand_id: 'b', campaign_id: null, name: 'n', objective: 'leads', budget_type: 'daily', budget_mxn: 1, starts_on: '2026-11-01', ends_on: null, status: 'planned',
      ads_manager_url: '', notes: '', meta_campaign_id: '9', meta_campaign_name: 'C',
    } as const
    expect(adToForm({ ...base, ad_account_id: null }, [])).toMatchObject({ adAccountId: '', metaCampaignId: '', metaCampaignName: '' })
    expect(adToForm({ ...base, ad_account_id: 'x' }, [])).toMatchObject({ adAccountId: 'x', metaCampaignId: '9', metaCampaignName: 'C' })
  })
  it('campaña y anuncio nuevos', () => {
    expect(newCampaignForm('2026-11-13', 'b1')).toMatchObject({ startsOn: '2026-11-13', endsOn: '2026-11-19', brandId: 'b1', status: 'planned' })
    expect(newAdForm('2026-11-13', '')).toMatchObject({ startsOn: '2026-11-13', budgetType: 'daily', objective: 'leads', status: 'planned' })
  })
})
