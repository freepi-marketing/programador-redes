import 'server-only'
import { readSecret } from '@programador/db'
import { discoverMetaAccounts, listAdAccounts, sanitize, type MetaAdAccount, type MetaPage } from '@programador/publishers'
import { metaClient } from '@/lib/meta'
import { createService } from '@/lib/supabase/service'

export interface MetaSession {
  id: string
  brandId: string
  pages: MetaPage[]
  adAccounts: MetaAdAccount[]
  /** false si el usuario no dio el permiso ads_read (o Meta falló al listarlas). */
  adAccountsAvailable: boolean
  /** Solo para guardar las cuentas en el servidor; nunca se manda al navegador. */
  userToken: string
  tokenExpiresAt: Date | null
}

/** Carga una sesión de conexión vigente del usuario y lo que puede conectar (páginas, IG y cuentas publicitarias). */
export async function loadMetaSession(sessionId: string, userId: string): Promise<MetaSession | null> {
  const service = createService()
  const { data: session } = await service
    .from('oauth_sessions')
    .select('id, brand_id, user_token_secret_id, user_token_expires_at')
    .eq('id', sessionId)
    .eq('created_by', userId)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle()
  if (!session) return null
  const token = await readSecret(service, session.user_token_secret_id)
  if (!token) return null
  const client = metaClient()
  const [pages, adAccounts] = await Promise.all([
    discoverMetaAccounts(client, token),
    listAdAccounts(client, token).catch((err) => {
      console.error('[meta-session] no se pudieron listar cuentas publicitarias:', sanitize(err instanceof Error ? err.message : String(err), token))
      return null
    }),
  ])
  return {
    id: session.id,
    brandId: session.brand_id,
    pages,
    adAccounts: adAccounts ?? [],
    adAccountsAvailable: adAccounts !== null,
    userToken: token,
    tokenExpiresAt: session.user_token_expires_at ? new Date(session.user_token_expires_at) : null,
  }
}

export async function closeMetaSession(session: Pick<MetaSession, 'id'>): Promise<void> {
  await createService().from('oauth_sessions').delete().eq('id', session.id)
}
