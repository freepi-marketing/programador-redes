import { describe, expect, it, vi } from 'vitest'
import { GraphError, type InsightRow } from '@programador/publishers'
import type { Db } from '@programador/db'
import { needsSync, syncAdInsights, syncRange, type AdToSync } from './sync-ad-insights'

const now = new Date('2026-11-10T18:00:00Z')
const ad = (over: Partial<AdToSync> = {}): AdToSync => ({
  id: 'ad1', ad_account_id: 'acc1', meta_campaign_id: '9', starts_on: '2026-11-01', ends_on: null,
  insights_synced_at: null, insights_requested_at: null, insights_error: null, brands: null, ...over,
})
const row = (over: Partial<InsightRow> = {}): InsightRow => ({ day: null, spend: null, impressions: null, reach: null, clicks: null, linkClicks: null, leads: null, purchases: null, engagements: null, ...over })
const acct = (id: string, over: Record<string, unknown> = {}) => ({ id, status: 'active', rate_limited_until: null, access_token_secret_id: `s-${id}`, ...over })

describe('qué anuncios sincronizar', () => {
  it('nunca sincronizado, viejo o pedido a mano', () => {
    expect(needsSync(ad(), now)).toBe(true)
    expect(needsSync(ad({ insights_synced_at: '2026-11-10T17:00:00Z' }), now)).toBe(false)
    expect(needsSync(ad({ insights_synced_at: '2026-11-10T14:00:00Z' }), now)).toBe(true)
    expect(needsSync(ad({ insights_synced_at: '2026-11-10T17:00:00Z', insights_requested_at: '2026-11-10T17:30:00Z' }), now)).toBe(true)
  })
  it('no los que no empiezan (aunque se pida) o terminaron hace más de 7 días y ya tienen datos', () => {
    expect(needsSync(ad({ starts_on: '2026-11-11' }), now)).toBe(false)
    expect(needsSync(ad({ starts_on: '2026-11-11', insights_requested_at: '2026-11-10T17:30:00Z' }), now)).toBe(false)
    expect(needsSync(ad({ ends_on: '2026-11-01', insights_synced_at: '2026-11-05T00:00:00Z' }), now)).toBe(false)
    expect(needsSync(ad({ ends_on: '2026-11-01' }), now)).toBe(true)
  })
  it('rango: desde el inicio (máximo 90 días) hasta hoy o el fin', () => {
    expect(syncRange(ad(), now)).toEqual({ since: '2026-11-01', until: '2026-11-10' })
    expect(syncRange(ad({ starts_on: '2026-01-01' }), now)).toEqual({ since: '2026-01-01', until: '2026-11-10' })
    expect(syncRange(ad({ starts_on: '2020-01-01' }), now)).toEqual({ since: '2023-11-12', until: '2026-11-10' })
    expect(syncRange(ad({ ends_on: '2026-11-05' }), now)).toEqual({ since: '2026-11-01', until: '2026-11-05' })
  })
  it('un anuncio terminado hace mucho nunca da un rango al revés', () => {
    const r = syncRange(ad({ starts_on: '2020-01-01', ends_on: '2020-02-01' }), now)
    expect(r).toEqual({ since: '2020-01-01', until: '2020-02-01' })
    const long = syncRange(ad({ starts_on: '2015-01-01', ends_on: '2020-02-01' }), now)
    expect(long.since <= long.until).toBe(true)
  })
  it('uno viejo que falló se reintenta', () => {
    expect(needsSync(ad({ ends_on: '2026-10-01', insights_synced_at: '2026-11-05T00:00:00Z', insights_error: 'x' }), now)).toBe(true)
  })
  it('hoy es el día de la zona de la marca', () => {
    const night = new Date('2026-11-11T03:00:00Z')
    const mx = { brands: { timezone: 'America/Mexico_City' } }
    expect(syncRange(ad(mx), night).until).toBe('2026-11-10')
    expect(needsSync(ad({ ...mx, starts_on: '2026-11-11' }), night)).toBe(false)
  })
})

