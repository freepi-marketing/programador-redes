'use server'

import { redirect } from 'next/navigation'
import { loadPostDays } from '@/lib/posts/days'
import { createClient } from '@/lib/supabase/server'
import { gridRangeIso } from '@/lib/ui/day'

export async function signOut() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}

/** Días con publicaciones de un mes para el calendario chico del menú. */
export async function loadPostDaysAction(year: number, month: number, brandId: string | null): Promise<string[]> {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12 || year < 2000 || year > 2100) return []
  const { from, to } = gridRangeIso(year, month)
  return loadPostDays(from, to, brandId && /^[0-9a-f-]{36}$/i.test(brandId) ? brandId : undefined)
}
