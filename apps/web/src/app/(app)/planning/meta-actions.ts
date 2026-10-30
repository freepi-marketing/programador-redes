'use server'

import { revalidatePath } from 'next/cache'
import { readSecret } from '@programador/db'
import { isMetaRateLimit, isMetaTokenError, listCampaigns, type MetaCampaign } from '@programador/publishers'
import { metaClient } from '@/lib/meta'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'

/** Campañas reales de una cuenta publicitaria, para ligarlas a un anuncio planeado. */
export async function listMetaCampaigns(adAccountId: string): Promise<{ ok: true; campaigns: MetaCampaign[] } | { ok: false; error: string }> {
  // RLS: solo el equipo ve la cuenta; el secreto se lee con el service role.
  const supabase = await createClient()
  const { data: visible } = await supabase.from('ad_accounts').select('id').eq('id', adAccountId).maybeSingle()
  if (!visible) return { ok: false, error: 'Cuenta publicitaria no encontrada.' }
  const service = createService()
  const { data: account } = await service.from('ad_accounts').select('external_id, status, access_token_secret_id').eq('id', adAccountId).single()
  if (!account || account.status !== 'active') return { ok: false, error: 'Reconecta la cuenta publicitaria desde la marca.' }
  const token = await readSecret(service, account.access_token_secret_id)
  if (!token) return { ok: false, error: 'Reconecta la cuenta publicitaria desde la marca.' }
  try {
    return { ok: true, campaigns: await listCampaigns(metaClient(), token, account.external_id) }
  } catch (err) {
    if (isMetaTokenError(err)) {
      await service.from('ad_accounts').update({ status: 'needs_reconnect', last_error: 'Meta rechazó el acceso.' }).eq('id', adAccountId).eq('access_token_secret_id', account.access_token_secret_id)
      return { ok: false, error: 'Meta rechazó el acceso. Reconecta la cuenta publicitaria.' }
    }
    if (isMetaRateLimit(err)) return { ok: false, error: 'Meta pidió esperar por exceso de llamadas. Intenta en unos minutos.' }
    return { ok: false, error: 'No se pudieron leer las campañas de Meta.' }
  }
}

/** Pide al worker actualizar los resultados del anuncio en su siguiente vuelta. */
export async function requestInsightsSync(adPlanId: string): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { error } = await supabase.from('ad_plans').update({ insights_requested_at: new Date().toISOString() }).eq('id', adPlanId)
  if (error) return { error: 'No se pudo pedir la actualización.' }
  revalidatePath('/calendar')
  revalidatePath('/estadisticas')
  return {}
}
