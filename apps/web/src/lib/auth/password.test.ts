import { describe, expect, it } from 'vitest'
import { passwordProblem, safeNextPath } from './password'

describe('contraseñas', () => {
  it('pide al menos 10 caracteres y que coincidan', () => {
    expect(passwordProblem('corta', 'corta')).toBe('Usa al menos 10 caracteres.')
    expect(passwordProblem('unaclavelarga1', 'otraclave12345')).toBe('Las contraseñas no coinciden.')
    expect(passwordProblem('unaclavelarga1', 'unaclavelarga1')).toBeNull()
  })
  it('después del link solo se va a rutas del propio panel', () => {
    expect(safeNextPath('/cuenta/contrasena')).toBe('/cuenta/contrasena')
    expect(safeNextPath(null)).toBe('/hoy')
    expect(safeNextPath('https://evil.com')).toBe('/hoy')
    expect(safeNextPath('//evil.com')).toBe('/hoy')
    expect(safeNextPath('/\\evil.com')).toBe('/hoy')
    expect(safeNextPath('/\t/evil.com')).toBe('/hoy')
  })
})
