import { describe, expect, it } from 'vitest'
import { mxn, parseLayers, toggleLayer } from './constants'

describe('capas y moneda', () => {
  it('sin parámetro se ven todas las capas; valores desconocidos se ignoran', () => {
    expect(parseLayers(undefined)).toEqual(['pub', 'act', 'camp', 'ads'])
    expect(parseLayers('act,ads,xx')).toEqual(['act', 'ads'])
    expect(parseLayers('xx')).toEqual(['pub', 'act', 'camp', 'ads'])
  })
  it('alternar una capa devuelve el valor del parámetro', () => {
    expect(toggleLayer(['pub', 'act', 'camp', 'ads'], 'act')).toBe('pub,camp,ads')
    expect(toggleLayer(['pub'], 'ads')).toBe('pub,ads')
    expect(toggleLayer(['pub'], 'pub')).toBe('pub')
  })
  it('formatea pesos sin decimales', () => {
    expect(mxn(3000)).toBe('$3,000')
    expect(mxn(499.5)).toBe('$500')
  })
})
