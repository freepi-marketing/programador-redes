'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'

/** Quita una cuenta publicitaria de la marca (su secreto se borra por trigger). */
export async function removeAdAccount(brandId: string, adAccountId: string): Promise<{ error?: string }> {
  // RLS: si el usuario no es del equipo, no la ve y no se borra nada.
  const supabase = await createClient()
  const { data } = await supabase.from('ad_accounts').select('id').eq('id', adAccountId).eq('brand_id', brandId).maybeSingle()
  if (!data) return { error: 'La cuenta ya no existe.' }
  const { error } = await createService().from('ad_accounts').delete().eq('id', adAccountId)
  if (error) return { error: 'No se pudo quitar la cuenta.' }
  revalidatePath(`/brands/${brandId}`)
  return {}
}
