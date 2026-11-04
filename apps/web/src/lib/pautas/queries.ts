import 'server-only'
import { createClient } from '@/lib/supabase/server'
import type { Pauta } from './calc'

const one = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null)
const num = (v: number | string | null | undefined) => (v === null || v === undefined ? null : Number(v))

const COLUMNS = 'id, brand_id, legacy_client, name, platform, internal, price, commission_pct, budget, starts_on, ends_on, manual_cost, cancelled, paid, paid_on, imported, created_at, brands(name, color)'

type Row = {
  id: string; brand_id: string | null; legacy_client: string | null; name: string; platform: string; internal: boolean; price: number | string
  commission_pct: number | string | null; budget: number | string | null; starts_on: string | null; ends_on: string | null; manual_cost: number | string | null
  cancelled: boolean; paid: boolean; paid_on: string | null; imported: boolean; created_at: string
  brands: { name: string; color: string } | { name: string; color: string }[] | null
}
type Cost = { pauta_id: string | null; cost: number | string | null; currency: string | null; campaigns: number | null; running: boolean | null }

function toPauta(r: Row, c: Cost | undefined): Pauta {
  const brand = one(r.brands)
  return {
    id: r.id, brandId: r.brand_id, client: brand?.name ?? r.legacy_client ?? '', color: brand?.color ?? null, name: r.name,
    platform: r.platform === 'google' ? 'google' : 'meta', internal: r.internal, price: Number(r.price), commissionPct: num(r.commission_pct),
    budget: num(r.budget), startsOn: r.starts_on, endsOn: r.ends_on, manualCost: num(r.manual_cost), cancelled: r.cancelled, paid: r.paid,
    paidOn: r.paid_on, imported: r.imported, cost: num(c?.cost), currency: c?.currency ?? 'MXN', campaigns: Number(c?.campaigns ?? 0),
    running: c?.running ?? null, createdAt: r.created_at,
  }
}

// La vista de costos no se puede incrustar (PostgREST no ve su relación): se lee aparte y se junta.
async function costsOf(ids: string[] | null): Promise<Map<string, Cost>> {
  const supabase = await createClient()
  const query = supabase.from('pauta_costs').select('pauta_id, cost, currency, campaigns, running')
  const { data } = ids ? await query.in('pauta_id', ids) : await query
  return new Map((data ?? []).map((c) => [c.pauta_id!, c]))
}

/** Todas las pautas (son pocas): los filtros y saldos se calculan aparte. */
export async function loadPautas(): Promise<Pauta[]> {
  const supabase = await createClient()
  const [{ data }, costs] = await Promise.all([
    supabase.from('pautas').select(COLUMNS).order('starts_on', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }),
    costsOf(null),
  ])
  return ((data ?? []) as unknown as Row[]).map((r) => toPauta(r, costs.get(r.id)))
}

export interface PautaForm extends Pauta { links: { account: string; campaign: string }[] }

export async function loadPauta(id: string): Promise<PautaForm | null> {
  const supabase = await createClient()
  const [{ data }, { data: links }, costs] = await Promise.all([
    supabase.from('pautas').select(COLUMNS).eq('id', id).maybeSingle(),
    supabase.from('pauta_campaigns').select('ad_account_external_id, campaign_id').eq('pauta_id', id),
    costsOf([id]),
  ])
  if (!data) return null
  return { ...toPauta(data as unknown as Row, costs.get(id)), links: (links ?? []).map((l) => ({ account: l.ad_account_external_id, campaign: l.campaign_id })) }
}

export interface CampaignChoice { account: string; accountName: string; brandIds: string[]; campaign: string; name: string; running: boolean }

/** Campañas de Meta que Planner ya lee, con las marcas de su cuenta publicitaria. */
export async function loadCampaignChoices(): Promise<CampaignChoice[]> {
  const supabase = await createClient()
  const [{ data: accounts }, { data: campaigns }] = await Promise.all([
    supabase.from('ad_accounts').select('external_id, name, brand_id'),
    supabase.from('ad_campaign_state').select('ad_account_external_id, campaign_id, name, running'),
  ])
  const byAccount = new Map<string, { name: string; brands: string[] }>()
  for (const a of accounts ?? []) {
    const entry = byAccount.get(a.external_id) ?? { name: a.name, brands: [] }
    if (a.brand_id && !entry.brands.includes(a.brand_id)) entry.brands.push(a.brand_id)
    byAccount.set(a.external_id, entry)
  }
  // Los ids de Meta crecen con el tiempo: el más grande es la campaña más nueva.
  const newest = (a: string, b: string) => b.length - a.length || (b > a ? 1 : b < a ? -1 : 0)
  return [...(campaigns ?? [])].sort((a, b) => newest(a.campaign_id, b.campaign_id)).map((c) => ({
    account: c.ad_account_external_id, accountName: byAccount.get(c.ad_account_external_id)?.name ?? c.ad_account_external_id,
    brandIds: byAccount.get(c.ad_account_external_id)?.brands ?? [], campaign: c.campaign_id, name: c.name || c.campaign_id, running: c.running,
  }))
}
