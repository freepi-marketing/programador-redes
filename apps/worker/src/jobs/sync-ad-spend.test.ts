import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import { GraphError, type CampaignSnapshot } from '@programador/publishers'
import { isRunning, spendRange, syncAdSpend } from './sync-ad-spend'
import { fakeTables } from './fake-tables.test-helper'

const monitor = vi.hoisted(() => ({ current: null as unknown }))
vi.mock('@programador/publishers', async (load) => ({ ...(await load<object>()), adMonitor: () => monitor.current }))

const now = new Date('2026-11-01T15:00:00Z')
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString()
type Row = Record<string, unknown>
const adAcc = (id: string, extra: Row = {}): Row => ({ id, brand_id: `b-${id}`, external_id: 'act_1', status: 'active', access_token_secret_id: `s-${id}`, rate_limited_until: null, created_at: `2026-01-0${id}T00:00:00Z`, ...extra })
const camp = (id: string, extra: Partial<CampaignSnapshot> = {}): CampaignSnapshot => ({ id, name: `C${id}`, effectiveStatus: 'ACTIVE', dailyBudget: 500, lifetimeBudget: null, stopTime: null, ...extra })

function makeMonitor(campaigns: CampaignSnapshot[] = [camp('9')], complete = true) {
  return {
    overQuota: vi.fn(() => false),
    account: vi.fn(async () => ({ currency: 'MXN', timezoneName: 'America/Mexico_City', accountStatus: 1, amountSpent: 118814.29, spendCap: null, balance: 961.43 })),
    campaignSpend: vi.fn(async () => [{ campaignId: '9', campaignName: 'C9', day: '2026-11-01', spend: 134.95, currency: 'MXN' }]),
    campaigns: vi.fn(async () => ({ campaigns, complete })),
  }
}
const run = (db: Db) => syncAdSpend({ db, graph: {} as never }, now)

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe('reglas', () => {
  it('rango: mes y semana completos, también cuando el mes acaba de cambiar', () => {
    expect(spendRange('2026-11-01')).toEqual({ since: '2026-10-25', until: '2026-11-01' })
    expect(spendRange('2026-11-20')).toEqual({ since: '2026-11-01', until: '2026-11-20' })
  })
  it('corriendo: activa sin fecha de fin vencida', () => {
    expect(isRunning(camp('1'), now)).toBe(true)
    expect(isRunning(camp('1', { effectiveStatus: 'IN_PROCESS' }), now)).toBe(true)
    expect(isRunning(camp('1', { effectiveStatus: 'PAUSED' }), now)).toBe(false)
    expect(isRunning(camp('1', { stopTime: ago(1) }), now)).toBe(false)
    expect(isRunning(camp('1', { stopTime: ago(-1) }), now)).toBe(true)
  })
})

