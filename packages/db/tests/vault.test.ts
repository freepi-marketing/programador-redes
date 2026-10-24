import { describe, expect, it } from 'vitest'
import { deleteSecret, readSecret, storeSecret } from '../src/vault'
import { admin } from './helpers'

describe('vault', () => {
  it('guarda, lee y borra un secreto', async () => {
    const id = await storeSecret(admin, 'token-super-secreto')
    expect(await readSecret(admin, id)).toBe('token-super-secreto')
    await deleteSecret(admin, id)
    expect(await readSecret(admin, id)).toBeNull()
  })
})
