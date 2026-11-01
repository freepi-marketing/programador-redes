import { describe, expect, it, vi } from 'vitest'
import { buildSummary, computeAlerts, createAdNotices, dueSlot, formatMoney, plannedToDate, type AlertInput, type PlanRow } from './ad-notices'
import { fakeTables } from './fake-tables.test-helper'

// 12:00 en Ciudad de México.
const now = new Date('2026-11-15T18:00:00Z')
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString()
const account = { externalId: 'act_1', name: 'Freepi Ads', brands: ['Freeleads', 'Freepi', 'SEAL'] }
const state = (extra = {}) => ({ ad_account_external_id: 'act_1', currency: 'MXN', timezone_name: 'America/Mexico_City', account_status: 1, balance: 961.43, synced_at: ago(0.5), ...extra })
const baseline = { kind: 'ad_baseline', entity: 'act_1', threshold: 0, sent_at: ago(100) }
const spend = (campaign: string, amount: number, day = '2026-11-15', name = `Campaña ${campaign}`) => ({ ad_account_external_id: 'act_1', campaign_id: campaign, day, spend: amount, currency: 'MXN', campaign_name: name })
const cap = (limit: number, extra = {}) => ({ ad_account_external_id: 'act_1', campaign_id: '9', monthly_cap: limit, updated_at: ago(200), ...extra })
const camp = (extra = {}) => ({ ad_account_external_id: 'act_1', campaign_id: '9', name: 'Campaña 9', effective_status: 'ACTIVE', stop_time: null, running: true, stopped_at: null, ...extra })
const input = (over: Partial<AlertInput> = {}): AlertInput => ({ accounts: [account], states: [state()], campaigns: [camp()], spend: [], caps: [], plans: [], sent: [baseline], ...over })
const plan = (extra: Partial<PlanRow> = {}): PlanRow => ({ id: 'p1', name: 'Plan', budgetType: 'total', budget: 1000, startsOn: '2026-11-01', endsOn: null, externalId: 'act_1', currency: 'MXN', spend: 800, timezone: 'America/Mexico_City', ...extra })
const sentCap = (threshold: number, sent_at = ago(50)) => ({ kind: 'ad_cap', entity: 'act_1:9:2026-11', threshold, sent_at })

describe('dinero y plan', () => {
  it('es-MX con moneda', () => {
    expect(formatMoney(1234.5, 'MXN')).toBe('$1,234.50')
    expect(formatMoney(10, 'USD')).toContain('USD')
  })
  it('plan por día y total, igual que el panel', () => {
    expect(plannedToDate({ budgetType: 'total', budget: 500, startsOn: '2026-11-01', endsOn: null }, '2026-11-15')).toBe(500)
    expect(plannedToDate({ budgetType: 'daily', budget: 100, startsOn: '2026-11-01', endsOn: null }, '2026-11-15')).toBe(1500)
    expect(plannedToDate({ budgetType: 'daily', budget: 100, startsOn: '2026-11-01', endsOn: '2026-11-03' }, '2026-11-15')).toBe(300)
    expect(plannedToDate({ budgetType: 'daily', budget: 100, startsOn: '2026-11-20', endsOn: null }, '2026-11-15')).toBe(0)
  })
})

describe('tope por campaña', () => {
  it('79% no avisa; 80% avisa una vez; 100% avisa', () => {
    expect(computeAlerts(input({ caps: [cap(1000)], spend: [spend('9', 790)] }), now).alerts).toEqual([])
    const eighty = computeAlerts(input({ caps: [cap(1000)], spend: [spend('9', 800)] }), now).alerts
    expect(eighty.map((a) => [a.kind, a.entity, a.threshold])).toEqual([['ad_cap', 'act_1:9:2026-11', 80]])
    expect(eighty[0]!.text).toContain('$800.00 de $1,000.00')
    expect(eighty[0]!.text).toContain('Freeleads / Freepi / SEAL')
    expect(computeAlerts(input({ caps: [cap(1000)], spend: [spend('9', 800)], sent: [baseline, sentCap(80)] }), now).alerts).toEqual([])
    const full = computeAlerts(input({ caps: [cap(1000)], spend: [spend('9', 1000)], sent: [baseline, sentCap(80)] }), now).alerts
    expect(full.map((a) => a.threshold)).toEqual([100])
    expect(full[0]!.text).toContain('aquí no se pausa nada')
  })

  it('cruzar los dos a la vez: solo 100, y 80 queda registrado', () => {
    const { alerts, silent } = computeAlerts(input({ caps: [cap(1000)], spend: [spend('9', 1200)] }), now)
    expect(alerts.map((a) => a.threshold)).toEqual([100])
    expect(silent).toEqual([{ kind: 'ad_cap', entity: 'act_1:9:2026-11', threshold: 80 }])
  })

  it('el mes solo cuenta sus días, y cada campaña va aparte', () => {
    const { alerts } = computeAlerts(input({ caps: [cap(1000)], spend: [spend('9', 900, '2026-10-30'), spend('8', 900)] }), now)
    expect(alerts).toEqual([])
  })

  it('subir el tope rearma si queda debajo; una revisión de Meta sola no', () => {
    const raised = computeAlerts(input({ caps: [cap(2000, { updated_at: ago(1) })], spend: [spend('9', 1000)], sent: [baseline, sentCap(80)] }), now)
    expect(raised.rearm).toEqual([{ kind: 'ad_cap', entity: 'act_1:9:2026-11', threshold: 80 }])
    expect(raised.alerts).toEqual([])
    const revised = computeAlerts(input({ caps: [cap(1000)], spend: [spend('9', 700)], sent: [baseline, sentCap(80)] }), now)
    expect(revised.rearm).toEqual([])
    const stillAbove = computeAlerts(input({ caps: [cap(1100, { updated_at: ago(1) })], spend: [spend('9', 1000)], sent: [baseline, sentCap(80)] }), now)
    expect(stillAbove.rearm).toEqual([])
  })
})

