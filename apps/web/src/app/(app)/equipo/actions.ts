'use server'

import { revalidatePath } from 'next/cache'
import { dbErrorMessage } from '@/lib/posts/errors'
import { createClient } from '@/lib/supabase/server'

export interface TeamFormState { error?: string; saved?: boolean }

export async function addTeamMember(_prev: TeamFormState, formData: FormData): Promise<TeamFormState> {
  const supabase = await createClient()
  const { error } = await supabase.rpc('add_team_member', {
    p_email: String(formData.get('email') ?? ''),
    p_name: String(formData.get('name') ?? ''),
  })
  if (error) return { error: dbErrorMessage(error) }
  revalidatePath('/equipo')
  return { saved: true }
}

export async function removeTeamMember(email: string): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { error } = await supabase.rpc('remove_team_member', { p_email: email })
  if (error) return { error: dbErrorMessage(error) }
  revalidatePath('/equipo')
  return {}
}
