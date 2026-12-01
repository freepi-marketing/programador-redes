import { readSecret, type Db } from '@programador/db'
import type { Network, PublishContext, Remover } from '@programador/publishers'

export const MAX_REMOVAL_ATTEMPTS = 3
const RETRY_SEC = 600
const MANUAL = 'No se puede eliminar desde aquí; bórrala en la app y márcala como eliminada.'

export interface RemoveDeps {
  db: Db
  removers: Partial<Record<Network, Remover>>
  /** Por defecto lee la cuenta y su token de la base. */
  loadAccount?: (id: string) => Promise<{ network: Network; status: string; ctx: PublishContext }>
}

async function loadAccountFrom(db: Db, id: string) {
  const { data, error } = await db.from('social_accounts').select('network, external_id, status, meta, access_token_secret_id').eq('id', id).single()
  if (error) throw error
  const token = data.access_token_secret_id ? await readSecret(db, data.access_token_secret_id) : null
  return {
    network: data.network as Network,
    status: token ? data.status : 'needs_reconnect',
    ctx: { accessToken: token ?? '', accountId: data.external_id, meta: (data.meta ?? {}) as Record<string, unknown> },
  }
}

export async function removeTargets(deps: RemoveDeps, limit = 5): Promise<void> {
  const { data: claimed, error } = await deps.db.rpc('claim_removals', { p_limit: limit })
  if (error) throw error
  const load = deps.loadAccount ?? ((id: string) => loadAccountFrom(deps.db, id))

  for (const row of claimed ?? []) {
    const finish = async (outcome: 'removed' | 'retry' | 'failed', message?: string) => {
      const { error: finishError } = await deps.db.rpc('finish_removal', {
        p_target_id: row.id, p_outcome: outcome, p_error: message, p_retry_sec: RETRY_SEC,
      })
      if (finishError) throw finishError
      console.log(`[remove] ${row.id} ${outcome}${message ? `: ${message}` : ''}`)
    }
    try {
      const account = await load(row.social_account_id)
      const remover = deps.removers[account.network]
      if (!remover || !row.external_id) { await finish('failed', MANUAL); continue }
      if (account.status !== 'active') { await finish('failed', 'La cuenta necesita reconectarse.'); continue }
      const result = await remover.remove(row.external_id, account.ctx)
      if (result.kind === 'removed') await finish('removed')
      else if (result.transient && row.removal_attempts < MAX_REMOVAL_ATTEMPTS) await finish('retry', result.message)
      else await finish('failed', result.message)
    } catch (err) {
      // Falla de base o de lectura: el candado vence en 5 minutos y otro ciclo lo retoma.
      console.error(`[remove] ${row.id} error inesperado: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
}
