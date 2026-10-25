import type { Database, Db, Json } from '@programador/db'
import type { PublishResult } from '@programador/publishers'
import type { Claimed, Store } from './engine'

// Un token ausente nunca debe coincidir; '' lo rechaza Postgres como uuid inválido, así que se usa el uuid nulo.
const NIL_UUID = '00000000-0000-0000-0000-000000000000'
const leaseOf = (t: Claimed) => t.lease_token ?? NIL_UUID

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
  const summary = (r: PublishResult): Json =>
    r.kind === 'done'
      ? { externalId: r.externalId, permalink: r.permalink }
      : r.kind === 'pending'
        ? { checkpoint: r.checkpoint, retryInSec: r.retryInSec }
        : { category: r.category, message: r.message, raw: (r.raw ?? null) as Json }

  return {
    saveCheckpoint: (t, checkpoint) => update(t, { checkpoint }),
    markPublished: (t, externalId, permalink) =>
      update(t, {
        status: 'published', external_id: externalId, permalink, published_at: new Date().toISOString(),
        checkpoint: null, lease_token: null, next_attempt_at: null, last_error: null, claim_count: 0,
      }),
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
        post_target_id: t.id, attempt: t.attempts + 1, request_summary: { step }, response: summary(result), result_kind: result.kind,
      })
      if (error) console.error(`[publish] ${t.id} no se pudo registrar el evento: ${error.message}`)
    },
  }
}
