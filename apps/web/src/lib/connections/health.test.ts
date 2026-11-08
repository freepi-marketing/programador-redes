import { describe, expect, it } from 'vitest'
import { accountHealth, adAccountHealth, reconnectPath, workerHealth, worst, type AccountInput } from './health'

const now = Date.parse('2026-11-08T12:00:00Z')
const days = (n: number) => new Date(now + n * 86_400_000).toISOString()
const fresh = new Date(now - 10 * 60_000).toISOString()
const base: AccountInput = { network: 'facebook', status: 'active', meta: {}, token_expires_at: null, stats_synced_at: fresh, stats_error: null, comments_error: null }

describe('accountHealth', () => {
  it('conectada y leyendo: verde', () => {
    expect(accountHealth(base, now)).toEqual({ health: 'ok', note: null, expiry: 'no vence' })
  })
  it('por reconectar: rojo', () => {
    expect(accountHealth({ ...base, status: 'needs_reconnect' }, now).health).toBe('bad')
  })
  it('vencida: rojo', () => {
    expect(accountHealth({ ...base, network: 'linkedin', token_expires_at: days(-1) }, now).health).toBe('bad')
  })
  it('LinkedIn a 5 días: amarillo con aviso de reconectar', () => {
    const v = accountHealth({ ...base, network: 'linkedin', token_expires_at: days(5) }, now)
    expect(v.health).toBe('warn')
    expect(v.note).toBe('Vence en 5 días: reconéctala antes.')
  })
  it('Instagram por login a 10 días: no se pudo renovar', () => {
    const v = accountHealth({ ...base, network: 'instagram', meta: { login: 'instagram' }, token_expires_at: days(10) }, now)
    expect(v.note).toContain('no se ha podido renovar sola')
    expect(v.expiry).toContain('se renueva sola')
  })
  it('Instagram por login a 50 días: verde', () => {
    expect(accountHealth({ ...base, network: 'instagram', meta: { login: 'instagram' }, token_expires_at: days(50) }, now).health).toBe('ok')
  })
  it('error de estadísticas: amarillo con el error', () => {
    expect(accountHealth({ ...base, stats_error: 'Rate limit\nreached' }, now).note).toBe('Estadísticas: Rate limit reached')
  })
  it('dos días sin leer estadísticas: amarillo', () => {
    expect(accountHealth({ ...base, stats_synced_at: days(-2) }, now).note).toBe('Las estadísticas no se leen desde hace 2 días.')
  })
  it('LinkedIn no tiene estadísticas: no se le pide', () => {
    expect(accountHealth({ ...base, network: 'linkedin', stats_synced_at: null, token_expires_at: days(60) }, now).health).toBe('ok')
  })
})

describe('adAccountHealth', () => {
  it('con error: amarillo', () => {
    expect(adAccountHealth({ status: 'active', token_expires_at: null, last_synced_at: fresh, last_error: 'oops' }, now)).toMatchObject({ health: 'warn', note: 'oops' })
  })
  it('por reconectar: rojo', () => {
    expect(adAccountHealth({ status: 'needs_reconnect', token_expires_at: null, last_synced_at: fresh, last_error: null }, now).health).toBe('bad')
  })
})

describe('workerHealth', () => {
  it('latido reciente: verde', () => {
    expect(workerHealth(new Date(now - 40_000).toISOString(), now).health).toBe('ok')
  })
  it('5 minutos: amarillo; 12 minutos: rojo', () => {
    expect(workerHealth(new Date(now - 5 * 60_000).toISOString(), now).health).toBe('warn')
    expect(workerHealth(new Date(now - 12 * 60_000).toISOString(), now).health).toBe('bad')
  })
})

describe('reconnectPath', () => {
  it('cada cuenta a su inicio de sesión', () => {
    expect(reconnectPath('instagram', { login: 'instagram' }, 'b')).toBe('/api/oauth/instagram/start?brandId=b')
    expect(reconnectPath('instagram', { page_id: '1' }, 'b')).toBe('/api/oauth/meta/start?brandId=b')
    expect(reconnectPath('tiktok', {}, 'b')).toBe('/brands/b/connect/tiktok')
    expect(reconnectPath('linkedin', {}, 'b')).toBe('/api/oauth/linkedin/start?brandId=b')
  })
})

it('worst', () => {
  expect(worst(['ok', 'warn'])).toBe('warn')
  expect(worst(['ok', 'bad', 'warn'])).toBe('bad')
  expect(worst([])).toBe('ok')
})
