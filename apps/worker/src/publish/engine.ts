import type { Checkpoint, Json, Network, Publisher, PublishResult, PublishContext, TargetDraft, TargetInput } from '@programador/publishers'

export const MAX_ATTEMPTS = 5
export const MAX_INLINE_STEPS = 8
const BACKOFF_SEC = [60, 300, 900, 3600]

export function retryDelaySec(attempts: number): number {
  return BACKOFF_SEC[Math.min(attempts, BACKOFF_SEC.length) - 1]
}

/** Lo que el motor necesita del destino reclamado por claim_due_targets. */
export interface Claimed {
  id: string
  lease_token: string | null
  attempts: number
  checkpoint: Json | null
  social_account_id: string
}

export interface Loaded {
  network: Network
  draft: TargetDraft
  input: TargetInput
  ctx: PublishContext
}

/** Problema detectado al cargar el contexto: de la cuenta (pausar) o del contenido (fallar). */
export class LoadError extends Error {
  constructor(readonly category: 'account' | 'content', message: string) {
    super(message)
    this.name = 'LoadError'
  }
}

/** Escrituras del motor. Todas exigen el lease_token: devuelven false si otro worker ya tomó el destino. */
export interface Store {
  saveCheckpoint(t: Claimed, checkpoint: Checkpoint): Promise<boolean>
  markPublished(t: Claimed, externalId: string | null, permalink: string | null): Promise<boolean>
  markWaiting(t: Claimed, checkpoint: Checkpoint, retryInSec: number): Promise<boolean>
  markRetry(t: Claimed, attempts: number, retryInSec: number, checkpoint: Checkpoint | null, message: string): Promise<boolean>
  markFailed(t: Claimed, message: string): Promise<boolean>
  pauseAccount(t: Claimed, message: string): Promise<boolean>
  extendLease(t: Claimed): Promise<boolean>
  logEvent(t: Claimed, step: number, result: PublishResult): Promise<void>
}

export interface EngineDeps {
  load(t: Claimed): Promise<Loaded>
  publishers: Partial<Record<Network, Publisher>>
  store: Store
}

export type Outcome = 'published' | 'waiting' | 'retry' | 'failed' | 'paused' | 'lost'

const held = async (write: Promise<boolean>, outcome: Outcome): Promise<Outcome> => ((await write) ? outcome : 'lost')

/**
 * Publica un destino reclamado: valida, ejecuta los pasos del adaptador (los inmediatos seguidos, guardando el checkpoint
 * tras cada uno) y deja el destino publicado, esperando, por reintentar, fallido o con la cuenta pausada.
 */
export async function processTarget(target: Claimed, deps: EngineDeps): Promise<Outcome> {
  const { store } = deps
  let loaded: Loaded
  try {
    loaded = await deps.load(target)
  } catch (err) {
    if (!(err instanceof LoadError)) throw err // infraestructura: el lease vence y se reintenta
    return err.category === 'account'
      ? held(store.pauseAccount(target, err.message), 'paused')
      : held(store.markFailed(target, err.message), 'failed')
  }

  const publisher = deps.publishers[loaded.network]
  if (!publisher) return held(store.markFailed(target, `Todavía no se puede publicar en ${loaded.network}.`), 'failed')

  const errors = publisher.validate(loaded.draft).filter((i) => i.severity === 'error')
  if (errors.length) return held(store.markFailed(target, errors.map((e) => e.message).join(' ')), 'failed')

  let checkpoint = (target.checkpoint ?? null) as Checkpoint | null
  for (let step = 1; ; step++) {
    const result = await publisher.publish(loaded.input, loaded.ctx, checkpoint)
    await store.logEvent(target, step, result)

    if (result.kind === 'done') return held(store.markPublished(target, result.externalId, result.permalink), 'published')

    if (result.kind === 'pending') {
      if (result.retryInSec === 0 && step < MAX_INLINE_STEPS) {
        if (!(await store.saveCheckpoint(target, result.checkpoint)) || !(await store.extendLease(target))) return 'lost'
        checkpoint = result.checkpoint
        continue
      }
      return held(store.markWaiting(target, result.checkpoint, Math.max(result.retryInSec, 5)), 'waiting')
    }

    if (result.category === 'account') return held(store.pauseAccount(target, result.message), 'paused')
    if (result.category === 'content') return held(store.markFailed(target, result.message), 'failed')

    const attempts = target.attempts + 1
    if (attempts >= MAX_ATTEMPTS) {
      return held(store.markFailed(target, `${result.message} (se intentó ${MAX_ATTEMPTS} veces)`), 'failed')
    }
    return held(
      store.markRetry(target, attempts, result.retryInSec ?? retryDelaySec(attempts), result.restart ? null : checkpoint, result.message),
      'retry',
    )
  }
}
