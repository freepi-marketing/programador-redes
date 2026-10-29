import { describe, expect, it } from 'vitest'
import { connectedVia } from './accounts'

describe('cómo se conectó la cuenta', () => {
  it('Instagram dice por qué camino; las demás redes nada', () => {
    expect(connectedVia('instagram', { login: 'instagram' })).toBe('vía Instagram')
    expect(connectedVia('instagram', { page_id: '1' })).toBe('vía Facebook')
    expect(connectedVia('instagram', null)).toBe('vía Facebook')
    expect(connectedVia('facebook', {})).toBeNull()
  })

  it('TikTok conectado con Zernio lo dice', () => {
    expect(connectedVia('tiktok', { via: 'zernio', username: 'marca' })).toBe('vía Zernio')
    expect(connectedVia('tiktok', {})).toBeNull()
  })
})
