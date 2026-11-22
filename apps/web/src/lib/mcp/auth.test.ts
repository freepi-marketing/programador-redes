import { describe, expect, it } from 'vitest'
import { tokenClientId } from './auth'

const jwt = (claims: Record<string, unknown>) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`

describe('tokenClientId', () => {
  it('lee client_id de un token emitido a un cliente OAuth', () => {
    expect(tokenClientId(jwt({ sub: 'u1', client_id: 'c1' }))).toBe('c1')
  })
  it('devuelve null en tokens de sesión o mal formados', () => {
    expect(tokenClientId(jwt({ sub: 'u1' }))).toBeNull()
    expect(tokenClientId(jwt({ client_id: '' }))).toBeNull()
    expect(tokenClientId(jwt({ client_id: 42 }))).toBeNull()
    expect(tokenClientId('no-es-jwt')).toBeNull()
    expect(tokenClientId('a.%%%.b')).toBeNull()
  })
})
