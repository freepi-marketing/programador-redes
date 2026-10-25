import type { ErrorCategory } from '../types'
import { GraphError } from './graph'

export interface ClassifiedError {
  category: ErrorCategory
  message: string
  retryInSec?: number
  /** El contenedor o la subida ya no sirve: hay que empezar de cero. */
  restart?: boolean
}

// Subcódigos de Instagram (developers.facebook.com, "Error Codes", revisado 2026-10-24).
const RETRY_SAME = new Set([2207001, 2207003, 2207027, 2207032])
const RETRY_NEW_CONTAINER = new Set([2207006, 2207008, 2207020, 2207053])
const ACCOUNT_SUBCODES = new Set([2207050, 2207051])
const RATE_LIMIT_CODES = new Set([4, 17, 32, 613])

export function classifyMetaError(err: unknown): ClassifiedError {
  if (err instanceof GraphError) {
    const { status, code, subcode } = err
    const detail = err.userMessage ?? err.message
    if (subcode && ACCOUNT_SUBCODES.has(subcode)) {
      return { category: 'account', message: `Instagram restringió la cuenta: ${detail}` }
    }
    if (code === 9 || subcode === 2207042) {
      return { category: 'transient', message: 'Se alcanzó el límite diario de publicaciones; se reintentará más tarde.', retryInSec: 3600 }
    }
    if (code === 190 || code === 102 || code === 10 || (code !== undefined && code >= 200 && code < 300)) {
      return { category: 'account', message: 'Meta rechazó el token o los permisos de la cuenta; hay que reconectarla.' }
    }
    if (subcode && RETRY_NEW_CONTAINER.has(subcode)) {
      return { category: 'transient', message: `Meta pidió volver a empezar la publicación: ${detail}`, restart: true }
    }
    if (subcode && RETRY_SAME.has(subcode)) {
      return { category: 'transient', message: `Falla temporal de Meta: ${detail}` }
    }
    if (code !== undefined && RATE_LIMIT_CODES.has(code)) {
      return { category: 'transient', message: 'Meta pidió esperar por exceso de llamadas.', retryInSec: 900 }
    }
    if (status >= 500 || code === 1 || code === 2 || code === -1 || code === -2) {
      return { category: 'transient', message: `Falla temporal de Meta: ${detail}` }
    }
    return { category: 'content', message: `Meta rechazó la publicación: ${detail}` }
  }
  if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError' || err instanceof TypeError)) {
    return { category: 'transient', message: 'Meta no respondió a tiempo.' }
  }
  return { category: 'transient', message: 'Error inesperado al publicar.' }
}
