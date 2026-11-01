import type { Db } from '@programador/db'
import { AD_ACCOUNT_STATUS, AD_CAMPAIGN_STATUS } from '@programador/publishers/rules'
import { sanitize, shiftDay } from '@programador/publishers'
import { truncate } from '../notify/telegram'
import { safeLocalDay } from './sync-ad-spend'

const TEAM_TZ = 'America/Mexico_City'
const SLOTS = [10, 18] as const
const SLOT_WINDOW_MIN = 120
const STALE_MS = 3 * 3_600_000
const SHOW_AGE_MS = 90 * 60_000
const STOPPED_RECENT_MS = 3 * 86_400_000
const PLAN_ENDED_DAYS = 7
const THRESHOLDS = [80, 100] as const
const MAX_NAME = 120
const PAGE = 1000
const AD_KINDS = ['ad_baseline', 'ad_summary', 'ad_cap', 'ad_plan_budget', 'ad_account_problem', 'ad_campaign_stopped']

export interface NoticeKey {
  kind: string
  entity: string
  threshold: number
}
export interface AdNotice extends NoticeKey {
  text: string
}

export interface AccountInfo { externalId: string; name: string; brands: string[] }
export interface AccountState { ad_account_external_id: string; currency: string | null; timezone_name: string | null; account_status: number | null; balance: number | string | null; synced_at: string | null }
export interface CampaignState { ad_account_external_id: string; campaign_id: string; name: string; effective_status: string; stop_time: string | null; running: boolean; stopped_at: string | null }
export interface SpendRow { ad_account_external_id: string; campaign_id: string; day: string; spend: number | string; currency: string; campaign_name: string }
export interface CapRow { ad_account_external_id: string; campaign_id: string; monthly_cap: number | string; updated_at: string }
export interface PlanRow { id: string; name: string; budgetType: 'daily' | 'total'; budget: number; startsOn: string; endsOn: string | null; externalId: string; currency: string; spend: number | null; timezone: string }
export interface SentRow extends NoticeKey { sent_at: string }

export interface AlertInput {
  accounts: AccountInfo[]
  states: AccountState[]
  campaigns: CampaignState[]
  spend: SpendRow[]
  caps: CapRow[]
  plans: PlanRow[]
  sent: SentRow[]
  siteUrl?: string
}

export function formatMoney(amount: number, currency: string): string {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency, currencyDisplay: currency === 'MXN' ? 'narrowSymbol' : 'code' }).format(amount)
}

const DAY_MS = 86_400_000
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)

/** Misma cuenta que lib/planning/results del panel: lo que se debería haber gastado hasta hoy. */
export function plannedToDate(p: Pick<PlanRow, 'budgetType' | 'budget' | 'startsOn' | 'endsOn'>, today: string): number {
  if (p.budgetType === 'total') return p.budget
  if (today < p.startsOn) return 0
  const end = p.endsOn && p.endsOn < today ? p.endsOn : today
  return p.budget * (daysBetween(p.startsOn, end) + 1)
}

const short = (name: string) => truncate(name || 'Sin nombre', MAX_NAME)
const whose = (a: AccountInfo) => `${short(a.name)}${a.brands.length ? ` · ${a.brands.join(' / ')}` : ''}`
const key = (k: NoticeKey) => `${k.kind}|${k.entity}|${k.threshold}`

