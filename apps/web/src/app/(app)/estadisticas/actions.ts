'use server'

import { revalidatePath } from 'next/cache'
import { parseCap } from '@/lib/planning/spend'
import { createClient } from '@/lib/supabase/server'

/** raw null quita el tope. No cambia nada en Meta: solo decide cuándo avisar. */
export async function setCampaignCap(account: string, campaign: string, raw: string | null): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { data: isMember } = await supabase.rpc('is_team_member')
  if (!isMember) return { error: 'No tienes acceso.' }
  const cap = raw === null ? null : parseCap(raw)
  if (raw !== null && cap === null) return { error: 'Escribe una cantidad mayor a cero.' }
  const { error } = await supabase.rpc('set_ad_campaign_cap', { p_account: account, p_campaign: campaign, p_cap: cap as number })
  if (error) return { error: 'No se pudo guardar el tope.' }
  revalidatePath('/estadisticas')
  return {}
}
