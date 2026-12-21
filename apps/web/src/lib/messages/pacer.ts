import type { Db } from '@programador/db'

/** Pausa humana entre DMs consecutivos de una misma cuenta (8–12 s). */
export const DM_MIN_GAP_MS = 8_000
export const DM_MAX_GAP_MS = 12_000
/** Tope cercano al límite oficial de Meta (200/hora) para permitir alto volumen sin cruzar el muro de Meta. */
export const DM_HOURLY_CAP = 180
/** Pausa si Meta devuelve un error explícito de rate limit (15 min, igual que el worker). */
export const DM_RATE_LIMIT_COOLDOWN_MS = 15 * 60_000

const accountQueues = new Map<string, Promise<unknown>>()
const lastSentByAccount = new Map<string, number>()
const cooldownUntilByAccount = new Map<string, number>()

export function recordAccountRateLimit(socialAccountId: string, now = Date.now()): void {
  cooldownUntilByAccount.set(socialAccountId, now + DM_RATE_LIMIT_COOLDOWN_MS)
}

export function resetDmPacerForTests(): void {
  accountQueues.clear()
  lastSentByAccount.clear()
  cooldownUntilByAccount.clear()
}

export interface PaceCheckResult {
  ok: true
  waitedMs: number
}

export interface PaceBlockedResult {
  ok: false
  error: string
}

/**
 * Serializa y espacia los DMs salientes por cuenta de Instagram/Facebook:
 * - Si hay cooldown activo por rate limit de Meta, bloquea con aviso claro.
 * - Si la cuenta ya alcanzó DM_HOURLY_CAP en los últimos 60 min (incluyendo automáticos), bloquea.
 * - Si el último DM de esa cuenta salió hace menos de 8–12 s, espera la diferencia.
 */
export async function runWithDmPacing<T>(
  socialAccountId: string,
  fn: () => Promise<T>,
  opts: {
    db?: Db
    now?: () => number
    sleep?: (ms: number) => Promise<void>
    random?: () => number
    minGapMs?: number
    maxGapMs?: number
    hourlyCap?: number
  } = {},
): Promise<T | PaceBlockedResult> {
  const prev = accountQueues.get(socialAccountId) ?? Promise.resolve()
  let release!: () => void
  const next = new Promise<void>((r) => { release = r })
  const tail = prev.then(() => next)
  accountQueues.set(socialAccountId, tail)

  await prev
  try {
    const nowFn = opts.now ?? Date.now
    const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
    const rand = opts.random ?? Math.random
    const minGap = opts.minGapMs ?? DM_MIN_GAP_MS
    const maxGap = opts.maxGapMs ?? DM_MAX_GAP_MS
    const hourlyCap = opts.hourlyCap ?? DM_HOURLY_CAP

    const now = nowFn()
    const cooldownUntil = cooldownUntilByAccount.get(socialAccountId) ?? 0
    if (cooldownUntil > now) {
      const mins = Math.max(1, Math.ceil((cooldownUntil - now) / 60_000))
      return {
        ok: false,
        error: `Meta pidió pausa para esta cuenta; espera ~${mins} min antes de enviar más DMs.`,
      }
    }

    // Verifica tope horario real en BD (sumando automáticos + MCP + Bandeja) y último envío reciente.
    let lastTs = lastSentByAccount.get(socialAccountId) ?? 0
    if (opts.db) {
      const oneHourAgo = new Date(now - 60 * 60_000).toISOString()
      const [{ count }, { data: recent }] = await Promise.all([
        opts.db
          .from('dm_messages')
          .select('id', { count: 'exact', head: true })
          .eq('social_account_id', socialAccountId)
          .eq('direction', 'outbound')
          .gte('sent_at', oneHourAgo),
        opts.db
          .from('dm_messages')
          .select('sent_at')
          .eq('social_account_id', socialAccountId)
          .eq('direction', 'outbound')
          .order('sent_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ])
      if ((count ?? 0) >= hourlyCap) {
        return {
          ok: false,
          error: `Para proteger la cuenta de bloqueos de Meta, se alcanzó el tope seguro de ${hourlyCap} DMs en la última hora (incluyendo automáticos). Intenta de nuevo en unos minutos.`,
        }
      }
      if (recent?.sent_at) {
        const dbTs = new Date(recent.sent_at).getTime()
        if (!Number.isNaN(dbTs) && dbTs > lastTs) lastTs = dbTs
      }
    }

    const gap = Math.round(minGap + rand() * Math.max(0, maxGap - minGap))
    const elapsed = nowFn() - lastTs
    if (lastTs > 0 && elapsed < gap) {
      await sleep(gap - elapsed)
    }

    const result = await fn()
    lastSentByAccount.set(socialAccountId, nowFn())
    return result
  } finally {
    release()
    if (accountQueues.get(socialAccountId) === tail) {
      accountQueues.delete(socialAccountId)
    }
  }
}
