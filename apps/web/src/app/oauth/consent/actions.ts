'use server'

import { redirect } from 'next/navigation'
import { isAllowedRedirect } from '@/lib/mcp/redirects'
import { createClient } from '@/lib/supabase/server'

async function decide(formData: FormData, approve: boolean) {
  const id = String(formData.get('authorization_id') ?? '')
  const back = `/oauth/consent?authorization_id=${encodeURIComponent(id)}&error=1`
  if (!id) redirect(back)
  const supabase = await createClient()
  const { data: member } = await supabase.rpc('is_team_member')
  if (!member) redirect(back)
  if (approve) {
    // La pantalla ya lo filtra, pero el formulario se puede enviar a mano: se vuelve a comprobar a dónde regresa.
    const { data: details, error: detailsError } = await supabase.auth.oauth.getAuthorizationDetails(id)
    if (detailsError || !details || ('redirect_uri' in details && !isAllowedRedirect(details.redirect_uri))) redirect(back)
  }
  const { data, error } = approve
    ? await supabase.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true })
    : await supabase.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true })
  if (error || !data?.redirect_url) redirect(back)
  redirect(data.redirect_url)
}

export async function approveConsent(formData: FormData) {
  await decide(formData, true)
}

export async function denyConsent(formData: FormData) {
  await decide(formData, false)
}