describe('presupuesto planeado', () => {
  it('avisa con el cálculo del panel; una vez', () => {
    const { alerts } = computeAlerts(input({ plans: [plan()] }), now)
    expect(alerts.map((a) => [a.kind, a.entity, a.threshold])).toEqual([['ad_plan_budget', 'p1', 80]])
    expect(computeAlerts(input({ plans: [plan()], sent: [baseline, { kind: 'ad_plan_budget', entity: 'p1', threshold: 80, sent_at: ago(1) }] }), now).alerts).toEqual([])
  })
  it('omite otra moneda, sin gasto, sin empezar y terminados hace rato', () => {
    const plans = [plan({ currency: 'USD' }), plan({ spend: null }), plan({ startsOn: '2026-12-01' }), plan({ endsOn: '2026-10-01', startsOn: '2026-09-01' })]
    expect(computeAlerts(input({ plans }), now).alerts).toEqual([])
  })
})

describe('problema de cuenta', () => {
  it('dice qué significa y lo que se debe; una vez', () => {
    const { alerts } = computeAlerts(input({ states: [state({ account_status: 3 })] }), now)
    expect(alerts[0]!.threshold).toBe(3)
    expect(alerts[0]!.text).toContain('Pago pendiente')
    expect(alerts[0]!.text).toContain('Por pagar: $961.43')
    const sent = [baseline, { kind: 'ad_account_problem', entity: 'act_1', threshold: 3, sent_at: ago(5) }]
    expect(computeAlerts(input({ states: [state({ account_status: 3 })], sent }), now).alerts).toEqual([])
  })
  it('al volver a 1 se rearma', () => {
    const sent = [baseline, { kind: 'ad_account_problem', entity: 'act_1', threshold: 3, sent_at: ago(5) }]
    expect(computeAlerts(input({ sent }), now).rearm).toEqual([{ kind: 'ad_account_problem', entity: 'act_1', threshold: 3 }])
  })
  it('un estado desconocido también avisa', () => {
    expect(computeAlerts(input({ states: [state({ account_status: 55 })] }), now).alerts[0]!.text).toContain('Estado 55')
  })
})

describe('campaña detenida', () => {
  const stopped = camp({ effective_status: 'PAUSED', running: false, stopped_at: ago(1) })
  const threshold = Math.floor(Date.parse(ago(1)) / 1000)
  it('una vez por transición', () => {
    const { alerts } = computeAlerts(input({ campaigns: [stopped] }), now)
    expect(alerts[0]!.text).toContain('⏸️')
    expect(alerts[0]!.text).toContain('Pausada')
    expect(alerts[0]).toMatchObject({ kind: 'ad_campaign_stopped', entity: 'act_1:9', threshold })
    expect(computeAlerts(input({ campaigns: [stopped], sent: [baseline, { kind: 'ad_campaign_stopped', entity: 'act_1:9', threshold, sent_at: ago(0.5) }] }), now).alerts).toEqual([])
  })
  it('una nueva transición vuelve a avisar', () => {
    const later = camp({ effective_status: 'PAUSED', running: false, stopped_at: ago(0.1) })
    expect(computeAlerts(input({ campaigns: [later], sent: [baseline, { kind: 'ad_campaign_stopped', entity: 'act_1:9', threshold, sent_at: ago(0.5) }] }), now).alerts).toHaveLength(1)
  })
  it('terminada por fecha lo dice; vieja o de vuelta corriendo no avisa', () => {
    expect(computeAlerts(input({ campaigns: [camp({ running: false, stop_time: ago(2), stopped_at: ago(1) })] }), now).alerts[0]!.text).toContain('fecha de fin')
    expect(computeAlerts(input({ campaigns: [camp({ running: false, effective_status: 'PAUSED', stopped_at: ago(24 * 4) })] }), now).alerts).toEqual([])
    expect(computeAlerts(input({ campaigns: [camp({ stopped_at: ago(1) })] }), now).alerts).toEqual([])
  })
})

