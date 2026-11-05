import type { Db } from '@programador/db'
import { fetchCampaignInsights, shiftDay, type GraphClient } from '@programador/publishers'
import { loadAdAccountGroups, withAdAccountToken } from './ad-account-groups'
import { safeLocalDay } from './sync-ad-spend'

const PAUTAS_PER_RUN = 5
const OPEN_EVERY_MS = 60 * 60_000
// Meta revisa el gasto unos días: una pauta que terminó hace poco se sigue releyendo.
const SETTLE_DAYS = 3
const TEAM_TZ = 'America/Mexico_City'

export interface PautaToSync { id: string; starts_on: string; ends_on: string | null; spend_synced_at: string | null }

/** Las que nunca se leyeron (o cambiaron), y las abiertas cada hora. Lo más atrasado primero. */
export function duePautas(pautas: PautaToSync[], now: Date, limit = PAUTAS_PER_RUN): PautaToSync[] {
  const today = safeLocalDay(now, TEAM_TZ)
  const open = (p: PautaToSync) => !p.ends_on || p.ends_on >= shiftDay(today, -SETTLE_DAYS)
  const last = (p: PautaToSync) => (p.spend_synced_at ? Date.parse(p.spend_synced_at) : 0)
  return pautas
    .filter((p) => p.starts_on <= today && (!p.spend_synced_at || (open(p) && now.getTime() - last(p) >= OPEN_EVERY_MS)))
    .sort((a, b) => last(a) - last(b))
    .slice(0, limit)
}

/**
 * Trae de Meta el gasto diario de las campañas de cada pauta en todo su rango y lo guarda en ad_spend_daily,
 * que es de donde sale el costo (vista pauta_costs). Solo lectura en Meta.
 */
export async function syncPautaSpend({ db, graph }: { db: Db; graph: GraphClient }, now = new Date()): Promise<void> {
  const { data: links, error: linksError } = await db.from('pauta_campaigns').select('pauta_id, ad_account_external_id, campaign_id')
  if (linksError) throw linksError
  if (!links?.length) return
  const { data: pautas, error } = await db
    .from('pautas')
    .select('id, starts_on, ends_on, spend_synced_at')
    .eq('platform', 'meta')
    .eq('cancelled', false)
    .not('starts_on', 'is', null)
    .in('id', [...new Set(links.map((l) => l.pauta_id))])
  if (error) throw error
  const due = duePautas((pautas ?? []) as PautaToSync[], now)
  if (!due.length) return

  const groups = new Map((await loadAdAccountGroups(db, now)).map((g) => [g.externalId, g]))
  const { data: states } = await db.from('ad_account_state').select('ad_account_external_id, currency, timezone_name')
  const { data: names } = await db.from('ad_campaign_state').select('ad_account_external_id, campaign_id, name')
  const stateOf = new Map((states ?? []).map((s) => [s.ad_account_external_id, s]))
  const nameOf = new Map((names ?? []).map((n) => [`${n.ad_account_external_id}|${n.campaign_id}`, n.name]))

  for (const pauta of due) {
    let ok = true
    for (const link of links.filter((l) => l.pauta_id === pauta.id)) {
      const group = groups.get(link.ad_account_external_id)
      if (!group) { ok = false; continue }
      const state = stateOf.get(link.ad_account_external_id)
      const today = safeLocalDay(now, state?.timezone_name)
      const until = pauta.ends_on && pauta.ends_on < today ? pauta.ends_on : today
      const result = await withAdAccountToken(db, group, async (token) => {
        const rows = await fetchCampaignInsights(graph, token, link.campaign_id, pauta.starts_on, until, true)
        const spend = rows.filter((r) => r.day && r.spend !== null)
        if (spend.length) {
          const { error: upsertError } = await db.from('ad_spend_daily').upsert(
            spend.map((r) => ({
              ad_account_external_id: link.ad_account_external_id, campaign_id: link.campaign_id, day: r.day!, spend: r.spend!,
              currency: state?.currency ?? 'MXN', campaign_name: (nameOf.get(`${link.ad_account_external_id}|${link.campaign_id}`) ?? '').slice(0, 200),
            })),
            { onConflict: 'ad_account_external_id,campaign_id,day' },
          )
          if (upsertError) throw upsertError
        }
        return { overQuota: false }
      }, now, 'sync-pauta-spend')
      if (!result.ok) ok = false
    }
    // Si algo falló, se reintenta en la siguiente vuelta.
    if (ok) {
      const { error: markError } = await db.from('pautas').update({ spend_synced_at: now.toISOString() }).eq('id', pauta.id)
      if (markError) throw markError
    }
  }
}
