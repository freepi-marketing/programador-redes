import { describe, expect, it } from 'vitest'
import { GraphError } from '../../src/meta/graph'
import { classifyMetaError } from '../../src/meta/errors'

const graph = (status: number, code?: number, subcode?: number, userMessage?: string) =>
  new GraphError('error de Meta', status, code, subcode, {}, userMessage)

describe('classifyMetaError', () => {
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
    expect(classifyMetaError(new TypeError('fetch failed')).category).toBe('transient')
  })
})
