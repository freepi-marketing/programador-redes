export const MAX_PROBE_ATTEMPTS = 5
const DELAYS_SEC = [60, 300, 900, 3600]

/** Espera antes del siguiente intento, según cuántos intentos fallidos lleva (1 = el primero falló). */
export function probeRetryDelaySec(attempts: number): number {
  return DELAYS_SEC[Math.min(attempts, DELAYS_SEC.length) - 1]
}
