import type { Db } from './client'
import { deleteSecret, storeSecret } from './vault'

export interface AdAccountInput {
  brandId: string
  externalId: string
  name: string
  currency: string
  accessToken: string
  tokenExpiresAt: Date | null
}

/** Crea o reconecta una cuenta publicitaria. El token va a Vault; un trigger borra el secreto reemplazado. */
export async function upsertAdAccount(db: Db, input: AdAccountInput): Promise<string> {
  const { data: existing, error: selectError } = await db
    .from('ad_accounts')
    .select('id')
    .eq('brand_id', input.brandId)
    .eq('external_id', input.externalId)
    .maybeSingle()
  if (selectError) throw selectError

  const secretId = await storeSecret(db, input.accessToken)
  const fields = {
    brand_id: input.brandId,
    external_id: input.externalId,
    name: input.name,
    currency: input.currency,
    access_token_secret_id: secretId,
    token_expires_at: input.tokenExpiresAt?.toISOString() ?? null,
    status: 'active' as const,
    last_error: null,
    rate_limited_until: null,
  }
  try {
    if (existing) {
      const { error } = await db.from('ad_accounts').update(fields).eq('id', existing.id)
      if (error) throw error
      // Con el acceso nuevo, sus anuncios se vuelven a leer en la siguiente vuelta.
      const { error: adsError } = await db.from('ad_plans').update({ insights_error: null, insights_synced_at: null }).eq('ad_account_id', existing.id)
      if (adsError) console.error(`[ad-accounts] ${existing.id}: ${adsError.message}`)
      return existing.id
    }
    const { data, error } = await db.from('ad_accounts').insert(fields).select('id').single()
    if (error) throw error
    return data.id
  } catch (err) {
    await deleteSecret(db, secretId)
    throw err
  }
}
