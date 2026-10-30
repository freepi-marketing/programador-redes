import { describe, expect, it } from 'vitest'
import { activitySchema, adSchema, campaignSchema } from './schemas'

const activity = {
  id: '', kind: 'junta', title: ' Arranque ', date: '2026-11-16', allDay: false, startTime: '10:00', endTime: '11:00',
  recurrence: 'none', recurrenceUntil: '', brandId: '', campaignId: '', location: '', color: '', assignees: [], notes: '',
  checklist: [{ text: 'Oferta', done: false, assignee: '' }],
}
const brandId = '7c9e6679-7425-40de-944b-e07fc1f90ae7'

describe('validación de la planeación', () => {
  it('actividad válida: recorta el título y convierte vacíos en null', () => {
    const r = activitySchema.parse(activity)
    expect(r).toMatchObject({ id: null, title: 'Arranque', brandId: null, campaignId: null, color: null, recurrenceUntil: null })
    expect(r.checklist[0]).toEqual({ text: 'Oferta', done: false, assignee: null })
  })
  it('actividad sin título o con campaña sin marca no pasa', () => {
    expect(activitySchema.safeParse({ ...activity, title: '  ' }).success).toBe(false)
    expect(activitySchema.safeParse({ ...activity, campaignId: brandId }).success).toBe(false)
  })
  it('campaña: fin después del inicio y presupuesto opcional', () => {
    const base = { id: '', brandId, name: 'Buen Fin', objective: '', startsOn: '2026-11-13', endsOn: '2026-11-20', budget: '', status: 'planned', color: '', notes: '', checklist: [] }
    expect(campaignSchema.parse(base).budget).toBeNull()
    expect(campaignSchema.parse({ ...base, budget: '5000.50' }).budget).toBe(5000.5)
    expect(campaignSchema.safeParse({ ...base, endsOn: '2026-11-01' }).success).toBe(false)
    expect(campaignSchema.safeParse({ ...base, brandId: '' }).success).toBe(false)
  })
  it('anuncio: presupuesto obligatorio y enlace https', () => {
    const base = { id: '', brandId, campaignId: '', name: 'Leads', objective: 'leads', budgetType: 'daily', budget: '300', startsOn: '2026-11-05', endsOn: '', status: 'planned', adsManagerUrl: '', notes: '', checklist: [], adAccountId: '', metaCampaignId: '', metaCampaignName: '' }
    expect(adSchema.parse(base)).toMatchObject({ budget: 300, endsOn: null, adsManagerUrl: '' })
    expect(adSchema.safeParse({ ...base, budget: '' }).success).toBe(false)
    expect(adSchema.safeParse({ ...base, adsManagerUrl: 'http://x' }).success).toBe(false)
    expect(adSchema.safeParse({ ...base, adsManagerUrl: 'https://adsmanager.facebook.com/x' }).success).toBe(true)
  })
  it('anuncio ligado a Meta necesita su cuenta publicitaria', () => {
    const base = { id: '', brandId, campaignId: '', name: 'Leads', objective: 'leads', budgetType: 'daily', budget: '300', startsOn: '2026-11-05', endsOn: '', status: 'planned', adsManagerUrl: '', notes: '', checklist: [], adAccountId: '', metaCampaignId: '123', metaCampaignName: 'X' }
    expect(adSchema.safeParse(base).success).toBe(false)
    expect(adSchema.parse({ ...base, adAccountId: brandId })).toMatchObject({ adAccountId: brandId, metaCampaignId: '123', metaCampaignName: 'X' })
  })
})
