import { describe, expect, it } from 'vitest'
import { brandHref, isNavActive } from './nav'

describe('menú', () => {
  it('marca activa la sección y sus subpáginas', () => {
    expect(isNavActive('/calendar', '/calendar')).toBe(true)
    expect(isNavActive('/brands/abc/media', '/brands')).toBe(true)
    expect(isNavActive('/brandsx', '/brands')).toBe(false)
    expect(isNavActive('/pendientes', '/calendar')).toBe(false)
  })
  it('el selector de marca conserva vista y día del calendario', () => {
    const current = new URLSearchParams('vista=semana&dia=2026-10-27&marca=a')
    expect(brandHref(current, 'b')).toBe('/calendar?vista=semana&dia=2026-10-27&marca=b')
    expect(brandHref(current, null)).toBe('/calendar?vista=semana&dia=2026-10-27')
    expect(brandHref(new URLSearchParams(), 'b')).toBe('/calendar?marca=b')
  })
})
