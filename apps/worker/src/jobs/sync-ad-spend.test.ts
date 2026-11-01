import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import { GraphError, type CampaignSnapshot } from '@programador/publishers'
import { isRunning, spendRange, stopReads, syncAdSpend } from './sync-ad-spend'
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
    campaignSpend: vi.fn(async (): Promise<{ rows: { campaignId: string; campaignName: string; day: string; spend: number; currency: string }[]; complete: boolean }> => ({ complete: true, rows: [{ campaignId: '9', campaignName: 'C9', day: '2026-11-01', spend: 134.95, currency: 'MXN' }] })),
    campaigns: vi.fn(async () => ({ campaigns, complete })),
  }
}
function spyUpserts(fake: ReturnType<typeof fakeTables>) {
  const counts: Record<string, number> = {}
  const db = new Proxy(fake.db, { get(target, prop) {
    if (prop !== 'from') return Reflect.get(target, prop)
    return (table: string) => {
      const q = (target as unknown as { from: (t: string) => Record<string, (...a: unknown[]) => unknown> }).from(table)
      const upsert = q.upsert!
      q.upsert = (rows: unknown, opts: unknown) => { counts[table] = Array.isArray(rows) ? rows.length : 1; return upsert(rows, opts) }
      return q
    }
  } })
  return { db, inserted: (table: string) => counts[table] }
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

  const prior = (id: string, extra: Row = {}): Row => ({ ad_account_external_id: 'act_1', campaign_id: id, name: `C${id}`, effective_status: 'ACTIVE', running: true, stopped_at: null, not_running_reads: 0, ...extra })

  it('reglas de lecturas: corriendo, primera y segunda sin correr', () => {
    expect(stopReads(undefined, false)).toEqual({ reads: 2, stoppedNow: false })
    expect(stopReads({ running: true, not_running_reads: 0 }, true)).toEqual({ reads: 0, stoppedNow: false })
    expect(stopReads({ running: true, not_running_reads: 0 }, false)).toEqual({ reads: 1, stoppedNow: false })
    expect(stopReads({ running: false, not_running_reads: 1 }, false)).toEqual({ reads: 2, stoppedNow: true })
    expect(stopReads({ running: false, not_running_reads: 2 }, false)).toEqual({ reads: 2, stoppedNow: false })
    expect(stopReads({ running: false, not_running_reads: 1 }, true)).toEqual({ reads: 0, stoppedNow: false })
  })

  it('primera vista de una pausada no cuenta; de activa a pausada se confirma en la segunda lectura', async () => {
    monitor.current = makeMonitor([camp('nueva', { effectiveStatus: 'PAUSED' }), camp('9', { effectiveStatus: 'PAUSED' })])
    const one = fakeTables({ ad_accounts: [adAcc('1')], ad_campaign_state: [prior('9')] })
    await run(one.db)
    expect(one.data.ad_campaign_state!.find((c) => c.campaign_id === '9')).toMatchObject({ running: false, stopped_at: null, not_running_reads: 1 })
    expect(one.data.ad_campaign_state!.find((c) => c.campaign_id === 'nueva')).toMatchObject({ stopped_at: null, not_running_reads: 2 })
    const two = fakeTables({ ad_accounts: [adAcc('1')], ad_campaign_state: [prior('9', { running: false, not_running_reads: 1 })] })
    await run(two.db)
    expect(two.data.ad_campaign_state!.find((c) => c.campaign_id === '9')).toMatchObject({ stopped_at: now.toISOString(), not_running_reads: 2 })
  })

  it('parpadeo: vuelve a correr antes de confirmar y no hay detención', async () => {
    monitor.current = makeMonitor([camp('9')])
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1')], ad_campaign_state: [prior('9', { running: false, not_running_reads: 1 })] })
    await run(db)
    expect(data.ad_campaign_state![0]).toMatchObject({ running: true, stopped_at: null, not_running_reads: 0 })
  })

  it('seguir detenida conserva la fecha', async () => {
    monitor.current = makeMonitor([camp('8', { effectiveStatus: 'PAUSED' })])
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1')], ad_campaign_state: [prior('8', { running: false, stopped_at: ago(50), not_running_reads: 2 })] })
    await run(db)
    expect(data.ad_campaign_state![0]!.stopped_at).toBe(ago(50))
  })

  it('desaparecer cuenta con lista completa, no vacía y en dos lecturas', async () => {
    monitor.current = makeMonitor([camp('1')], true)
    const whole = fakeTables({ ad_accounts: [adAcc('1')], ad_campaign_state: [prior('7')] })
    await run(whole.db)
    expect(whole.data.ad_campaign_state!.find((c) => c.campaign_id === '7')).toMatchObject({ effective_status: 'NOT_LISTED', running: false, not_running_reads: 1, stopped_at: null })
    const second = fakeTables({ ad_accounts: [adAcc('1')], ad_campaign_state: [prior('7', { running: false, not_running_reads: 1 })] })
    await run(second.db)
    expect(second.data.ad_campaign_state!.find((c) => c.campaign_id === '7')!.stopped_at).toBe(now.toISOString())

    monitor.current = makeMonitor([camp('1')], false)
    const partial = fakeTables({ ad_accounts: [adAcc('1')], ad_campaign_state: [prior('7')] })
    await run(partial.db)
    expect(partial.data.ad_campaign_state!.find((c) => c.campaign_id === '7')).toMatchObject({ running: true })

    monitor.current = makeMonitor([], true)
    const empty = fakeTables({ ad_accounts: [adAcc('1')], ad_campaign_state: [prior('7')] })
    await run(empty.db)
    expect(empty.data.ad_campaign_state![0]).toMatchObject({ running: true, not_running_reads: 0 })
  })

  it('revisado a cero: con lectura completa se borra lo que no vino del rango', async () => {
    monitor.current = makeMonitor()
    const row = (day: string, campaign = '9') => ({ ad_account_external_id: 'act_1', campaign_id: campaign, day, spend: 5, currency: 'MXN', campaign_name: 'C' })
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1')], ad_spend_daily: [row('2026-11-01', '5'), row('2026-10-30'), row('2026-09-01')] })
    await run(db)
    expect(data.ad_spend_daily!.map((r) => `${r.campaign_id}:${r.day}`).sort()).toEqual(['9:2026-09-01', '9:2026-11-01'])
  })

  it('lectura trunca: guarda, no borra y no queda como fresca', async () => {
    const m = makeMonitor()
    m.campaignSpend = vi.fn(async () => ({ complete: false, rows: [{ campaignId: '9', campaignName: 'C9', day: '2026-11-01', spend: 1, currency: 'MXN' }] }))
    monitor.current = m
    const old = { ad_account_external_id: 'act_1', campaign_id: '5', day: '2026-10-30', spend: 5, currency: 'MXN', campaign_name: 'C' }
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1')], ad_spend_daily: [old], ad_account_state: [{ ad_account_external_id: 'act_1', attempted_at: ago(2), synced_at: ago(2) }] })
    await run(db)
    expect(data.ad_spend_daily).toHaveLength(2)
    expect(data.ad_account_state![0]).toMatchObject({ synced_at: ago(2), attempted_at: now.toISOString() })
    expect(data.ad_account_state![0]!.error).toContain('parcial')
  })

  it('filas repetidas entre páginas no chocan en el upsert', async () => {
    const m = makeMonitor([camp('9'), camp('9')])
    const dup = { campaignId: '9', campaignName: 'C9', day: '2026-11-01', spend: 7, currency: 'MXN' }
    m.campaignSpend = vi.fn(async () => ({ complete: true, rows: [dup, dup] }))
    monitor.current = m
    const { db, inserted } = spyUpserts(fakeTables({ ad_accounts: [adAcc('1')] }))
    await run(db)
    expect(inserted('ad_spend_daily')).toBe(1)
    expect(inserted('ad_campaign_state')).toBe(1)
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

  it('permiso negado en el token más viejo: prueba el siguiente sin pedir reconectar', async () => {
    const m = makeMonitor()
    m.account = vi.fn().mockRejectedValueOnce(new GraphError('x', 403, 10)).mockResolvedValue({ currency: 'MXN', timezoneName: 'UTC', accountStatus: 1, amountSpent: 1, spendCap: null, balance: 0 })
    monitor.current = m
    const { db, data } = fakeTables({ ad_accounts: [adAcc('1'), adAcc('2')] })
    await run(db)
    expect(data.ad_accounts!.every((a) => a.status === 'active')).toBe(true)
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