describe('sin avalancha', () => {
  it('cuenta nueva: todo se registra en silencio con su línea base', () => {
    const { alerts, silent } = computeAlerts(input({
      sent: [],
      states: [state({ account_status: 3 })],
      caps: [cap(1000)],
      spend: [spend('9', 1200)],
      plans: [plan({ spend: 900 })],
      campaigns: [camp({ effective_status: 'PAUSED', running: false, stopped_at: ago(1) })],
    }), now)
    expect(alerts).toEqual([])
    expect(silent.map((k) => k.kind).sort()).toEqual(['ad_account_problem', 'ad_baseline', 'ad_campaign_stopped', 'ad_cap', 'ad_cap', 'ad_plan_budget'])
  })
  it('sin lectura exitosa espera: ni línea base', () => {
    const { silent } = computeAlerts(input({ sent: [], states: [state({ synced_at: null })] }), now)
    expect(silent).toEqual([])
  })
})

describe('orden', () => {
  it('problema, 100, 80, detenida', () => {
    const { alerts } = computeAlerts(input({
      states: [state({ account_status: 2 })],
      caps: [cap(1000), cap(1000, { campaign_id: '8' })],
      spend: [spend('9', 850), spend('8', 1000)],
      campaigns: [camp({ campaign_id: '7', running: false, effective_status: 'PAUSED', stopped_at: ago(1) })],
    }), now)
    expect(alerts.map((a) => `${a.kind}:${a.threshold}`).map((s) => s.split(':')[0] === 'ad_campaign_stopped' ? 'stopped' : s)).toEqual(['ad_account_problem:2', 'ad_cap:100', 'ad_cap:80', 'stopped'])
  })
})

describe('horarios', () => {
  it('10:00 y 18:00 en Ciudad de México, hasta 2 horas después', () => {
    expect(dueSlot(new Date('2026-11-15T15:59:00Z'))).toBeNull()
    expect(dueSlot(new Date('2026-11-15T16:00:00Z'))).toEqual({ hour: 10, entity: '2026-11-15:10' })
    expect(dueSlot(new Date('2026-11-15T17:59:00Z'))?.hour).toBe(10)
    expect(dueSlot(new Date('2026-11-15T18:00:00Z'))).toBeNull()
    expect(dueSlot(new Date('2026-11-16T00:00:00Z'))).toEqual({ hour: 18, entity: '2026-11-15:18' })
    expect(dueSlot(new Date('2026-11-16T02:00:00Z'))).toBeNull()
  })
})

describe('resumen', () => {
  const core = (over = {}) => ({ accounts: [account], states: [state()], spend: [spend('9', 134.95), spend('8', 500), spend('7', 90, '2026-11-14')], ...over })

  it('18:00 es de hoy, por cuenta y campaña, con total y marcado como estimado', () => {
    const text = buildSummary(18, core(), now)!
    expect(text).toContain('Lo que va de hoy')
    expect(text).toContain('Total: $634.95')
    expect(text).toContain('Freepi Ads · Freeleads / Freepi / SEAL: $634.95')
    expect(text.indexOf('Campaña 8')).toBeLessThan(text.indexOf('Campaña 9'))
    expect(text).not.toContain('Campaña 7')
    expect(text).toContain('estimadas')
    expect(text).not.toContain('datos de hace')
  })
  it('10:00 es de ayer en la zona de la cuenta', () => {
    const text = buildSummary(10, core(), now)!
    expect(text).toContain('ayer')
    expect(text).toContain('Total: $90.00')
  })
  it('omite cuentas sin gasto; si nadie gastó, nada', () => {
    expect(buildSummary(10, core({ spend: [] }), now)).toBeNull()
    const other = { externalId: 'act_2', name: 'Otra', brands: [] }
    const text = buildSummary(18, core({ accounts: [account, other], states: [state(), state({ ad_account_external_id: 'act_2' })] }), now)!
    expect(text).not.toContain('Otra')
  })
  it('muestra la edad cuando los datos se hacen viejos', () => {
    expect(buildSummary(18, core({ states: [state({ synced_at: ago(2) })] }), now)).toContain('datos de hace 2 h')
  })
  it('más de 3 h: no se usa y lo dice', () => {
    const stale = buildSummary(18, core({ states: [state({ synced_at: ago(5) })] }), now)!
    expect(stale).toContain('no hay resumen')
    expect(stale).toContain('última lectura hace 5 h')
    expect(stale).not.toContain('Total')
  })
  it('una vieja y otra fresca: solo la fresca, y avisa de la otra', () => {
    const other = { externalId: 'act_2', name: 'Otra', brands: [] }
    const text = buildSummary(18, core({ accounts: [account, other], states: [state(), state({ ad_account_external_id: 'act_2', synced_at: ago(5) })] }), now)!
    expect(text).toContain('Total: $634.95')
    expect(text).toContain('Sin datos recientes')
    expect(text).toContain('Otra')
  })
  it('monedas distintas no se suman', () => {
    const other = { externalId: 'act_2', name: 'Otra', brands: [] }
    const text = buildSummary(18, core({ accounts: [account, other], states: [state(), state({ ad_account_external_id: 'act_2', currency: 'USD' })], spend: [spend('9', 100), { ...spend('8', 50), ad_account_external_id: 'act_2', currency: 'USD' }] }), now)!
    expect(text).toMatch(/Total: \$100\.00 \+ .*USD/)
  })
})