function fakeDb(state: { ad_plans: AdToSync[]; ad_accounts: ReturnType<typeof acct>[] }) {
  const writes: { table: string; op: string; value: unknown; options?: unknown; id?: string; filters: string[] }[] = []
  const query = (result: unknown) => {
    const p = Promise.resolve(result) as Promise<unknown> & Record<string, () => unknown>
    for (const m of ['select', 'not', 'in', 'eq']) p[m] = () => p
    return p
  }
  const filtered = (write: (typeof writes)[number]) => {
    const p = Promise.resolve({ error: null }) as Promise<unknown> & { eq: (c: string, v: string) => unknown }
    p.eq = (c, v) => {
      write.filters.push(`${c}=${v}`)
      if (c === 'id') write.id = v
      return p
    }
    return p
  }
  const db = {
    from: (table: string) => ({
      select: () => query({ data: (state as Record<string, unknown>)[table] ?? [], error: null }),
      update: (value: unknown) => {
        const write = { table, op: 'update', value, filters: [] as string[] }
        writes.push(write)
        return filtered(write)
      },
      delete: () => {
        const write = { table, op: 'delete', value: null as unknown, filters: [] as string[] }
        writes.push(write)
        const p = Promise.resolve({ error: null }) as Promise<unknown> & Record<string, (c: string, v: string) => unknown>
        for (const m of ['eq', 'lt', 'gt']) p[m] = (c, v) => { write.filters.push(`${m}:${c}=${v}`); return p }
        return p
      },
      upsert: (value: unknown, options?: unknown) => {
        writes.push({ table, op: 'upsert', value, options, filters: [] })
        return Promise.resolve({ error: null })
      },
    }),
    rpc: async (name: string) => (name === 'vault_read_secret' ? { data: 'TOKEN', error: null } : { data: null, error: null }),
  }
  return { db: db as unknown as Db, writes }
}

const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {})

