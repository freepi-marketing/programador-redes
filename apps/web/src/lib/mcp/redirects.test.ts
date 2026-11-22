import { describe, expect, it } from 'vitest'
import { isAllowedRedirect, redirectHost } from './redirects'

describe('isAllowedRedirect', () => {
  it('acepta los regresos de Claude en la web', () => {
    expect(isAllowedRedirect('https://claude.ai/api/mcp/auth_callback')).toBe(true)
    expect(isAllowedRedirect('https://claude.com/api/mcp/auth_callback')).toBe(true)
  })
  it('acepta regresos locales (Claude Code y la app de escritorio)', () => {
    expect(isAllowedRedirect('http://localhost:53682/callback')).toBe(true)
    expect(isAllowedRedirect('http://127.0.0.1:33418/oauth/callback?x=1')).toBe(true)
    expect(isAllowedRedirect('http://localhost/callback')).toBe(true)
  })
  it('rechaza otras rutas o esquemas en los dominios de Claude', () => {
    expect(isAllowedRedirect('https://claude.ai/otra')).toBe(false)
    expect(isAllowedRedirect('http://claude.ai/api/mcp/auth_callback')).toBe(false)
    expect(isAllowedRedirect('https://claude.ai/api/mcp/auth_callback?x=1')).toBe(false)
    expect(isAllowedRedirect('https://evil.claude.ai.test/api/mcp/auth_callback')).toBe(false)
  })
  it('rechaza dominios ajenos y trucos', () => {
    expect(isAllowedRedirect('https://evil.com/api/mcp/auth_callback')).toBe(false)
    expect(isAllowedRedirect('http://localhost.evil.com/cb')).toBe(false)
    expect(isAllowedRedirect('http://localhost@evil.com/cb')).toBe(false)
    expect(isAllowedRedirect('http://user:pw@localhost:3000/cb')).toBe(false)
    expect(isAllowedRedirect('https://localhost:3000/cb')).toBe(false)
    expect(isAllowedRedirect('javascript:alert(1)')).toBe(false)
    expect(isAllowedRedirect('myapp://callback')).toBe(false)
    expect(isAllowedRedirect('no es url')).toBe(false)
    expect(isAllowedRedirect('')).toBe(false)
  })
})

describe('redirectHost', () => {
  it('muestra el dominio (con puerto) al que regresa', () => {
    expect(redirectHost('https://claude.ai/api/mcp/auth_callback')).toBe('claude.ai')
    expect(redirectHost('http://localhost:53682/callback')).toBe('localhost:53682')
  })
  it('si no es una URL, la muestra tal cual', () => {
    expect(redirectHost('no es url')).toBe('no es url')
  })
})
