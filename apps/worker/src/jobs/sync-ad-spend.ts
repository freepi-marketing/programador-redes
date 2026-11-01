import type { Db } from '@programador/db'
import { adMonitor, localDay, shiftDay, type CampaignSnapshot, type GraphClient } from '@programador/publishers'
import { loadAdAccountGroups, withAdAccountToken } from './ad-account-groups'

const EVERY_MS = 55 * 60_000
const ACCOUNTS_PER_RUN = 20
// IN_PROCESS es transitorio: Meta lo pone mientras aplica un cambio.
const RUNNING = new Set(['ACTIVE', 'IN_PROCESS'])
const PARTIAL = 'Lectura parcial de Meta; el gasto puede estar incompleto.'

export function isRunning(c: Pick<CampaignSnapshot, 'effectiveStatus' | 'stopTime'>, now: Date): boolean {
  if (!RUNNING.has(c.effectiveStatus)) return false
  return !c.stopTime || Number.isNaN(Date.parse(c.stopTime)) || Date.parse(c.stopTime) > now.getTime()
}

export function safeLocalDay(now: Date, timeZone: string | null | undefined): string {
  try {
    return localDay(now, timeZone || 'UTC')
  } catch {
    return localDay(now, 'UTC')
  }
}

/** Mes corriente, semana completa y los días que Meta aún revisa, aunque el mes acabe de cambiar. */
export function spendRange(today: string): { since: string; until: string } {
  const first = `${today.slice(0, 8)}01`
  const weekAgo = shiftDay(today, -7)
  return { since: first < weekAgo ? first : weekAgo, until: today }
}

/** 2 lecturas seguidas para dar por detenida: Meta puede parpadear entre estados. */
export function stopReads(previous: { running: boolean; not_running_reads: number } | undefined, running: boolean): { reads: number; stoppedNow: boolean } {
  if (running) return { reads: 0, stoppedNow: false }
  if (previous?.running) return { reads: 1, stoppedNow: false }
  if (previous?.not_running_reads === 1) return { reads: 2, stoppedNow: true }
  return { reads: 2, stoppedNow: false }
}

interface PriorCampaign {
  campaign_id: string
  name: string
  running: boolean
  stopped_at: string | null
  not_running_reads: number
}

