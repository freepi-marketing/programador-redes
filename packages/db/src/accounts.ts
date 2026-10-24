import type { Db } from './client'
import type { Database, Json } from './types'
import { deleteSecret, storeSecret } from './vault'

type Network = Database['public']['Enums']['network']

export interface SocialAccountInput {
  brandId: string
  network: Network
  externalId: string
  displayName: string
  avatarUrl: string | null
  accessToken: string
  refreshToken?: string | null
  tokenExpiresAt?: Date | null
  scopes: string[]
  meta?: Record<string, unknown>
}

/** Crea o reconecta una cuenta. Los tokens nuevos van a Vault y los anteriores se borran. */
export async function upsertSocialAccount(db: Db, input: SocialAccountInput): Promise<string> {
  const { data: existing, error: selectError } = await db
    .from('social_accounts')
    .select('id, access_token_secret_id, refresh_token_secret_id')
    .eq('brand_id', input.brandId)
    .eq('network', input.network)
    .eq('external_id', input.externalId)
    .maybeSingle()
  if (selectError) throw selectError

  const accessId = await storeSecret(db, input.accessToken)
  const refreshId = input.refreshToken ? await storeSecret(db, input.refreshToken) : null
  const fields = {
    brand_id: input.brandId,
    network: input.network,
    external_id: input.externalId,
    display_name: input.displayName,
    avatar_url: input.avatarUrl,
    access_token_secret_id: accessId,
    refresh_token_secret_id: refreshId,
    token_expires_at: input.tokenExpiresAt?.toISOString() ?? null,
    scopes: input.scopes,
    status: 'active' as const,
    meta: (input.meta ?? {}) as NonNullable<Json>,
  }

  let id: string
  try {
    if (existing) {
      const { error } = await db.from('social_accounts').update(fields).eq('id', existing.id)
      if (error) throw error
      id = existing.id
    } else {
      const { data, error } = await db.from('social_accounts').insert(fields).select('id').single()
      if (error) throw error
      id = data.id
    }
  } catch (err) {
    // Si no se guardó la fila, los secretos nuevos no los referencia nadie.
    await deleteSecret(db, accessId)
    if (refreshId) await deleteSecret(db, refreshId)
    throw err
  }

  if (existing) {
    for (const oldId of [existing.access_token_secret_id, existing.refresh_token_secret_id]) {
      if (oldId) await deleteSecret(db, oldId)
    }
  }
  return id
}
