import type { Db } from '@programador/db'
import type { Network, Publisher, PublishResult } from '@programador/publishers'
import { processTarget, type Loaded, type Store } from './engine'
import type { ClaimedRow } from './load'

interface JobDeps {
  db: Db
  load(t: ClaimedRow): Promise<Loaded>
  publishers: Partial<Record<Network, Publisher>>
  store: Store
  assistStory?(loaded: Loaded): Promise<PublishResult | null>
}

const describeError = (err: unknown) => (err instanceof Error ? err.message : String(err))

/**
 * Cada ciclo: vence lo atrasado, reclama lo que toca y lo publica. Los destinos de una misma cuenta van en serie y en el
 * orden en que se reclamaron (las stories deben salir en orden); cuentas distintas van en paralelo.
 */
export async function publishDueTargets(deps: JobDeps, limit = 4, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return // el worker se está deteniendo: no reclamar nada

  const { data: expired, error: expireError } = await deps.db.rpc('expire_overdue_targets', {})
  if (expireError) throw expireError
  for (const t of expired ?? []) console.log(`[publish] ${t.id} vencida: ${t.last_error}`)

  const { data: claimed, error } = await deps.db.rpc('claim_due_targets', { p_limit: limit })
  if (error) throw error

  const byAccount = new Map<string, ClaimedRow[]>()
  for (const row of (claimed ?? []) as ClaimedRow[]) {
    const group = byAccount.get(row.social_account_id)
    if (group) group.push(row)
    else byAccount.set(row.social_account_id, [row])
  }

  await Promise.all(
    [...byAccount.values()].map(async (rows) => {
      for (const [i, row] of rows.entries()) {
        try {
          // Mientras esperaba su turno el lease pudo vencer: renovarlo, y si ya es de otro worker, saltarlo.
          if (i > 0 && !(await deps.store.extendLease(row))) {
            console.log(`[publish] ${row.id} lost (el lease venció mientras esperaba su turno)`)
            continue
          }
          const outcome = await processTarget(row, { ...deps, load: (t) => deps.load(t as ClaimedRow) })
          console.log(`[publish] ${row.id} ${outcome}`)
        } catch (err) {
          // Falla de infraestructura (base, R2): el lease vence y otro ciclo lo retoma.
          console.error(`[publish] ${row.id} error inesperado: ${describeError(err)}`)
        }
      }
    }),
  )
}
