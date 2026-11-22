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
  it('rechaza caracteres de control que el navegador ignora y dejarían salir del sitio', () => {
    expect(safeNext('/\t/evil.com')).toBeNull()
    expect(safeNext('/\n/evil.com')).toBeNull()
    expect(safeNext('/\t\\evil.com')).toBeNull()
    expect(safeNext('/ok\u007f')).toBeNull()
    expect(safeNext('/a\\b')).toBeNull()
  })
  it('deja pasar una ruta con el tabulador ya codificado (sigue siendo una ruta interna)', () => {
    expect(safeNext('/%09/evil.com')).toBe('/%09/evil.com')
  })
  it('conserva el hash', () => {
    expect(safeNext('/hoy#arriba')).toBe('/hoy#arriba')
  })
})
