import type { Database, Db, Json } from '@programador/db'
import type { PublishResult } from '@programador/publishers'
import type { Claimed, Store } from './engine'

// Un token ausente nunca debe coincidir; '' lo rechaza Postgres como uuid inválido, así que se usa el uuid nulo.
const NIL_UUID = '00000000-0000-0000-0000-000000000000'
const leaseOf = (t: Claimed) => t.lease_token ?? NIL_UUID

const PUBLISHED_RETRY_MS = [200, 800] // 3 intentos en total
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const pick = <T>(v: unknown, type: 'string' | 'number'): T | null => (typeof v === type ? (v as T) : null)

/** Del error de Graph solo se guarda lo útil para diagnosticar, no el cuerpo completo. */
export function summarize(r: PublishResult): Json {
  if (r.kind === 'done') return { externalId: r.externalId, permalink: r.permalink }
  if (r.kind === 'pending') return { checkpoint: r.checkpoint, retryInSec: r.retryInSec, ...(r.commit ? { commit: true } : {}) }
  const body = (r.raw as { error?: Record<string, unknown> } | null | undefined)?.error
  const e = typeof body === 'object' && body !== null ? body : {}
  return {
    category: r.category,
    message: r.message,
    code: pick<number>(e.code, 'number'),
    subcode: pick<number>(e.error_subcode, 'number'),
    userMessage: pick<string>(e.error_user_msg, 'string'),
    fbtrace_id: pick<string>(e.fbtrace_id, 'string'),
  }
}

export function createStore(db: Db): Store {
  // Toda escritura va condicionada al lease: si otro worker ya tomó el destino, no se toca.
  const update = async (t: Claimed, fields: Database['public']['Tables']['post_targets']['Update']) => {
    const { data, error } = await db
      .from('post_targets')
      .update(fields)
      .eq('id', t.id)
      .eq('lease_token', leaseOf(t))
      .select('id')
    if (error) throw error
    return (data ?? []).length > 0
  }
  const later = (sec: number) => new Date(Date.now() + sec * 1000).toISOString()

  return {
    saveCheckpoint: (t, checkpoint) => update(t, { checkpoint }),
    markCommitting: (t, checkpoint) => update(t, { checkpoint, committed_at: new Date().toISOString() }),
    uncommit: (t, checkpoint) => update(t, { committed_at: null, checkpoint }),
    async markPublished(t, externalId, permalink) {
      // Ya salió en la red: si la base falla, insistir antes de rendirse (si no, el destino se reintentaría).
      const fields = {
        status: 'published' as const, external_id: externalId, permalink, published_at: new Date().toISOString(),
        checkpoint: null, lease_token: null, next_attempt_at: null, last_error: null, claim_count: 0,
      }
      for (let i = 0; ; i++) {
        try {
          return await update(t, fields)
        } catch (err) {
          if (i >= PUBLISHED_RETRY_MS.length) throw err
          await sleep(PUBLISHED_RETRY_MS[i])
        }
      }
    },
    markNeedsReview: (t, message) =>
      update(t, { status: 'needs_review', last_error: message, next_attempt_at: null, lease_token: null, claim_count: 0 }),
    markWaiting: (t, checkpoint, retryInSec) =>
      update(t, { status: 'scheduled', checkpoint, next_attempt_at: later(retryInSec), lease_token: null, claim_count: 0 }),
    markRetry: (t, attempts, retryInSec, checkpoint, message) =>
      update(t, {
        status: 'scheduled', attempts, checkpoint, last_error: message, next_attempt_at: later(retryInSec), lease_token: null, claim_count: 0,
      }),
    markFailed: (t, message) =>
      update(t, { status: 'failed', last_error: message, checkpoint: null, next_attempt_at: null, lease_token: null, claim_count: 0 }),
    async pauseAccount(t, message) {
      const { data, error } = await db.rpc('pause_account', {
        p_account_id: t.social_account_id, p_target_id: t.id, p_lease_token: leaseOf(t), p_message: message,
      })
      if (error) throw error
      return data === true
    },
    async extendLease(t) {
      const { data, error } = await db.rpc('extend_lease', { p_target_id: t.id, p_lease_token: leaseOf(t) })
      if (error) throw error
      return data === true
    },
    async logEvent(t, step, result) {
      const { error } = await db.from('publish_events').insert({
        post_target_id: t.id, attempt: t.attempts + 1, request_summary: { step }, response: summarize(result), result_kind: result.kind,
      })
      if (error) console.error(`[publish] ${t.id} no se pudo registrar el evento: ${error.message}`)
    },
  }
}
