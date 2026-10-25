import type { Db } from '@programador/db'
import type { Network, Publisher } from '@programador/publishers'
import { processTarget, type Loaded, type Store } from './engine'
import type { ClaimedRow } from './load'

interface JobDeps {
  db: Db
  load(t: ClaimedRow): Promise<Loaded>
  publishers: Partial<Record<Network, Publisher>>
  store: Store
}

/** Cada ciclo: vence lo atrasado, reclama lo que toca y lo publica. */
export async function publishDueTargets(deps: JobDeps, limit = 4): Promise<void> {
  const { data: expired, error: expireError } = await deps.db.rpc('expire_overdue_targets', {})
  if (expireError) throw expireError
  for (const t of expired ?? []) console.log(`[publish] ${t.id} vencida: ${t.last_error}`)

  const { data: claimed, error } = await deps.db.rpc('claim_due_targets', { p_limit: limit })
  if (error) throw error
  await Promise.all(
    (claimed ?? []).map(async (row) => {
      try {
        const outcome = await processTarget(row as ClaimedRow, { ...deps, load: (t) => deps.load(t as ClaimedRow) })
        console.log(`[publish] ${row.id} ${outcome}`)
      } catch (err) {
        // Falla de infraestructura (base, R2): el lease vence y otro ciclo lo retoma.
        console.error(`[publish] ${row.id} error inesperado: ${err instanceof Error ? err.message : String(err)}`)
      }
    }),
  )
}
