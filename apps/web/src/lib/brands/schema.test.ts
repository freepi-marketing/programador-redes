import { describe, expect, it } from 'vitest'
import { brandSchema } from './schema'

const valid = { name: 'Freeleads', color: '#2563EB', timezone: 'America/Mexico_City' }

describe('brandSchema', () => {
  it('acepta una marca válida y recorta el nombre', () => {
    expect(brandSchema.parse({ ...valid, name: '  Freeleads ' })).toEqual(valid)
  })
  it('exige nombre', () => {
    const r = brandSchema.safeParse({ ...valid, name: '   ' })
    expect(r.success).toBe(false)
    expect(r.error!.issues[0].message).toBe('Ponle nombre a la marca.')
  })
  it('rechaza colores que no son hex de 6 dígitos', () => {
    expect(brandSchema.safeParse({ ...valid, color: 'blue' }).success).toBe(false)
    expect(brandSchema.safeParse({ ...valid, color: '#fff' }).success).toBe(false)
  })
  it('rechaza zonas horarias inexistentes', () => {
    expect(brandSchema.safeParse({ ...valid, timezone: 'America/Atlantida' }).success).toBe(false)
  })
})
