import { describe, expect, it } from 'vitest'
import { GraphError } from '../../src/meta/graph'
import { classifyMetaError, isAmbiguousMetaError } from '../../src/meta/errors'

const graph = (status: number, code?: number, subcode?: number, userMessage?: string) =>
  new GraphError('error de Meta', status, code, subcode, {}, userMessage)

describe('classifyMetaError', () => {
  it.each([80000, 80001, 80002, 80006, 80014])('el límite por cuenta %i es temporal, no falla la publicación', (code) => {
    expect(classifyMetaError(graph(400, code))).toMatchObject({ category: 'transient', retryInSec: 900 })
    expect(isAmbiguousMetaError(graph(400, code))).toBe(false)
  })

  it('token vencido o sin permiso: hay que reconectar la cuenta', () => {
    expect(classifyMetaError(graph(400, 190)).category).toBe('account')
    expect(classifyMetaError(graph(403, 10)).category).toBe('account')
    expect(classifyMetaError(graph(403, 200)).category).toBe('account')
    expect(classifyMetaError(graph(400, 25, 2207050)).category).toBe('account')
    expect(classifyMetaError(graph(400, 4, 2207051)).category).toBe('account')
  })

  it('límite diario de Instagram: reintento en una hora', () => {
    expect(classifyMetaError(graph(400, 9, 2207042))).toMatchObject({ category: 'transient', retryInSec: 3600 })
  })

  it('límite de llamadas: reintento en 15 minutos', () => {
    expect(classifyMetaError(graph(400, 4))).toMatchObject({ category: 'transient', retryInSec: 900 })
    expect(classifyMetaError(graph(400, 32))).toMatchObject({ category: 'transient', retryInSec: 900 })
  })

  it('fallas temporales de Meta se reintentan; algunas con contenedor nuevo', () => {
    expect(classifyMetaError(graph(400, -1, 2207001))).toMatchObject({ category: 'transient' })
    expect(classifyMetaError(graph(400, -2, 2207003))).toMatchObject({ category: 'transient' })
    expect(classifyMetaError(graph(400, -2, 2207020))).toMatchObject({ category: 'transient', restart: true })
    expect(classifyMetaError(graph(400, -1, 2207053))).toMatchObject({ category: 'transient', restart: true })
    expect(classifyMetaError(graph(500, 2))).toMatchObject({ category: 'transient' })
  })

  it('problemas del archivo o del texto no se reintentan, con el mensaje de Meta', () => {
    expect(classifyMetaError(graph(400, 36003, 2207009, 'La proporción no es válida.'))).toEqual({
      category: 'content', message: 'Meta rechazó la publicación: La proporción no es válida.',
    })
    expect(classifyMetaError(graph(400, 352, 2207026)).category).toBe('content')
    expect(classifyMetaError(graph(400, 100)).category).toBe('content')
  })

  it('sin respuesta de Meta (timeout o red): temporal', () => {
    expect(classifyMetaError(Object.assign(new Error('timeout'), { name: 'TimeoutError' })).category).toBe('transient')
    expect(classifyMetaError(Object.assign(new TypeError('fetch failed'), { cause: new Error('ECONNRESET') })).category).toBe('transient')
  })

  it('un TypeError sin causa es un bug, no una falla de red: no se reintenta', () => {
    expect(classifyMetaError(new TypeError("Cannot read properties of undefined (reading 'id')"))).toEqual({
      category: 'content', message: 'Error inesperado al publicar.',
    })
  })
})

describe('isAmbiguousMetaError', () => {
  it('timeout, abort, falla de red, 5xx y códigos 1, 2, -1, -2: no se sabe si salió', () => {
    expect(isAmbiguousMetaError(Object.assign(new Error('timeout'), { name: 'TimeoutError' }))).toBe(true)
    expect(isAmbiguousMetaError(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))).toBe(true)
    expect(isAmbiguousMetaError(Object.assign(new Error('aborted'), { name: 'AbortError' }))).toBe(true)
    expect(isAmbiguousMetaError(Object.assign(new TypeError('fetch failed'), { cause: new Error('ECONNRESET') }))).toBe(true)
    expect(isAmbiguousMetaError(graph(500))).toBe(true)
    expect(isAmbiguousMetaError(graph(502))).toBe(true)
    for (const code of [1, 2, -1, -2]) expect(isAmbiguousMetaError(graph(400, code))).toBe(true)
  })

  it('un 408 o 429 sin sobre de Meta (proxy/edge) es ambiguo; con código de Meta no', () => {
    expect(isAmbiguousMetaError(graph(408))).toBe(true)
    expect(isAmbiguousMetaError(graph(429))).toBe(true)
    expect(isAmbiguousMetaError(graph(429, 4))).toBe(false)
    expect(isAmbiguousMetaError(graph(408, 100))).toBe(false)
  })

  it('un rechazo claro de Meta o un bug no es ambiguo', () => {
    expect(isAmbiguousMetaError(graph(400, 100))).toBe(false)
    expect(isAmbiguousMetaError(graph(403, 200))).toBe(false)
    expect(isAmbiguousMetaError(graph(400, 4))).toBe(false)
    expect(isAmbiguousMetaError(new TypeError('x is not a function'))).toBe(false)
    expect(isAmbiguousMetaError(new Error('otro'))).toBe(false)
    expect(isAmbiguousMetaError('cadena')).toBe(false)
  })
})
