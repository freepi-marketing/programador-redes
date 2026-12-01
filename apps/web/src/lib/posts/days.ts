import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { dayKeyInTz } from '@/lib/time'

/** Días (en la zona de cada marca) con publicaciones en el rango, para el calendario chico. */
export async function loadPostDays(fromIso: string, toIso: string, brandId?: string): Promise<string[]> {
  const supabase = await createClient()
  let query = supabase
    .from('posts')
    .select('scheduled_at, brands(timezone)')
    .is('deleted_at', null)
    .gte('scheduled_at', fromIso)
    .lt('scheduled_at', toIso)
  if (brandId) query = query.eq('brand_id', brandId)
  const { data } = await query
  const days = new Set<string>()
  for (const p of data ?? []) {
    if (p.scheduled_at && p.brands) days.add(dayKeyInTz(p.scheduled_at, p.brands.timezone))
  }
  return [...days].sort()
}

/** Suma del espacio usado por todas las marcas. */
export async function loadStorageBytes(): Promise<number> {
  const supabase = await createClient()
  const { data } = await supabase.rpc('media_storage_usage')
  return (data ?? []).reduce((sum, r) => sum + Number(r.bytes ?? 0), 0)
}
