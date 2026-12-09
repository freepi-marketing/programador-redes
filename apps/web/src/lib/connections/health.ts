/** Semáforo de cada conexión. Sin base ni red: se prueba solo. */

export type Health = 'ok' | 'warn' | 'bad'

export interface Verdict {
  health: Health
  /** Una línea para el renglón: por qué está así. */
  note: string | null
  /** Cuándo vence, en palabras: una fecha, "se renueva sola" o "no vence". */
  expiry: string
  /** Reconectar lo arregla (vencida, por vencer o desconectada). */
  reconnect?: true
}

const DAY_MS = 86_400_000
/** Con menos de esto para vencer, se avisa. Instagram por login se renueva solo a los 20 días: si llega aquí, falló. */
const WARN_DAYS = 15
/** Las estadísticas se leen cada 10 minutos: más de un día y medio sin leer es que algo pasa. */
const STALE_MS = 36 * 60 * 60_000
const STATS_NETWORKS = ['instagram', 'facebook', 'tiktok']

const date = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Mexico_City' })
const oneLine = (text: string) => {
  const chars = [...text.replace(/\s+/g, ' ').trim()]
  return chars.length > 140 ? `${chars.slice(0, 139).join('')}…` : chars.join('')
}

export function ago(iso: string, now: number): string {
  const min = Math.round((now - Date.parse(iso)) / 60_000)
  if (min < 1) return 'hace menos de un minuto'
  if (min < 60) return `hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 48) return `hace ${h} h`
  return `hace ${Math.round(h / 24)} días`
}

/** El inicio de sesión que reconecta esta cuenta; null si no hay uno. */
export function reconnectPath(network: string, meta: unknown, brandId: string): string | null {
  const m = meta && typeof meta === 'object' ? (meta as Record<string, unknown>) : {}
  if (network === 'tiktok') return `/brands/${brandId}/connect/tiktok`
  if (network === 'linkedin') return `/api/oauth/linkedin/start?brandId=${brandId}`
  if (network === 'instagram' && m.login === 'instagram') return `/api/oauth/instagram/start?brandId=${brandId}`
  if (network === 'instagram' || network === 'facebook') return `/api/oauth/meta/start?brandId=${brandId}`
  return null
}

export interface AccountInput {
  network: string
  status: 'active' | 'needs_reconnect' | 'disabled'
  meta: unknown
  scopes?: string[] | null
  token_expires_at: string | null
  stats_synced_at: string | null
  stats_error: string | null
  comments_error: string | null
}

const META_NEW_SCOPES = ['instagram_manage_contents', 'pages_manage_metadata', 'instagram_manage_messages'] as const

export function accountHealth(a: AccountInput, now: number): Verdict {
  const m = a.meta && typeof a.meta === 'object' ? (a.meta as Record<string, unknown>) : {}
  const renews = a.network === 'instagram' && m.login === 'instagram'
  const left = a.token_expires_at ? Date.parse(a.token_expires_at) - now : null
  const expiry = a.token_expires_at
    ? `${renews ? 'se renueva sola · ' : ''}vence el ${date.format(new Date(a.token_expires_at))}`
    : a.network === 'tiktok' ? 'la maneja Zernio' : 'no vence'

  if (a.status === 'disabled') return { health: 'bad', note: 'Deshabilitada.', expiry, reconnect: true }
  if (a.status === 'needs_reconnect') return { health: 'bad', note: 'Hay que volver a conectarla: lo programado en esta cuenta está en pausa.', expiry, reconnect: true }
  if (left !== null && left <= 0) return { health: 'bad', note: 'El acceso ya venció.', expiry, reconnect: true }
  if (left !== null && left < WARN_DAYS * DAY_MS) {
    const days = Math.max(1, Math.ceil(left / DAY_MS))
    return { health: 'warn', note: renews ? `Vence en ${days} días y no se ha podido renovar sola.` : `Vence en ${days} días: reconéctala antes.`, expiry, reconnect: true }
  }
  if (a.stats_error) return { health: 'warn', note: `Estadísticas: ${oneLine(a.stats_error)}`, expiry }
  if (a.comments_error) return { health: 'warn', note: `Comentarios: ${oneLine(a.comments_error)}`, expiry }
  if (STATS_NETWORKS.includes(a.network)) {
    if (!a.stats_synced_at) return { health: 'warn', note: 'Todavía no se leen sus estadísticas.', expiry }
    if (now - Date.parse(a.stats_synced_at) > STALE_MS) return { health: 'warn', note: `Las estadísticas no se leen desde ${ago(a.stats_synced_at, now)}.`, expiry }
  }
  const isMetaViaFb = (a.network === 'facebook' || (a.network === 'instagram' && !renews)) && Array.isArray(a.scopes)
  if (isMetaViaFb && META_NEW_SCOPES.some((s) => !a.scopes!.includes(s))) {
    return { health: 'ok', note: 'Reconecta para activar funciones nuevas (webhooks en tiempo real y borrado por API).', expiry, reconnect: true }
  }
  return { health: 'ok', note: null, expiry }
}

export interface AdAccountInput {
  status: 'active' | 'needs_reconnect'
  token_expires_at: string | null
  last_synced_at: string | null
  last_error: string | null
}

export function adAccountHealth(a: AdAccountInput, now: number): Verdict {
  const left = a.token_expires_at ? Date.parse(a.token_expires_at) - now : null
  const expiry = a.token_expires_at ? `vence el ${date.format(new Date(a.token_expires_at))}` : 'no vence'
  if (a.status === 'needs_reconnect' || (left !== null && left <= 0)) return { health: 'bad', note: 'Hay que volver a conectarla con Meta.', expiry, reconnect: true }
  if (left !== null && left < WARN_DAYS * DAY_MS) return { health: 'warn', note: `Vence en ${Math.max(1, Math.ceil(left / DAY_MS))} días: reconéctala antes.`, expiry, reconnect: true }
  if (a.last_error) return { health: 'warn', note: oneLine(a.last_error), expiry }
  if (!a.last_synced_at) return { health: 'warn', note: 'Todavía no se lee el gasto.', expiry }
  if (now - Date.parse(a.last_synced_at) > STALE_MS) return { health: 'warn', note: `El gasto no se lee desde ${ago(a.last_synced_at, now)}.`, expiry }
  return { health: 'ok', note: null, expiry }
}

/** El vigilante de Supabase avisa a los 10 minutos; aquí se adelanta el amarillo. */
export function workerHealth(lastTickAt: string | null, now: number): Verdict {
  if (!lastTickAt) return { health: 'warn', note: 'Todavía no hay latido registrado.', expiry: '' }
  const gap = now - Date.parse(lastTickAt)
  const note = `Último latido ${ago(lastTickAt, now)}.`
  if (gap > 10 * 60_000) return { health: 'bad', note: `${note} Lo programado no está saliendo.`, expiry: '' }
  if (gap > 3 * 60_000) return { health: 'warn', note, expiry: '' }
  return { health: 'ok', note, expiry: '' }
}

export const worst = (list: Health[]): Health => (list.includes('bad') ? 'bad' : list.includes('warn') ? 'warn' : 'ok')
