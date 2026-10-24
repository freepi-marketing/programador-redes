import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export interface OAuthState {
  brandId: string
  userId: string
  nonce: string
  exp: number
}

function sign(body: string, secret: string): string {
  return createHmac('sha256', secret).update(body).digest('base64url')
}

export function signState(
  payload: { brandId: string; userId: string },
  secret: string,
  ttlSec = 600,
  now = Date.now(),
): { state: string; nonce: string } {
  const nonce = randomBytes(16).toString('base64url')
  const full: OAuthState = { ...payload, nonce, exp: now + ttlSec * 1000 }
  const body = Buffer.from(JSON.stringify(full)).toString('base64url')
  return { state: `${body}.${sign(body, secret)}`, nonce }
}

export function verifyState(state: string, secret: string, now = Date.now()): OAuthState {
  const [body, sig] = state.split('.')
  if (!body || !sig) throw new Error('invalid_state')
  const expected = Buffer.from(sign(body, secret))
  const given = Buffer.from(sig)
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw new Error('invalid_state')
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString()) as OAuthState
  if (payload.exp < now) throw new Error('expired_state')
  return payload
}
