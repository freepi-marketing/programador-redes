import 'server-only'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { defaultHome, parseTeamRole, type TeamRole } from './roles'

export async function getMyRole(): Promise<TeamRole | null> {
  const supabase = await createClient()
  const { data } = await supabase.rpc('team_role')
  return parseTeamRole(data)
}

export async function requireRole(allowed: TeamRole[]): Promise<TeamRole> {
  const role = await getMyRole()
  if (!role) redirect('/auth/signout')
  if (!allowed.includes(role)) redirect(defaultHome(role))
  return role
}