/** Qué hay que avisar, qué se registra sin enviar y qué llaves se rearman. Sin efectos. */
export function computeAlerts({ accounts, states, campaigns, spend, caps, plans, sent, siteUrl }: AlertInput, now: Date): { alerts: AdNotice[]; silent: NoticeKey[]; rearm: NoticeKey[] } {
  const panel = siteUrl ? `${siteUrl.replace(/\/+$/, '')}/estadisticas?tab=anuncios` : null
  const stateOf = new Map(states.map((s) => [s.ad_account_external_id, s]))
  const taken = new Set(sent.map(key))
  const rearm: NoticeKey[] = []
  const silent: NoticeKey[] = []
  const ranked: { rank: number; notice: AdNotice }[] = []
  const release = (row: SentRow) => { rearm.push({ kind: row.kind, entity: row.entity, threshold: row.threshold }); taken.delete(key(row)) }

  const baselined = new Set(sent.filter((s) => s.kind === 'ad_baseline').map((s) => s.entity))
  const ready = accounts.filter((a) => stateOf.get(a.externalId)?.synced_at)
  const fresh = new Set(ready.filter((a) => !baselined.has(a.externalId)).map((a) => a.externalId))
  const push = (externalId: string, rank: number, notice: AdNotice) => {
    if (fresh.has(externalId)) silent.push({ kind: notice.kind, entity: notice.entity, threshold: notice.threshold })
    else ranked.push({ rank, notice })
  }
  const cross = (kind: string, entity: string, ratio: number, externalId: string, text: (t: number) => string) => {
    const crossed = THRESHOLDS.filter((t) => ratio >= t && !taken.has(key({ kind, entity, threshold: t })))
    if (!crossed.length) return
    const top = crossed.at(-1)!
    // Si cruzó los dos a la vez, solo se avisa el mayor.
    for (const t of crossed) if (t !== top) silent.push({ kind, entity, threshold: t })
    push(externalId, top === 100 ? 1 : 2, { kind, entity, threshold: top, text: text(top) })
  }

  for (const account of ready) {
    const id = account.externalId
    const state = stateOf.get(id)!
    const tz = state.timezone_name
    const today = safeLocalDay(now, tz)
    const month = today.slice(0, 7)

    const status = state.account_status
    if (status === 1) {
      for (const row of sent) if (row.kind === 'ad_account_problem' && row.entity === id) release(row)
    } else if (status !== null && !taken.has(key({ kind: 'ad_account_problem', entity: id, threshold: status }))) {
      const info = AD_ACCOUNT_STATUS[status] ?? { label: `Estado ${status}`, meaning: 'Conviene revisarla en Meta.' }
      const balance = state.balance === null ? 0 : Number(state.balance)
      push(id, 0, {
        kind: 'ad_account_problem', entity: id, threshold: status,
        text: [`🚨 Problema con una cuenta publicitaria`, whose(account), `${info.label}: ${info.meaning}`, balance > 0 && state.currency ? `Por pagar: ${formatMoney(balance, state.currency)}` : null, panel].filter(Boolean).join('\n'),
      })
    }

    const ofAccount = spend.filter((r) => r.ad_account_external_id === id && r.day.slice(0, 7) === month)
    for (const cap of caps.filter((c) => c.ad_account_external_id === id)) {
      const limit = Number(cap.monthly_cap)
      const rows = ofAccount.filter((r) => r.campaign_id === cap.campaign_id)
      const spent = rows.reduce((total, r) => total + Number(r.spend), 0)
      const entity = `${id}:${cap.campaign_id}:${month}`
      // Una revisión de Meta sola no rearma: el aviso vuelve si el tope cambió después.
      for (const row of sent) {
        if (row.kind === 'ad_cap' && row.entity === entity && Date.parse(cap.updated_at) > Date.parse(row.sent_at) && spent < (limit * row.threshold) / 100) release(row)
      }
      const name = short(campaigns.find((c) => c.ad_account_external_id === id && c.campaign_id === cap.campaign_id)?.name ?? rows[0]?.campaign_name ?? cap.campaign_id)
      const currency = state.currency ?? rows[0]?.currency ?? 'MXN'
      cross('ad_cap', entity, (spent / limit) * 100, id, (t) => [
        t === 100 ? '🚨 Esta campaña llegó a su tope del mes' : '⚠️ Esta campaña va al 80% de su tope del mes',
        name,
        whose(account),
        `Lleva ${formatMoney(spent, currency)} de ${formatMoney(limit, currency)} (estimado)`,
        t === 100 ? 'Sigue corriendo: aquí no se pausa nada. Si hay que detenerla, es en Meta.' : null,
        panel,
      ].filter(Boolean).join('\n'))
    }

    for (const campaign of campaigns.filter((c) => c.ad_account_external_id === id && c.stopped_at)) {
      const at = Date.parse(campaign.stopped_at!)
      if (now.getTime() - at > STOPPED_RECENT_MS) continue
      const entity = `${id}:${campaign.campaign_id}`
      const threshold = Math.floor(at / 1000)
      if (taken.has(key({ kind: 'ad_campaign_stopped', entity, threshold }))) continue
      if (campaign.running) continue
      const finished = campaign.effective_status === 'ACTIVE' && campaign.stop_time
      const label = finished ? 'Llegó a su fecha de fin' : AD_CAMPAIGN_STATUS[campaign.effective_status] ?? campaign.effective_status
      push(id, 3, { kind: 'ad_campaign_stopped', entity, threshold, text: ['⏸️ Esta campaña dejó de correr', short(campaign.name), whose(account), `Estado: ${label}`, panel].filter(Boolean).join('\n') })
    }
  }

  const byExternal = new Map(ready.map((a) => [a.externalId, a]))
  for (const plan of plans) {
    const account = byExternal.get(plan.externalId)
    // El presupuesto está en MXN: con otra moneda no se compara.
    if (!account || plan.currency !== 'MXN' || plan.spend === null) continue
    const today = safeLocalDay(now, plan.timezone)
    if (plan.startsOn > today) continue
    if (plan.endsOn && plan.endsOn < shiftDay(today, -PLAN_ENDED_DAYS)) continue
    const planned = plannedToDate(plan, today)
    if (planned <= 0) continue
    cross('ad_plan_budget', plan.id, (plan.spend / planned) * 100, plan.externalId, (t) => [
      t === 100 ? '🚨 Este anuncio ya gastó lo planeado' : '⚠️ Este anuncio va al 80% de lo planeado',
      short(plan.name),
      whose(account),
      `Lleva ${formatMoney(plan.spend!, 'MXN')} de ${formatMoney(planned, 'MXN')} planeados a hoy (estimado)`,
      panel,
    ].filter(Boolean).join('\n'))
  }

  for (const id of fresh) silent.push({ kind: 'ad_baseline', entity: id, threshold: 0 })
  return { alerts: ranked.sort((a, b) => a.rank - b.rank).map((r) => r.notice), silent, rearm }
}