/** Trae gasto y estado de cada cuenta publicitaria única. Solo GET en Meta y nunca toca lo programado. */
export async function syncAdSpend({ db, graph }: { db: Db; graph: GraphClient }, now = new Date()): Promise<void> {
  const groups = await loadAdAccountGroups(db, now)
  if (!groups.length) return
  const { data: states, error: statesError } = await db.from('ad_account_state').select('ad_account_external_id, attempted_at')
  if (statesError) throw statesError
  const attempted = new Map((states ?? []).map((s) => [s.ad_account_external_id, s.attempted_at ? Date.parse(s.attempted_at) : 0]))
  const last = (id: string) => attempted.get(id) ?? 0
  const due = groups.filter((g) => now.getTime() - last(g.externalId) >= EVERY_MS).sort((a, b) => last(a.externalId) - last(b.externalId)).slice(0, ACCOUNTS_PER_RUN)

  for (const group of due) {
    const stamp = now.toISOString()
    const externalId = group.externalId
    const result = await withAdAccountToken(db, group, async (token) => {
      const monitor = adMonitor(graph, token, externalId)
      const account = await monitor.account()
      const accountRow = {
        ad_account_external_id: externalId,
        currency: account.currency,
        timezone_name: account.timezoneName,
        account_status: account.accountStatus,
        amount_spent: account.amountSpent,
        spend_cap: account.spendCap,
        balance: account.balance,
        attempted_at: stamp,
      }
      const saveAccount = async (extra: Record<string, unknown>) => {
        const { error } = await db.from('ad_account_state').upsert({ ...accountRow, ...extra }, { onConflict: 'ad_account_external_id' })
        if (error) throw error
      }
      if (monitor.overQuota()) {
        await saveAccount({})
        return { overQuota: true }
      }

      const { since, until } = spendRange(safeLocalDay(now, account.timezoneName))
      const read = await monitor.campaignSpend(since, until)
      // Meta puede repetir una fila entre páginas y un upsert no acepta la misma llave dos veces.
      const spend = [...new Map(read.rows.map((r) => [`${r.campaignId}|${r.day}`, r])).values()]
      if (spend.length) {
        const { error } = await db.from('ad_spend_daily').upsert(
          spend.map((r) => ({ ad_account_external_id: externalId, campaign_id: r.campaignId, day: r.day, spend: r.spend, currency: r.currency, campaign_name: r.campaignName.slice(0, 200) })),
          { onConflict: 'ad_account_external_id,campaign_id,day' },
        )
        if (error) throw error
      }

      // Con la lectura entera, lo que ya no viene es que Meta lo revisó a cero.
      if (read.complete) {
        const { data: stored, error: storedError } = await db.from('ad_spend_daily').select('campaign_id, day').eq('ad_account_external_id', externalId).gte('day', since).lte('day', until)
        if (storedError) throw storedError
        const returned = new Set(spend.map((r) => `${r.campaignId}|${r.day}`))
        for (const row of stored ?? []) {
          if (returned.has(`${row.campaign_id}|${row.day}`)) continue
          const { error } = await db.from('ad_spend_daily').delete().eq('ad_account_external_id', externalId).eq('campaign_id', row.campaign_id).eq('day', row.day)
          if (error) throw error
        }
      }

      const listed = await monitor.campaigns(account.currency)
      const complete = listed.complete
      const campaigns = [...new Map(listed.campaigns.map((c) => [c.id, c])).values()]
      const { data: prior, error: priorError } = await db.from('ad_campaign_state').select('campaign_id, name, running, stopped_at, not_running_reads').eq('ad_account_external_id', externalId)
      if (priorError) throw priorError
      const before = new Map(((prior ?? []) as PriorCampaign[]).map((c) => [c.campaign_id, c]))
      const seen = new Set(campaigns.map((c) => c.id))
      const rows = campaigns.map((c) => {
        const running = isRunning(c, now)
        const previous = before.get(c.id)
        const { reads, stoppedNow } = stopReads(previous, running)
        return {
          ad_account_external_id: externalId,
          campaign_id: c.id,
          name: c.name.slice(0, 200),
          effective_status: c.effectiveStatus,
          daily_budget: c.dailyBudget,
          lifetime_budget: c.lifetimeBudget,
          stop_time: c.stopTime,
          running,
          not_running_reads: reads,
          stopped_at: stoppedNow ? stamp : previous?.stopped_at ?? null,
          synced_at: stamp,
        }
      })
      // Meta no lista las borradas: si la lista está entera, una que corría y ya no aparece se detuvo.
      // Una lista vacía con campañas que corrían se parece más a una falla de lectura: no se concluye nada.
      const vanished = complete && campaigns.length ? [...before.values()].filter((c) => (c.running || c.not_running_reads === 1) && !seen.has(c.campaign_id)) : []
      const missing = vanished.map((c) => {
        const { reads, stoppedNow } = stopReads(c, false)
        return {
          ad_account_external_id: externalId, campaign_id: c.campaign_id, name: c.name, effective_status: 'NOT_LISTED',
          daily_budget: null, lifetime_budget: null, stop_time: null, running: false, not_running_reads: reads, stopped_at: stoppedNow ? stamp : c.stopped_at, synced_at: stamp,
        }
      })
      if (rows.length || missing.length) {
        const { error } = await db.from('ad_campaign_state').upsert([...rows, ...missing], { onConflict: 'ad_account_external_id,campaign_id' })
        if (error) throw error
      }
      // Una lectura trunca no cuenta como fresca: el resumen dirá que no hay datos recientes.
      if (!read.complete) {
        await saveAccount({ error: PARTIAL })
        return { overQuota: monitor.overQuota() }
      }
      await saveAccount({ synced_at: stamp, error: null })
      const { error: stampError } = await db.from('ad_accounts').update({ last_synced_at: stamp, last_error: null }).eq('external_id', externalId)
      if (stampError) console.error(`[sync-ad-spend] ${externalId}:`, stampError.message)
      return { overQuota: monitor.overQuota() }
    }, now, 'sync-ad-spend')
    if (!result.ok && result.error) {
      const { error } = await db.from('ad_account_state').upsert({ ad_account_external_id: externalId, attempted_at: stamp, error: result.error }, { onConflict: 'ad_account_external_id' })
      if (error) console.error(`[sync-ad-spend] ${externalId}:`, error.message)
    }
  }
}
