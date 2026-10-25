import { describe, expect, it } from 'vitest'
import { parseSidebarCollapsed, parseTheme } from './theme'

describe('tema', () => {
  it('oscuro por defecto y claro solo si la cookie lo dice', () => {
    expect(parseTheme(undefined)).toBe('dark')
    expect(parseTheme('dark')).toBe('dark')
    expect(parseTheme('light')).toBe('light')
    expect(parseTheme('rosa')).toBe('dark')
  })
  it('sidebar abierto por defecto', () => {
    expect(parseSidebarCollapsed(undefined)).toBe(false)
    expect(parseSidebarCollapsed('open')).toBe(false)
    expect(parseSidebarCollapsed('collapsed')).toBe(true)
  })
})
