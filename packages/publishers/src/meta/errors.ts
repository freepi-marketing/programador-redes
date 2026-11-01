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
// Límite por cuenta (Business Use Case): 80001 páginas, 80002 Instagram y el resto del rango 80000.
const isBusinessUseCaseLimit = (code: number) => code >= 80000 && code < 81000
// Errores genéricos de Graph: Meta pudo o no haber hecho el cambio.
const AMBIGUOUS_CODES = new Set([1, 2, -1, -2])

const errorName = (err: unknown): string | undefined =>
  typeof err === 'object' && err !== null && typeof (err as { name?: unknown }).name === 'string' ? (err as { name: string }).name : undefined

/** Sin respuesta de Meta: timeout, abort o falla de red de fetch (TypeError con cause). */
function isNoResponse(err: unknown): boolean {
  const name = errorName(err)
  return name === 'TimeoutError' || name === 'AbortError' || (err instanceof TypeError && err.cause !== undefined)
}

/**
 * La llamada pudo haber surtido efecto aunque falló: timeout, abort, falla de red, HTTP 5xx o códigos 1, 2, -1, -2.
 * Tras una llamada irreversible significa "no se sabe si salió".
 */
export function isAmbiguousMetaError(err: unknown): boolean {
  if (err instanceof GraphError) {
    // Sin sobre de Meta (code indefinido), un 408/429 viene de un proxy/edge: la petición pudo llegar a Meta.
    if (err.code === undefined && (err.status === 408 || err.status === 429)) return true
    return err.status >= 500 || (err.code !== undefined && AMBIGUOUS_CODES.has(err.code))
  }
  return isNoResponse(err)
}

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
    if (isMetaRateLimit(err)) {
      return { category: 'transient', message: 'Meta pidió esperar por exceso de llamadas.', retryInSec: 900 }
    }
    if (status >= 500 || (code !== undefined && AMBIGUOUS_CODES.has(code))) {
      return { category: 'transient', message: `Falla temporal de Meta: ${detail}` }
    }
    return { category: 'content', message: `Meta rechazó la publicación: ${detail}` }
  }
  if (isNoResponse(err)) {
    return { category: 'transient', message: 'Meta no respondió a tiempo.' }
  }
  // Un TypeError sin cause no viene de la red: es un bug nuestro y reintentar no lo arregla.
  if (err instanceof TypeError) {
    return { category: 'content', message: 'Error inesperado al publicar.' }
  }
  return { category: 'transient', message: 'Error inesperado al publicar.' }
}

/** Meta pide esperar: límite de la app, del usuario o de la cuenta. */
export function isMetaRateLimit(err: unknown): boolean {
  return err instanceof GraphError && err.code !== undefined && (RATE_LIMIT_CODES.has(err.code) || isBusinessUseCaseLimit(err.code))
}

/** Sin permiso (10 o 200-299): no es un token vencido, pero insistir no sirve. */
export function isMetaPermission(err: unknown): boolean {
  return err instanceof GraphError && err.code !== undefined && (err.code === 10 || (err.code >= 200 && err.code < 300))
}

/** El token ya no sirve (190: vencido o revocado; 102: sesión inválida): la cuenta debe reconectarse. */
export function isMetaTokenError(err: unknown): boolean {
  return err instanceof GraphError && (err.code === 190 || err.code === 102)
}
