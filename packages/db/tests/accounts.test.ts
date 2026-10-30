import { describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { upsertSocialAccount } from '../src/accounts'
import { readSecret } from '../src/vault'
import { admin } from './helpers'

async function newBrand() {
  const { data, error } = await admin.from('brands').insert({ name: `Prueba ${randomUUID().slice(0, 8)}` }).select('id').single()
  if (error) throw error
  return data.id
}

describe('upsertSocialAccount', () => {
  it('crea la cuenta y guarda el token en Vault', async () => {
    const brandId = await newBrand()
    const id = await upsertSocialAccount(admin, {
      brandId, network: 'facebook', externalId: '111', displayName: 'Página',
      avatarUrl: null, accessToken: 'TOKEN_1', scopes: ['pages_manage_posts'],
    })
    const { data } = await admin.from('social_accounts').select('*').eq('id', id).single()
    expect(data!.status).toBe('active')
    expect(await readSecret(admin, data!.access_token_secret_id!)).toBe('TOKEN_1')
  })

  it('al reconectar actualiza la misma fila y borra el token viejo', async () => {
    const brandId = await newBrand()
    const base = { brandId, network: 'instagram' as const, externalId: '178', displayName: '@marca', avatarUrl: null, scopes: [] }
    const firstId = await upsertSocialAccount(admin, { ...base, accessToken: 'VIEJO' })
    const { data: first } = await admin.from('social_accounts').select('access_token_secret_id').eq('id', firstId).single()
    await admin.from('social_accounts').update({ status: 'needs_reconnect' }).eq('id', firstId)

    const secondId = await upsertSocialAccount(admin, { ...base, accessToken: 'NUEVO', meta: { page_id: '111' } })

    expect(secondId).toBe(firstId)
    const { data: rows } = await admin.from('social_accounts').select('*').eq('brand_id', brandId)
    expect(rows).toHaveLength(1)
    expect(rows![0].status).toBe('active')
    expect(rows![0].meta).toEqual({ page_id: '111' })
    expect(await readSecret(admin, rows![0].access_token_secret_id!)).toBe('NUEVO')
    expect(await readSecret(admin, first!.access_token_secret_id!)).toBeNull()
  })

  it('si falla el guardado no deja el token en Vault', async () => {
    await expect(
      upsertSocialAccount(admin, {
        brandId: randomUUID(), network: 'facebook', externalId: '1', displayName: 'x',
        avatarUrl: null, accessToken: 'HUERFANO', scopes: [],
      }),
    ).rejects.toBeTruthy()
  })

  it('al reconectar limpia el estado de estadísticas para leerlas de nuevo', async () => {
    const brandId = await newBrand()
    const base = { brandId, network: 'instagram' as const, externalId: '179', displayName: '@marca', avatarUrl: null, scopes: [] }
    const id = await upsertSocialAccount(admin, { ...base, accessToken: 'VIEJO' })
    await admin.from('social_accounts').update({ stats_synced_at: new Date().toISOString(), stats_error: 'sin permiso' }).eq('id', id)
    await upsertSocialAccount(admin, { ...base, accessToken: 'NUEVO' })
    const { data } = await admin.from('social_accounts').select('stats_synced_at, stats_error').eq('id', id).single()
    expect(data).toEqual({ stats_synced_at: null, stats_error: null })
  })
})
