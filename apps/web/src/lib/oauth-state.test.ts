import { describe, expect, it } from 'vitest'
import { signState, verifyState } from './oauth-state'

const SECRET = 'a'.repeat(64)
const NOW = 1_800_000_000_000

describe('oauth state', () => {
  it('firma y verifica el payload con su nonce', () => {
    const { state, nonce } = signState({ brandId: 'b1', userId: 'u1' }, SECRET, 600, NOW)
    expect(verifyState(state, SECRET, NOW + 1000)).toEqual({ brandId: 'b1', userId: 'u1', nonce, exp: NOW + 600_000 })
  })

  it('rechaza un state alterado', () => {
    const { state } = signState({ brandId: 'b1', userId: 'u1' }, SECRET, 600, NOW)
    const [body, sig] = state.split('.')
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), brandId: 'b2' })).toString('base64url')
    expect(() => verifyState(`${forged}.${sig}`, SECRET, NOW)).toThrow('invalid_state')
  })

  it('rechaza un state firmado con otro secreto', () => {
    const { state } = signState({ brandId: 'b1', userId: 'u1' }, 'b'.repeat(64), 600, NOW)
    expect(() => verifyState(state, SECRET, NOW)).toThrow('invalid_state')
  })

  it('rechaza un state vencido', () => {
    const { state } = signState({ brandId: 'b1', userId: 'u1' }, SECRET, 600, NOW)
    expect(() => verifyState(state, SECRET, NOW + 601_000)).toThrow('expired_state')
  })

  it('rechaza basura', () => {
    expect(() => verifyState('no-es-un-state', SECRET, NOW)).toThrow('invalid_state')
  })
})
