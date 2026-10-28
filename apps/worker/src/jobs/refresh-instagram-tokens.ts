import { deleteSecret, readSecret, storeSecret, type Db } from '@programador/db'
import { isMetaTokenError, refreshInstagramToken } from '@programador/publishers'

const REFRESH_BEFORE_MS = 20 * 86_400_000

export function refreshState(expiresAt: string | null, now: Date): 'refresh' | 'expired' | 'ok' {
  if (!expiresAt) return 'ok'
  const left = Date.parse(expiresAt) - now.getTime()
  if (left <= 0) return 'expired'
  return left < REFRESH_BEFORE_MS ? 'refresh' : 'ok'
}

/** Renueva los tokens de las cuentas conectadas con login de Instagram antes de que venzan. */
export async function refreshInstagramTokens(
  { db, refresh = refreshInstagramToken }: { db: Db; refresh?: typeof refreshInstagramToken },
  now = new Date(),
): Promise<void> {
  const { data, error } = await db
    .from('social_accounts')
    .select('id, token_expires_at, access_token_secret_id')
    .eq('network', 'instagram')
    .eq('status', 'active')
    .eq('meta->>login', 'instagram')
  if (error) throw error

  for (const acc of data ?? []) {
    const state = refreshState(acc.token_expires_at, now)
    if (state === 'ok' || !acc.access_token_secret_id) continue
    if (state === 'expired') {
      await db.from('social_accounts').update({ status: 'needs_reconnect' }).eq('id', acc.id)
      continue
    }
    try {
      const token = await readSecret(db, acc.access_token_secret_id)
      if (!token) continue
      const fresh = await refresh(token)
      const secretId = await storeSecret(db, fresh.accessToken)
      const { error: updateError } = await db
        .from('social_accounts')
        .update({ access_token_secret_id: secretId, token_expires_at: fresh.expiresAt?.toISOString() ?? null })
        .eq('id', acc.id)
      if (updateError) {
        await deleteSecret(db, secretId)
        throw updateError
      }
      console.log(`[refresh-instagram-tokens] ${acc.id} renovado hasta ${fresh.expiresAt?.toISOString()}`)
    } catch (err) {
      if (isMetaTokenError(err)) await db.from('social_accounts').update({ status: 'needs_reconnect' }).eq('id', acc.id)
      console.error(`[refresh-instagram-tokens] ${acc.id}:`, err instanceof Error ? err.message : err)
    }
  }
}
