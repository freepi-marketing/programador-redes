import 'server-only'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

/** Cliente de la sesión, después de comprobar que es alguien del equipo. */
export async function teamClient() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: isMember } = await supabase.rpc('is_team_member')
  if (!isMember) redirect('/auth/signout')
  return supabase
}