const zoned = (now: Date) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TEAM_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map((p) => [p.type, p.value]))
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}

/** El horario vigente: si el worker estuvo caído, solo dentro de las 2 horas siguientes. */
export function dueSlot(now: Date): { hour: 10 | 18; entity: string } | null {
  const { day, minutes } = zoned(now)
  for (const hour of SLOTS) {
    if (minutes >= hour * 60 && minutes < hour * 60 + SLOT_WINDOW_MIN) return { hour, entity: `${day}:${hour}` }
  }
  return null
}

const ageText = (ms: number) => {
  const minutes = Math.round(ms / 60_000)
  return minutes < 60 ? `${minutes} min` : `${Math.round(minutes / 60)} h`
}

export const isStale = (state: Pick<AccountState, 'synced_at'>, now: Date) => !state.synced_at || now.getTime() - Date.parse(state.synced_at) > STALE_MS

/** null = nadie gastó y no hay nada que decir. */
export function buildSummary(slot: 10 | 18, input: Pick<AlertInput, 'accounts' | 'states' | 'spend'>, now: Date): string | null {
  const stateOf = new Map(input.states.map((s) => [s.ad_account_external_id, s]))
  const blocks: string[] = []
  const totals = new Map<string, number>()
  const stale: string[] = []
  for (const account of input.accounts) {
    const state = stateOf.get(account.externalId)
    if (!state) continue
    if (isStale(state, now)) {
      stale.push(`${short(account.name)} (${state.synced_at ? `última lectura hace ${ageText(now.getTime() - Date.parse(state.synced_at))}` : 'sin lecturas'})`)
      continue
    }
    const today = safeLocalDay(now, state.timezone_name)
    const day = slot === 10 ? shiftDay(today, -1) : today
    const rows = input.spend.filter((r) => r.ad_account_external_id === account.externalId && r.day === day && Number(r.spend) > 0).sort((a, b) => Number(b.spend) - Number(a.spend))
    if (!rows.length) continue
    const currency = rows[0]!.currency
    const total = rows.reduce((sum, r) => sum + Number(r.spend), 0)
    totals.set(currency, (totals.get(currency) ?? 0) + total)
    const age = now.getTime() - Date.parse(state.synced_at!)
    blocks.push([
      `${whose(account)}: ${formatMoney(total, currency)}${age > SHOW_AGE_MS ? ` (datos de hace ${ageText(age)})` : ''}`,
      ...rows.map((r) => `  • ${short(r.campaign_name)}: ${formatMoney(Number(r.spend), r.currency)}`),
    ].join('\n'))
  }
  if (!blocks.length && !stale.length) return null
  const notice = stale.length ? `⚠️ Sin datos recientes, no se incluye: ${stale.join(', ')}` : null
  if (!blocks.length) return [`📊 Hoy no hay resumen de las ${slot}:00`, notice].join('\n')
  const totalLine = `Total: ${[...totals].map(([currency, amount]) => formatMoney(amount, currency)).join(' + ')}`
  return [
    slot === 10 ? '📊 Lo que se gastó ayer en anuncios' : '📊 Lo que va de hoy en anuncios',
    totalLine,
    '',
    blocks.join('\n\n'),
    '',
    notice,
    'Cifras estimadas: Meta puede ajustarlas unos 2 días.',
  ].filter((part) => part !== null).join('\n')
}

interface LoaderDeps {
  db: Db
  siteUrl?: string
  /** Trae datos frescos antes de un resumen con datos viejos. */
  refreshSpend?: () => Promise<void>
  log?: Pick<Console, 'error'>
}

const one = <T>(value: T | T[] | null | undefined): T | null => (Array.isArray(value) ? value[0] ?? null : value ?? null)