describe('createAdNotices', () => {
  const tables = (over: Record<string, Record<string, unknown>[]> = {}) => fakeTables({
    ad_accounts: [{ external_id: 'act_1', name: 'Freepi Ads', created_at: '2026-01-01', brands: { name: 'Freeleads' } }, { external_id: 'act_1', name: 'Freepi Ads', created_at: '2026-01-02', brands: { name: 'SEAL' } }],
    ad_account_state: [state()], ad_campaign_state: [], ad_campaign_caps: [], ad_plans: [], ad_spend_daily: [spend('9', 100)],
    notifications_sent: [baseline], ...over,
  })
  const atSlot = new Date('2026-11-16T00:30:00Z')

  it('sin cuentas no hay nada', async () => {
    const { db } = fakeTables({ ad_accounts: [] })
    expect(await createAdNotices({ db })(now)).toEqual({ alerts: [], summary: null })
  })

  it('una cuenta en varias marcas: una sola, con las dos marcas', async () => {
    const { db } = tables({ ad_account_state: [{ ...state(), synced_at: new Date(atSlot.getTime() - 60_000).toISOString() }], ad_spend_daily: [spend('9', 100)] })
    const { summary } = await createAdNotices({ db })(atSlot)
    expect(summary).toMatchObject({ kind: 'ad_summary', entity: '2026-11-15:18', threshold: 0 })
    expect(summary!.text).toContain('Freeleads / SEAL')
    expect(summary!.text.match(/Freepi Ads/g)).toHaveLength(1)
  })

  it('el horario ya atendido no repite', async () => {
    const { db } = tables({ notifications_sent: [baseline, { kind: 'ad_summary', entity: '2026-11-15:18', threshold: 0, sent_at: ago(1) }] })
    expect((await createAdNotices({ db })(atSlot)).summary).toBeNull()
  })

  it('fuera de horario no hay resumen', async () => {
    const { db } = tables()
    expect((await createAdNotices({ db })(now)).summary).toBeNull()
  })

  it('nadie gastó: nada que enviar y el horario queda atendido', async () => {
    const { db, data } = tables({ ad_spend_daily: [], ad_account_state: [{ ...state(), synced_at: atSlot.toISOString() }] })
    expect((await createAdNotices({ db })(atSlot)).summary).toBeNull()
    expect(data.notifications_sent!.some((s) => s.kind === 'ad_summary')).toBe(true)
  })

  it('datos viejos: refresca primero y usa lo fresco', async () => {
    const { db, data } = tables({ ad_account_state: [{ ...state(), synced_at: new Date(atSlot.getTime() - 5 * 3_600_000).toISOString() }] })
    const refreshSpend = vi.fn(async () => { data.ad_account_state![0]!.synced_at = atSlot.toISOString() })
    const { summary } = await createAdNotices({ db, refreshSpend })(atSlot)
    expect(refreshSpend).toHaveBeenCalledTimes(1)
    expect(summary!.text).toContain('Total: $100.00')
  })

  it('si refrescar falla lo dice', async () => {
    const { db } = tables({ ad_account_state: [{ ...state(), synced_at: new Date(atSlot.getTime() - 5 * 3_600_000).toISOString() }] })
    const { summary } = await createAdNotices({ db, refreshSpend: async () => { throw new Error('caído') }, log: { error: vi.fn() } })(atSlot)
    expect(summary!.text).toContain('no hay resumen')
  })

  it('guarda lo silencioso y borra lo rearmado', async () => {
    const { db, data } = tables({
      notifications_sent: [{ kind: 'ad_account_problem', entity: 'act_1', threshold: 3, sent_at: ago(5) }],
    })
    await createAdNotices({ db })(now)
    expect(data.notifications_sent!.some((s) => s.kind === 'ad_account_problem')).toBe(false)
    expect(data.notifications_sent!.some((s) => s.kind === 'ad_baseline')).toBe(true)
  })
})
