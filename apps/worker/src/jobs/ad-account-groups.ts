import { readSecret, type Db } from '@programador/db'
import { isMetaPermission, isMetaRateLimit, isMetaTokenError, sanitize } from '@programador/publishers'

const RATE_LIMIT_WAIT_MS = 15 * 60_000
const MAX_ERROR_LENGTH = 500
export const RATE_LIMITED = 'Meta pidió esperar por exceso de llamadas; se reintentará solo.'

export interface AdAccountRow {
  id: string
  brand_id: string
  external_id: string
  status: string
  access_token_secret_id: string
  rate_limited_until: string | null
  created_at: string
}

export interface AdAccountGroup {
  externalId: string
  rows: AdAccountRow[]
}

const errorText = (err: unknown): string => {
  if (err instanceof Error) return err.message
  const message = (err as { message?: unknown } | null)?.message
  return typeof message === 'string' ? message : 'Error desconocido'
}

/** Una cuenta en varias marcas se lee una vez. Las que están en espera no entran. */
export async function loadAdAccountGroups(db: Db, now: Date): Promise<AdAccountGroup[]> {
  const { data, error } = await db.from('ad_accounts').select('id, brand_id, external_id, status, access_token_secret_id, rate_limited_until, created_at')
  if (error) throw error
  const groups = new Map<string, AdAccountRow[]>()
  for (const row of (data ?? []) as AdAccountRow[]) groups.set(row.external_id, [...(groups.get(row.external_id) ?? []), row])
  return [...groups]
    .filter(([, rows]) => !rows.some((r) => r.rate_limited_until && Date.parse(r.rate_limited_until) > now.getTime()))
    .map(([externalId, rows]) => ({ externalId, rows: rows.filter((r) => r.status === 'active').sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)) }))
    .filter((g) => g.rows.length > 0)
}

export type GroupResult = { ok: true } | { ok: false; error: string; rateLimited: boolean } | { ok: false; error: null; rateLimited: false }

/** Lee con el token de la fila más vieja; si Meta lo rechaza, esa fila pide reconectar y se prueba la siguiente. */
export async function withAdAccountToken(db: Db, group: AdAccountGroup, read: (token: string) => Promise<{ overQuota: boolean }>, now: Date, label: string): Promise<GroupResult> {
  const log = (result: { error: { message: string } | null }) => {
    if (result.error) console.error(`[${label}] ${group.externalId}:`, result.error.message)
  }
  const pause = async () => log(await db.from('ad_accounts').update({ rate_limited_until: new Date(now.getTime() + RATE_LIMIT_WAIT_MS).toISOString(), last_error: RATE_LIMITED }).eq('external_id', group.externalId))
  let last: GroupResult = { ok: false, error: null, rateLimited: false }
  for (const row of group.rows) {
    let token: string | null = null
    try {
      token = await readSecret(db, row.access_token_secret_id)
      if (!token) throw new Error('No hay token guardado para la cuenta publicitaria.')
      const { overQuota } = await read(token)
      if (overQuota) await pause()
      return { ok: true }
    } catch (err) {
      if (isMetaRateLimit(err)) {
        await pause()
        return { ok: false, error: RATE_LIMITED, rateLimited: true }
      }
      if (isMetaTokenError(err)) {
        // Con el token que falló: si la reconectaron mientras se leía, no se pausa.
        log(await db.from('ad_accounts').update({ status: 'needs_reconnect', last_error: 'Meta rechazó el acceso.' }).eq('id', row.id).eq('access_token_secret_id', row.access_token_secret_id))
        console.error(`[${label}] ${group.externalId}: token rechazado en ${row.id}`)
        last = { ok: false, error: 'Meta rechazó el acceso; reconecta la cuenta publicitaria.', rateLimited: false }
        continue
      }
      const message = sanitize(errorText(err), token).slice(0, MAX_ERROR_LENGTH)
      console.error(`[${label}] ${group.externalId}: ${message}`)
      // Otra marca pudo conectarla con un usuario que sí tiene permiso.
      if (isMetaPermission(err)) {
        last = { ok: false, error: message, rateLimited: false }
        continue
      }
      return { ok: false, error: message, rateLimited: false }
    }
  }
  return last
}
