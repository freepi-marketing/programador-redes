'use server'

import { redirect } from 'next/navigation'
import { upsertSocialAccount } from '@programador/db'
import { META_SCOPES } from '@programador/publishers'
import { closeMetaSession, loadMetaSession } from '@/lib/meta-session'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'

export async function connectMetaAccounts(sessionId: string, formData: FormData) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const session = await loadMetaSession(sessionId, user.id)
  if (!session) redirect('/brands')

  const selected = new Set(formData.getAll('selected').map(String))
  if (selected.size === 0) redirect(`/brands/${session.brandId}/connect/meta?session=${sessionId}&error=vacio`)

  const service = createService()
  const scopes = [...META_SCOPES]
  let count = 0
  try {
    for (const page of session.pages) {
      if (selected.has(`facebook:${page.id}`)) {
        const accountId = await upsertSocialAccount(service, {
          brandId: session.brandId, network: 'facebook', externalId: page.id, displayName: page.name,
          avatarUrl: page.pictureUrl, accessToken: page.pageToken, scopes,
        })
        await service.rpc('resume_account_targets', { p_account_id: accountId })
        count++
      }
      if (page.instagram && selected.has(`instagram:${page.instagram.id}`)) {
        // IG Business publica con el token de la página a la que está vinculado.
        const accountId = await upsertSocialAccount(service, {
          brandId: session.brandId, network: 'instagram', externalId: page.instagram.id,
          displayName: `@${page.instagram.username}`, avatarUrl: page.instagram.pictureUrl,
          accessToken: page.pageToken, scopes, meta: { page_id: page.id },
        })
        await service.rpc('resume_account_targets', { p_account_id: accountId })
        count++
      }
    }
  } finally {
    await closeMetaSession(session)
  }
  redirect(`/brands/${session.brandId}?connected=${count}`)
}