describe('syncAdInsights', () => {
  it('guarda diarios y totales y limpia el error', async () => {
    const { db, writes } = fakeDb({ ad_plans: [ad()], ad_accounts: [acct('acc1')] })
    const fetchInsights = vi.fn(async (_g, token: string, _c, _s, _u, daily: boolean) => {
      expect(token).toBe('TOKEN')
      return daily ? [row({ day: '2026-11-01', spend: 10 }), row({ day: '2026-11-02', spend: 20 })] : [row({ spend: 30, reach: 500 })]
    })
    await syncAdInsights({ db, graph: {} as never, fetchInsights }, now)
    const daily = writes.find((w) => w.table === 'ad_insights_daily' && w.op === 'upsert')!.value as { day: string; spend: number }[]
    expect(daily.map((d) => [d.day, d.spend])).toEqual([['2026-11-01', 10], ['2026-11-02', 20]])
    expect(writes.find((w) => w.table === 'ad_insights_totals')!.value).toMatchObject({ ad_plan_id: 'ad1', spend: 30, reach: 500, leads: null, date_start: '2026-11-01', date_stop: '2026-11-10' })
    expect(writes.find((w) => w.table === 'ad_plans')!.value).toMatchObject({ insights_error: null })
  })

  it('borra los días fuera del rango actual del anuncio', async () => {
    const { db, writes } = fakeDb({ ad_plans: [ad({ ends_on: '2026-11-05' })], ad_accounts: [acct('acc1')] })
    await syncAdInsights({ db, graph: {} as never, fetchInsights: vi.fn(async () => []) }, now)
    const deletes = writes.filter((w) => w.table === 'ad_insights_daily' && w.op === 'delete').flatMap((w) => w.filters)
    expect(deletes).toEqual(expect.arrayContaining(['eq:ad_plan_id=ad1', 'lt:day=2026-11-01', 'gt:day=2026-11-05']))
  })

  it('una fila con ceros reemplaza lo anterior', async () => {
    const { db, writes } = fakeDb({ ad_plans: [ad()], ad_accounts: [acct('acc1')] })
    await syncAdInsights({ db, graph: {} as never, fetchInsights: vi.fn(async () => [row({ spend: 0, reach: 0 })]) }, now)
    const w = writes.find((x) => x.table === 'ad_insights_totals')!
    expect(w.value).toMatchObject({ spend: 0, reach: 0 })
    expect(w.options).toBeUndefined()
  })

  it('una lectura vacía no borra los totales: solo crea la fila si no existe', async () => {
    const { db, writes } = fakeDb({ ad_plans: [ad()], ad_accounts: [acct('acc1')] })
    await syncAdInsights({ db, graph: {} as never, fetchInsights: vi.fn(async () => []) }, now)
    const w = writes.find((x) => x.table === 'ad_insights_totals')!
    expect(w.value).toMatchObject({ spend: null, reach: null, clicks: null })
    expect(w.options).toMatchObject({ ignoreDuplicates: true, onConflict: 'ad_plan_id' })
  })

  it('un token rechazado marca solo esa cuenta (con el token que falló) y no detiene a las demás', async () => {
    quiet()
    const { db, writes } = fakeDb({ ad_plans: [ad(), ad({ id: 'ad2', ad_account_id: 'acc2' })], ad_accounts: [acct('acc1'), acct('acc2')] })
    const fetchInsights = vi.fn(async () => {
      if (fetchInsights.mock.calls.length <= 2) throw new GraphError('Session expired', 400, 190)
      return [row({ day: '2026-11-01', spend: 1 })]
    })
    await syncAdInsights({ db, graph: {} as never, fetchInsights }, now)
    const mark = writes.find((w) => w.table === 'ad_accounts' && w.id === 'acc1')!
    expect(mark.value).toMatchObject({ status: 'needs_reconnect' })
    expect(mark.filters).toContain('access_token_secret_id=s-acc1')
    expect(writes.find((w) => w.table === 'ad_plans' && w.id === 'ad1')!.value).toMatchObject({ insights_error: expect.stringContaining('Reconecta') })
    expect(writes.some((w) => w.table === 'ad_insights_daily' && w.op === 'upsert')).toBe(true)
  })

  it('una fecha de vencimiento pasada no marca nada: decide la respuesta de Meta', async () => {
    const { db, writes } = fakeDb({ ad_plans: [ad()], ad_accounts: [acct('acc1', { token_expires_at: '2026-11-01T00:00:00Z' })] })
    const fetchInsights = vi.fn(async () => [row({ spend: 1 })])
    await syncAdInsights({ db, graph: {} as never, fetchInsights }, now)
    expect(fetchInsights).toHaveBeenCalled()
    expect(writes.some((w) => w.table === 'ad_accounts' && (w.value as { status?: string }).status)).toBe(false)
  })

  it('una cuenta por reconectar no llama a Meta', async () => {
    const { db, writes } = fakeDb({ ad_plans: [ad()], ad_accounts: [acct('acc1', { status: 'needs_reconnect' })] })
    const fetchInsights = vi.fn()
    await syncAdInsights({ db, graph: {} as never, fetchInsights }, now)
    expect(fetchInsights).not.toHaveBeenCalled()
    expect(writes.find((w) => w.table === 'ad_plans')!.value).toMatchObject({ insights_error: expect.stringContaining('Reconecta') })
  })

  it('el límite de Meta detiene esa cuenta sin pedir reconectar ni marcar sus anuncios como sincronizados', async () => {
    quiet()
    const { db, writes } = fakeDb({
      ad_plans: [ad(), ad({ id: 'ad1b' }), ad({ id: 'ad2', ad_account_id: 'acc2' })],
      ad_accounts: [acct('acc1'), acct('acc2')],
    })
    const seen: string[] = []
    const fetchInsights = vi.fn(async (_g, _t, campaign: string) => {
      seen.push(campaign)
      if (seen.length <= 2) throw new GraphError('Too many calls', 400, 80004)
      return [row({ day: '2026-11-01', spend: 1 })]
    })
    await syncAdInsights({ db, graph: {} as never, fetchInsights }, now)
    expect(seen).toHaveLength(4) // ad1 (2 llamadas), ad1b se salta, ad2 (2 llamadas)
    const mark = writes.find((w) => w.table === 'ad_accounts' && w.id === 'acc1')!
    expect(mark.value).toMatchObject({ rate_limited_until: '2026-11-10T18:15:00.000Z' })
    expect(mark.value).not.toHaveProperty('status')
    const ad1 = writes.find((w) => w.table === 'ad_plans' && w.id === 'ad1')!.value as Record<string, unknown>
    expect(ad1).not.toHaveProperty('insights_synced_at')
    expect(writes.some((w) => w.table === 'ad_plans' && w.id === 'ad1b')).toBe(false)
    expect(writes.find((w) => w.table === 'ad_plans' && w.id === 'ad2')!.value).toMatchObject({ insights_error: null })
  })

  it('una cuenta en espera se omite y no ocupa lugar en la vuelta', async () => {
    const { db } = fakeDb({
      ad_plans: [ad(), ad({ id: 'ad2', ad_account_id: 'acc2' })],
      ad_accounts: [acct('acc1', { rate_limited_until: '2026-11-10T18:10:00Z' }), acct('acc2')],
    })
    const fetchInsights = vi.fn(async () => [row({ spend: 1 })])
    await syncAdInsights({ db, graph: {} as never, fetchInsights }, now, 1)
    expect(fetchInsights).toHaveBeenCalledTimes(2)
  })

  it('otro error queda en el anuncio sin token y sin tocar el estado de la cuenta', async () => {
    const log = quiet()
    const { db, writes } = fakeDb({ ad_plans: [ad()], ad_accounts: [acct('acc1')] })
    const fetchInsights = vi.fn(async () => {
      throw new GraphError('Fallo https://x?access_token=TOKEN&a=1 y TOKEN', 500, 1)
    })
    await syncAdInsights({ db, graph: {} as never, fetchInsights }, now)
    const stored = (writes.find((w) => w.table === 'ad_plans')!.value as { insights_error: string }).insights_error
    expect(stored).not.toContain('TOKEN')
    expect(JSON.stringify(log.mock.calls)).not.toContain('TOKEN')
    expect(writes.some((w) => w.table === 'ad_accounts')).toBe(false)
    log.mockRestore()
  })

  it('nunca escribe en social_accounts', async () => {
    quiet()
    const { db, writes } = fakeDb({ ad_plans: [ad()], ad_accounts: [acct('acc1')] })
    await syncAdInsights({ db, graph: {} as never, fetchInsights: vi.fn(async () => { throw new GraphError('x', 400, 190) }) }, now)
    expect(writes.some((w) => w.table === 'social_accounts')).toBe(false)
  })
})
