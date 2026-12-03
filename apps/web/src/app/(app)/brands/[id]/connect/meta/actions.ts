'use server'

import { redirect } from 'next/navigation'
import { upsertAdAccount, upsertSocialAccount } from '@programador/db'
import { createGraphClient, META_SCOPES, subscribePageToWebhook } from '@programador/publishers'
import { serverEnv } from '@/lib/env'
import { closeMetaSession, loadMetaSession } from '@/lib/meta-session'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'

type Service = ReturnType<typeof createService>

/** Reanuda lo pausado de la cuenta; si falla, la conexión sigue valiendo y se registra para revisarlo. */
async function resumeTargets(service: Service, accountId: string) {
  const { error } = await service.rpc('resume_account_targets', { p_account_id: accountId })
  if (error) console.error(`[connect/meta] no se pudieron reanudar los destinos de ${accountId}: ${error.message}`)
}

export async function connectMetaAccounts(sessionId: string, formData: FormData) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const session = await loadMetaSession(sessionId, user.id)
  if (!session) redirect('/brands')

  const selected = new Set(formData.getAll('selected').map(String))
  if (selected.size === 0) redirect(`/brands/${session.brandId}/connect/meta?session=${sessionId}&error=vacio`)

  const service = createService()
  const env = serverEnv()
  const graph = createGraphClient({ version: env.META_GRAPH_VERSION, appSecret: env.META_APP_SECRET })
  const scopes = [...META_SCOPES]
  let count = 0
  let skipped = 0
  try {
    for (const page of session.pages) {
      if (selected.has(`facebook:${page.id}`)) {
        const accountId = await upsertSocialAccount(service, {
          brandId: session.brandId, network: 'facebook', externalId: page.id, displayName: page.name,
          avatarUrl: page.pictureUrl, accessToken: page.pageToken, scopes,
        })
        await resumeTargets(service, accountId)
        try {
          await subscribePageToWebhook(graph, page.id, page.pageToken)
        } catch (err) {
          console.error(`[connect/meta] no se pudo suscribir webhook de página ${page.id}:`, err instanceof Error ? err.message : 'error')
        }
        count++
      }
      if (page.instagram && selected.has(`instagram:${page.instagram.id}`)) {
        // IG Business publica con el token de la página a la que está vinculado.
        const accountId = await upsertSocialAccount(service, {
          brandId: session.brandId, network: 'instagram', externalId: page.instagram.id,
          displayName: `@${page.instagram.username}`, avatarUrl: page.instagram.pictureUrl,
          accessToken: page.pageToken, scopes, meta: { page_id: page.id },
        })
        await resumeTargets(service, accountId)
        try {
          await subscribePageToWebhook(graph, page.id, page.pageToken)
        } catch (err) {
          console.error(`[connect/meta] no se pudo suscribir webhook de página ${page.id}:`, err instanceof Error ? err.message : 'error')
        }
        count++
      }
    }
    for (const adAccount of session.adAccounts) {
      if (!selected.has(`adaccount:${adAccount.id}`)) continue
      try {
        await upsertAdAccount(service, {
          brandId: session.brandId,
          externalId: adAccount.id,
          name: adAccount.name.slice(0, 200),
          currency: adAccount.currency,
          accessToken: session.userToken,
          tokenExpiresAt: session.tokenExpiresAt,
        })
        count++
      } catch (err) {
        // Una cuenta rara no tumba las demás ni lo ya conectado.
        skipped++
        console.error(`[connect/meta] cuenta publicitaria ${adAccount.id}:`, err instanceof Error ? err.message : 'error')
      }
    }
  } finally {
    await closeMetaSession(session)
  }
  redirect(`/brands/${session.brandId}?connected=${count}${skipped ? `&omitidas=${skipped}` : ''}`)
}
