import { describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { upsertSocialAccount } from '../src/accounts'
import { readSecret, storeSecret } from '../src/vault'
import { admin } from './helpers'

async function newBrand() {
  const { data } = await admin.from('brands').insert({ name: `Prueba ${randomUUID().slice(0, 8)}` }).select('id').single()
  return data!.id
}

describe('limpieza de Vault', () => {
  it('borrar una cuenta borra su token', async () => {
    const id = await upsertSocialAccount(admin, {
      brandId: await newBrand(), network: 'facebook', externalId: randomUUID(), displayName: 'Página',
      avatarUrl: null, accessToken: 'TOKEN', scopes: [],
    })
    const { data } = await admin.from('social_accounts').select('access_token_secret_id').eq('id', id).single()
    await admin.from('social_accounts').delete().eq('id', id)
    expect(await readSecret(admin, data!.access_token_secret_id!)).toBeNull()
  })

  it('purgar sesiones OAuth vencidas borra su token', async () => {
    const { data: user } = await admin.auth.admin.createUser({ email: `test-${randomUUID()}@example.com`, email_confirm: true })
    const secretId = await storeSecret(admin, 'USER_TOKEN')
    await admin.from('oauth_sessions').insert({
      brand_id: await newBrand(), network: 'facebook', user_token_secret_id: secretId,
      created_by: user.user!.id, expires_at: new Date(Date.now() - 60_000).toISOString(),
    })
    const { data: purged, error } = await admin.rpc('purge_expired_oauth_sessions')
    expect(error).toBeNull()
    expect(purged).toBeGreaterThanOrEqual(1)
    expect(await readSecret(admin, secretId)).toBeNull()
  })
})