async function loadCore(db: Db, now: Date) {
  const { data: rows, error } = await db.from('ad_accounts').select('external_id, name, created_at, brands(name)')
  if (error) throw error
  const accounts = new Map<string, AccountInfo>()
  for (const row of [...(rows ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const account = accounts.get(row.external_id) ?? { externalId: row.external_id, name: row.name, brands: [] }
    const brand = one(row.brands)?.name
    if (brand && !account.brands.includes(brand)) account.brands.push(brand)
    accounts.set(row.external_id, account)
  }
  const { data: states, error: statesError } = await db.from('ad_account_state').select('ad_account_external_id, currency, timezone_name, account_status, balance, synced_at')
  if (statesError) throw statesError
  // Mes completo en cualquier zona: un día de más no estorba.
  const from = `${shiftDay(safeLocalDay(now, 'UTC'), -40)}`
  const spend: SpendRow[] = []
  for (let page = 0; page < 10; page++) {
    const { data, error: spendError } = await db.from('ad_spend_daily').select('ad_account_external_id, campaign_id, day, spend, currency, campaign_name').gte('day', from).order('day').order('campaign_id').range(page * PAGE, (page + 1) * PAGE - 1)
    if (spendError) throw spendError
    spend.push(...((data ?? []) as SpendRow[]))
    if ((data ?? []).length < PAGE) break
  }
  return { accounts: [...accounts.values()], states: (states ?? []) as AccountState[], spend }
}

/** Avisos de anuncios para esta corrida. Registra lo silencioso y rearma lo que toca. */
export function createAdNotices({ db, siteUrl, refreshSpend, log = console }: LoaderDeps) {
  return async (now = new Date()): Promise<{ alerts: AdNotice[]; summary: AdNotice | null }> => {
    let core = await loadCore(db, now)
    if (!core.accounts.length) return { alerts: [], summary: null }

    const [campaigns, caps, plans, sent] = await Promise.all([
      db.from('ad_campaign_state').select('ad_account_external_id, campaign_id, name, effective_status, stop_time, running, stopped_at'),
      db.from('ad_campaign_caps').select('ad_account_external_id, campaign_id, monthly_cap, updated_at'),
      db.from('ad_plans')
        .select('id, name, budget_type, budget_mxn, starts_on, ends_on, ad_accounts(external_id, currency), brands(timezone), ad_insights_totals(spend)')
        .not('meta_campaign_id', 'is', null)
        .not('ad_account_id', 'is', null),
      db.from('notifications_sent').select('kind, entity, threshold, sent_at').in('kind', AD_KINDS),
    ])
    for (const result of [campaigns, caps, plans, sent]) if (result.error) throw result.error

    const planRows: PlanRow[] = (plans.data ?? []).flatMap((p) => {
      const account = one(p.ad_accounts)
      if (!account) return []
      const spend = one(p.ad_insights_totals)?.spend
      return [{
        id: p.id, name: p.name, budgetType: p.budget_type as PlanRow['budgetType'], budget: Number(p.budget_mxn), startsOn: p.starts_on, endsOn: p.ends_on,
        externalId: account.external_id, currency: account.currency, spend: spend === null || spend === undefined ? null : Number(spend), timezone: one(p.brands)?.timezone ?? TEAM_TZ,
      }]
    })
    const sentRows = (sent.data ?? []) as SentRow[]
    const { alerts, silent, rearm } = computeAlerts({ ...core, campaigns: (campaigns.data ?? []) as CampaignState[], caps: (caps.data ?? []) as CapRow[], plans: planRows, sent: sentRows, siteUrl }, now)

    for (const k of rearm) {
      const { error } = await db.from('notifications_sent').delete().eq('kind', k.kind).eq('entity', k.entity).eq('threshold', k.threshold)
      if (error) log.error('[telegram] no se pudo rearmar:', error.message)
    }
    if (silent.length) {
      const { error } = await db.from('notifications_sent').upsert(silent, { onConflict: 'kind,entity,threshold', ignoreDuplicates: true })
      if (error) throw error
    }

    const slot = dueSlot(now)
    if (!slot || sentRows.some((s) => s.kind === 'ad_summary' && s.entity === slot.entity)) return { alerts, summary: null }
    if (refreshSpend && core.states.some((s) => isStale(s, now))) {
      try {
        await refreshSpend()
      } catch (err) {
        log.error('[telegram] no se pudo refrescar el gasto:', sanitize(err instanceof Error ? err.message : String(err)))
      }
      core = await loadCore(db, now)
    }
    const text = buildSummary(slot.hour, core, now)
    const summaryKey = { kind: 'ad_summary', entity: slot.entity, threshold: 0 }
    if (text === null) {
      // Nadie gastó: el horario queda atendido.
      const { error } = await db.from('notifications_sent').upsert([summaryKey], { onConflict: 'kind,entity,threshold', ignoreDuplicates: true })
      if (error) throw error
      return { alerts, summary: null }
    }
    return { alerts, summary: { ...summaryKey, text } }
  }
}

export type AdNotices = ReturnType<typeof createAdNotices>
