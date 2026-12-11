import { describe, expect, it } from 'vitest'
import { canAccessRoute, defaultHome, parseTeamRole } from './roles'

describe('team roles', () => {
  it('parsea solo roles válidos', () => {
    expect(parseTeamRole('admin')).toBe('admin')
    expect(parseTeamRole('community')).toBe('community')
    expect(parseTeamRole('pautas')).toBe('pautas')
    expect(parseTeamRole('otro')).toBeNull()
    expect(parseTeamRole(null)).toBeNull()
  })

  it('pautas solo accede a /pautas y contraseña, y su inicio es /pautas', () => {
    expect(defaultHome('pautas')).toBe('/pautas')
    expect(canAccessRoute('pautas', '/pautas')).toBe(true)
    expect(canAccessRoute('pautas', '/pautas/reporte')).toBe(true)
    expect(canAccessRoute('pautas', '/cuenta/contrasena')).toBe(true)
    expect(canAccessRoute('pautas', '/hoy')).toBe(false)
    expect(canAccessRoute('pautas', '/bandeja')).toBe(false)
    expect(canAccessRoute('pautas', '/equipo')).toBe(false)
  })

  it('community accede a operación diaria pero no a pautas, conexiones, equipo ni reglas', () => {
    expect(defaultHome('community')).toBe('/hoy')
    expect(canAccessRoute('community', '/hoy')).toBe(true)
    expect(canAccessRoute('community', '/calendar')).toBe(true)
    expect(canAccessRoute('community', '/bandeja')).toBe(true)
    expect(canAccessRoute('community', '/estadisticas')).toBe(true)
    expect(canAccessRoute('community', '/brands/abc/posts/new')).toBe(true)
    expect(canAccessRoute('community', '/pautas')).toBe(false)
    expect(canAccessRoute('community', '/pautas/reporte')).toBe(false)
    expect(canAccessRoute('community', '/conexiones')).toBe(false)
    expect(canAccessRoute('community', '/equipo')).toBe(false)
    expect(canAccessRoute('community', '/brands/new')).toBe(false)
    expect(canAccessRoute('community', '/brands/abc/respuestas/nueva')).toBe(false)
    expect(canAccessRoute('community', '/brands/abc/connect/meta')).toBe(false)
  })
})
