import { describe, expect, it } from 'vitest'
import { isValidEmail, normalizeEmail } from './allowlist'

describe('normalizeEmail', () => {
  it('quita espacios y pasa a minúsculas', () => {
    expect(normalizeEmail('  Equipo@Example.COM ')).toBe('equipo@example.com')
  })
})

describe('isValidEmail', () => {
  it('acepta correos normales', () => {
    expect(isValidEmail('equipo@example.com')).toBe(true)
  })
  it('rechaza texto sin @ o sin dominio', () => {
    expect(isValidEmail('equipo')).toBe(false)
    expect(isValidEmail('equipo@')).toBe(false)
    expect(isValidEmail('')).toBe(false)
  })
})
