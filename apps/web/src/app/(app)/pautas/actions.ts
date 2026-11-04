'use server'

import { revalidatePath } from 'next/cache'
import { readSecret } from '@programador/db'
import { getCampaignDetails, isMetaRateLimit, isMetaTokenError } from '@programador/publishers'
import { metaClient } from '@/lib/meta'
import { pautaFromMeta, type FromMeta } from '@/lib/pautas/from-meta'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'
import { dbErrorMessage } from '@/lib/posts/errors'

export interface PautaInput {
  id: string | null
  brandId: string
  name: string
  platform: 'meta' | 'google'
  internal: boolean
  price: number
  commissionPct: number | null
  budget: number | null
  startsOn: string
  endsOn: string | null
  manualCost: number | null
  cancelled: boolean
  paid: boolean
  paidOn: string | null
  campaigns: { account: string; campaign: string }[]
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const money = (n: number | null) => n === null || (Number.isFinite(n) && n >= 0)

/** null si está bien; si no, el primer problema en palabras. */
export async function checkPauta(p: PautaInput): Promise<string | null> {
  if (!p.brandId) return 'Elige la marca.'
  if (!p.name.trim()) return 'Escribe el nombre de la pauta.'
  if (!Number.isFinite(p.price) || p.price < 0) return 'El precio no es válido.'
  if (!p.internal && p.commissionPct !== null && (!Number.isFinite(p.commissionPct) || p.commissionPct < -100 || p.commissionPct > 100)) return 'El % de comisión va de -100 a 100.'
  if (!money(p.budget)) return 'El presupuesto no es válido.'
  if (!money(p.manualCost)) return 'El costo no es válido.'
  if (!DAY.test(p.startsOn)) return 'Elige la fecha de inicio.'
  if (p.endsOn && (!DAY.test(p.endsOn) || p.endsOn < p.startsOn)) return 'La fecha de fin no puede ser antes del inicio.'
  if (p.paidOn && !DAY.test(p.paidOn)) return 'La fecha de pago no es válida.'
  return null
}

export async function savePauta(p: PautaInput): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const problem = await checkPauta(p)
  if (problem) return { ok: false, error: problem }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('save_pauta', {
    // null crea una nueva: la función lo acepta aunque el tipo generado pida texto.
    p_id: p.id as string,
    p_data: {
      brand_id: p.brandId, name: p.name.trim(), platform: p.platform, internal: p.internal, price: p.price,
      commission_pct: p.internal ? null : p.commissionPct, budget: p.budget, starts_on: p.startsOn, ends_on: p.endsOn,
      manual_cost: p.manualCost, cancelled: p.cancelled, paid: p.internal ? false : p.paid, paid_on: p.internal || !p.paid ? null : p.paidOn,
    },
    // Google no tiene campañas ligadas: su costo es manual.
    p_campaigns: p.platform === 'meta' ? p.campaigns : [],
  })
  if (error || !data) return { ok: false, error: dbErrorMessage(error) }
  revalidatePath('/pautas')
  return { ok: true, id: data }
}

export async function deletePauta(id: string): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient()
  const { error } = await supabase.from('pautas').delete().eq('id', id)
  revalidatePath('/pautas')
  return error ? { ok: false, error: dbErrorMessage(error) } : { ok: true }
}

export type FromMetaResult = { ok: true; pauta: FromMeta; account: string; campaign: string } | { ok: false; error: string }

/** Lee la campaña en Meta (solo lectura) para llenar el formulario. */
export async function importFromMeta(account: string, campaign: string): Promise<FromMetaResult> {
  // RLS: solo el equipo ve la cuenta; el token se lee con el service role.
  const supabase = await createClient()
  const { data: visible } = await supabase.from('ad_accounts').select('id').eq('external_id', account).limit(1)
  if (!visible?.length) return { ok: false, error: 'Cuenta publicitaria no encontrada.' }
  const service = createService()
  const [{ data: rows }, { data: state }] = await Promise.all([
    service.from('ad_accounts').select('id, access_token_secret_id').eq('external_id', account).eq('status', 'active').order('created_at').limit(1),
    service.from('ad_account_state').select('currency, timezone_name').eq('ad_account_external_id', account).maybeSingle(),
  ])
  const row = rows?.[0]
  const token = row ? await readSecret(service, row.access_token_secret_id) : null
  if (!row || !token) return { ok: false, error: 'Reconecta la cuenta publicitaria desde la marca.' }
  try {
    const details = await getCampaignDetails(metaClient(), token, campaign)
    return { ok: true, pauta: pautaFromMeta(details, state?.currency ?? 'MXN', state?.timezone_name ?? null), account, campaign }
  } catch (err) {
    if (isMetaTokenError(err)) {
      await service.from('ad_accounts').update({ status: 'needs_reconnect', last_error: 'Meta rechazó el acceso.' }).eq('id', row.id).eq('access_token_secret_id', row.access_token_secret_id)
      return { ok: false, error: 'Meta rechazó el acceso. Reconecta la cuenta publicitaria.' }
    }
    if (isMetaRateLimit(err)) return { ok: false, error: 'Meta pidió esperar por exceso de llamadas. Intenta en unos minutos.' }
    return { ok: false, error: 'No se pudo leer la campaña en Meta.' }
  }
}