describe('syncAdSpend', () => {
  it('guarda cuenta, gasto y campaña una vez por external_id', async () => {
    const m = makeMonitor()
    monitor.current = m
    const { db, data, secretReads } = fakeTables({ ad_accounts: [adAcc('2'), adAcc('1'), adAcc('3')] })
    await run(db)
    expect(m.account).toHaveBeenCalledTimes(1)
    expect(secretReads).toEqual(['s-1'])
    expect(m.campaignSpend).toHaveBeenCalledWith('2026-10-25', '2026-11-01')
    expect(data.ad_account_state![0]).toMatchObject({ currency: 'MXN', account_status: 1, balance: 961.43, synced_at: now.toISOString(), error: null })
    expect(data.ad_spend_daily).toEqual([expect.objectContaining({ ad_account_external_id: 'act_1', campaign_id: '9', day: '2026-11-01', spend: 134.95 })])
    expect(data.ad_campaign_state![0]).toMatchObject({ campaign_id: '9', running: true, stopped_at: null })
  })

  it('el gasto se sobrescribe porque Meta lo revisa', async () => {
    monitor.current = makeMonitor()
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1')], ad_spend_daily: [{ ad_account_external_id: 'act_1', campaign_id: '9', day: '2026-11-01', spend: 10, currency: 'MXN', campaign_name: 'C9' }] })
    await run(db)
    expect(data.ad_spend_daily).toHaveLength(1)
    expect(data.ad_spend_daily![0]!.spend).toBe(134.95)
  })

  it('primera vista de una pausada no cuenta como detenida; de activa a pausada, sí', async () => {
    monitor.current = makeMonitor([camp('nueva', { effectiveStatus: 'PAUSED' }), camp('9', { effectiveStatus: 'PAUSED' })])
    const prior = { ad_account_external_id: 'act_1', campaign_id: '9', name: 'C9', effective_status: 'ACTIVE', running: true, stopped_at: null }
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1')], ad_campaign_state: [prior] })
    await run(db)
    expect(data.ad_campaign_state!.find((c) => c.campaign_id === '9')).toMatchObject({ running: false, stopped_at: now.toISOString() })
    expect(data.ad_campaign_state!.find((c) => c.campaign_id === 'nueva')!.stopped_at).toBeNull()
  })

  it('terminar por fecha cuenta como detenida; seguir detenida conserva la fecha', async () => {
    monitor.current = makeMonitor([camp('9', { stopTime: ago(1) }), camp('8', { effectiveStatus: 'PAUSED' })])
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1')], ad_campaign_state: [
      { ad_account_external_id: 'act_1', campaign_id: '9', name: 'C9', running: true, stopped_at: null },
      { ad_account_external_id: 'act_1', campaign_id: '8', name: 'C8', running: false, stopped_at: ago(50) },
    ] })
    await run(db)
    expect(data.ad_campaign_state!.find((c) => c.campaign_id === '9')!.stopped_at).toBe(now.toISOString())
    expect(data.ad_campaign_state!.find((c) => c.campaign_id === '8')!.stopped_at).toBe(ago(50))
  })

  it('desaparecer solo cuenta si la lista está completa', async () => {
    const prior = () => [{ ad_account_external_id: 'act_1', campaign_id: '7', name: 'C7', running: true, stopped_at: null }]
    monitor.current = makeMonitor([], true)
    const whole = fakeTables({ ad_accounts: [adAcc('1')], ad_campaign_state: prior() })
    await run(whole.db)
    expect(whole.data.ad_campaign_state![0]).toMatchObject({ effective_status: 'NOT_LISTED', running: false, stopped_at: now.toISOString() })
    monitor.current = makeMonitor([], false)
    const partial = fakeTables({ ad_accounts: [adAcc('1')], ad_campaign_state: prior() })
    await run(partial.db)
    expect(partial.data.ad_campaign_state![0]).toMatchObject({ running: true })
  })

  it('no repite antes de una hora; un intento fallido también espera', async () => {
    const m = makeMonitor()
    monitor.current = m
    const { db } = fakeTables({ ad_accounts: [adAcc('1')], ad_account_state: [{ ad_account_external_id: 'act_1', attempted_at: ago(0.5), synced_at: null }] })
    await run(db)
    expect(m.account).not.toHaveBeenCalled()
  })

  it('límite de Meta: pausa la cuenta en todas sus filas y no cambia la última lectura', async () => {
    const m = makeMonitor()
    m.campaignSpend = vi.fn(async () => { throw new GraphError('x', 400, 80004) })
    monitor.current = m
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1'), adAcc('2')] })
    await run(db)
    expect(data.ad_accounts!.every((a) => a.rate_limited_until)).toBe(true)
    expect(data.ad_account_state![0]!.synced_at).toBeUndefined()
  })

  it('uso alto: guarda lo leído, se detiene y pausa', async () => {
    const m = makeMonitor()
    m.overQuota = vi.fn(() => true)
    monitor.current = m
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1')] })
    await run(db)
    expect(m.campaignSpend).not.toHaveBeenCalled()
    expect(data.ad_account_state![0]!.account_status).toBe(1)
    expect(data.ad_account_state![0]!.synced_at).toBeUndefined()
    expect(data.ad_accounts![0]!.rate_limited_until).toBeTruthy()
  })

  it('token rechazado: pide reconectar esa fila y usa la siguiente', async () => {
    const m = makeMonitor()
    m.account = vi.fn().mockRejectedValueOnce(new GraphError('x', 400, 190)).mockResolvedValue({ currency: 'MXN', timezoneName: 'UTC', accountStatus: 1, amountSpent: 1, spendCap: null, balance: 0 })
    monitor.current = m
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1'), adAcc('2')] })
    await run(db)
    expect(data.ad_accounts!.find((a) => a.id === '1')!.status).toBe('needs_reconnect')
    expect(data.ad_account_state![0]!.synced_at).toBe(now.toISOString())
  })

  it('otro error: se guarda sin el token', async () => {
    const m = makeMonitor()
    m.account = vi.fn(async () => { throw new Error('falla token-s-1 access_token=abc') })
    monitor.current = m
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1')] })
    await run(db)
    expect(String(data.ad_account_state![0]!.error)).not.toMatch(/token-s-1|abc/)
    expect(data.ad_account_state![0]!.attempted_at).toBe(now.toISOString())
  })
})
