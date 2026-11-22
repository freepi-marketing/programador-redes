import { describe, expect, it } from 'vitest'
import { safeNext } from './safe-next'

describe('safeNext', () => {
  it('acepta rutas internas con query', () => {
    expect(safeNext('/oauth/consent?authorization_id=abc')).toBe('/oauth/consent?authorization_id=abc')
    expect(safeNext('/hoy')).toBe('/hoy')
  })
  it('rechaza lo que podría salir del sitio', () => {
    expect(safeNext('https://malo.test')).toBeNull()
    expect(safeNext('//malo.test')).toBeNull()
    expect(safeNext('/\\malo.test')).toBeNull()
    expect(safeNext('')).toBeNull()
    expect(safeNext(null)).toBeNull()
    expect(safeNext(42)).toBeNull()
  })
})
