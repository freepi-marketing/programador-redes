import 'server-only'
import { deleteSecret, readSecret } from '@programador/db'
import { discoverMetaAccounts, type MetaPage } from '@programador/publishers'
import { metaClient } from '@/lib/meta'
import { createService } from '@/lib/supabase/service'

export interface MetaSession {
  id: string
  brandId: string
  secretId: string
  pages: MetaPage[]
}

/** Carga una sesión de conexión vigente del usuario y las páginas/IG que puede conectar. */
export async function loadMetaSession(sessionId: string, userId: string): Promise<MetaSession | null> {
  const service = createService()
  const { data: session } = await service
    .from('oauth_sessions')
    .select('id, brand_id, user_token_secret_id')
    .eq('id', sessionId)
    .eq('created_by', userId)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle()
  if (!session) return null
  const token = await readSecret(service, session.user_token_secret_id)
  if (!token) return null
  const pages = await discoverMetaAccounts(metaClient(), token)
  return { id: session.id, brandId: session.brand_id, secretId: session.user_token_secret_id, pages }
}

export async function closeMetaSession(session: Pick<MetaSession, 'id' | 'secretId'>): Promise<void> {
  const service = createService()
  await deleteSecret(service, session.secretId)
  await service.from('oauth_sessions').delete().eq('id', session.id)
}
