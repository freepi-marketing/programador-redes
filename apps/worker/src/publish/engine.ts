import { readStoryAssist, type Checkpoint, type Json, type Network, type Publisher, type PublishResult, type PublishContext, type TargetDraft, type TargetInput } from '@programador/publishers'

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
  /** Ya pasó por el punto sin retorno: pudo haberse publicado. */
  committed_at: string | null
  social_account_id: string
}

export interface Loaded {
  network: Network
  brandName?: string
  accountName?: string
  postId?: string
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
  /** Guarda el checkpoint del punto sin retorno y marca committed_at. */
  markCommitting(t: Claimed, checkpoint: Checkpoint): Promise<boolean>
  /** Estado "Revisar": no se sabe si salió; conserva el checkpoint y lo resuelve una persona. */
  markNeedsReview(t: Claimed, message: string): Promise<boolean>
  /** Meta rechazó la llamada irreversible sin publicar: committed_at = null y checkpoint = revertTo. */
  uncommit(t: Claimed, checkpoint: Checkpoint | null): Promise<boolean>
  logEvent(t: Claimed, step: number, result: PublishResult): Promise<void>
}

export interface EngineDeps {
  load(t: Claimed): Promise<Loaded>
  publishers: Partial<Record<Network, Publisher>>
  store: Store
  /** Si el destino es una historia asistida por Telegram, la entrega ahí en lugar de llamar a Meta. */
  assistStory?(loaded: Loaded): Promise<PublishResult | null>
}

export type Outcome = 'published' | 'waiting' | 'retry' | 'failed' | 'paused' | 'review' | 'lost'

const held = async (write: Promise<boolean>, outcome: Outcome): Promise<Outcome> => ((await write) ? outcome : 'lost')

const afterCommit = (message: string) => `Después de publicar: ${message}`

/**
 * Publica un destino reclamado: valida, ejecuta los pasos del adaptador (los inmediatos seguidos, guardando el checkpoint
 * tras cada uno) y deja el destino publicado, esperando, por reintentar, fallido, en revisión o con la cuenta pausada.
 *
 * Punto sin retorno: un `pending` con `commit` se guarda (con committed_at) antes de la llamada irreversible, que se hace
 * enseguida con `fresh: true`. Desde ahí el destino pudo haber salido, así que ninguna falla lo marca como fallido ni lo
 * reinicia: va a revisión ("Revisar").
 */
export async function processTarget(target: Claimed, deps: EngineDeps): Promise<Outcome> {
  const { store } = deps
  let committed = Boolean(target.committed_at)
  const review = (message: string) => held(store.markNeedsReview(target, message), 'review')

  let loaded: Loaded
  try {
    loaded = await deps.load(target)
  } catch (err) {
    if (!(err instanceof LoadError)) throw err // infraestructura: el lease vence y se reintenta
    if (committed) return review(afterCommit(err.message)) // sin contexto no se puede comprobar si salió
    return err.category === 'account'
      ? held(store.pauseAccount(target, err.message), 'paused')
      : held(store.markFailed(target, err.message), 'failed')
  }

  const publisher = deps.publishers[loaded.network]
  if (!publisher) {
    const message = `Todavía no se puede publicar en ${loaded.network}.`
    return committed ? review(afterCommit(message)) : held(store.markFailed(target, message), 'failed')
  }

  // Lo comprometido ya se validó antes del punto sin retorno; volver a validar podría marcar como fallido algo que salió.
  if (!committed) {
    const errors = publisher.validate(loaded.draft).filter((i) => i.severity === 'error')
    if (errors.length) return held(store.markFailed(target, errors.map((e) => e.message).join(' ')), 'failed')
  }

  // Historia asistida por Telegram: entrega el archivo y los datos del sticker al chat en lugar de publicarla por API.
  if (!committed && loaded.input.format === 'story' && readStoryAssist(loaded.input.options) && deps.assistStory) {
    const result = await deps.assistStory(loaded)
    if (result) {
      await store.logEvent(target, 1, result)
      if (result.kind === 'done') return held(store.markPublished(target, result.externalId, result.permalink), 'published')
      if (result.kind === 'error') {
        if (result.category === 'transient') {
          const nextAttempts = target.attempts + 1
          return nextAttempts >= MAX_ATTEMPTS
            ? held(store.markFailed(target, result.message), 'failed')
            : held(store.markRetry(target, nextAttempts, retryDelaySec(nextAttempts), null, result.message), 'retry')
        }
        return held(store.markFailed(target, result.message), 'failed')
      }
    }
  }

  let checkpoint = (target.checkpoint ?? null) as Checkpoint | null
  let fresh = false
  for (let step = 1; ; step++) {
    // fresh solo vive en memoria: indica al adaptador que el checkpoint committing se acaba de guardar.
    const result = await publisher.publish(loaded.input, loaded.ctx, fresh && checkpoint ? { ...checkpoint, fresh: true } : checkpoint)
    fresh = false
    await store.logEvent(target, step, result)

    if (result.kind === 'done') return held(store.markPublished(target, result.externalId, result.permalink), 'published')

    if (result.kind === 'pending') {
      if (result.commit) {
        // Nunca se corta entre guardar committing y la llamada irreversible, aunque se acabe el presupuesto de pasos.
        if (!(await store.markCommitting(target, result.checkpoint)) || !(await store.extendLease(target))) return 'lost'
        committed = true
        checkpoint = result.checkpoint
        fresh = true
        continue
      }
      if (result.retryInSec === 0 && step < MAX_INLINE_STEPS) {
        if (!(await store.saveCheckpoint(target, result.checkpoint)) || !(await store.extendLease(target))) return 'lost'
        checkpoint = result.checkpoint
        continue
      }
      return held(store.markWaiting(target, result.checkpoint, Math.max(result.retryInSec, 5)), 'waiting')
    }

    if (result.category === 'uncertain') return review(result.message)
    if (result.notApplied) {
      // Rechazo claro de Meta en la llamada irreversible: no salió nada. Se deshace el compromiso y sigue el manejo normal.
      const revertTo = result.revertTo ?? null
      if (!(await store.uncommit(target, revertTo))) return 'lost'
      committed = false
      checkpoint = revertTo
    }
    if (committed && (result.category !== 'transient' || result.restart)) return review(afterCommit(result.message))

    if (result.category === 'account') return held(store.pauseAccount(target, result.message), 'paused')
    if (result.category === 'content') return held(store.markFailed(target, result.message), 'failed')

    const attempts = target.attempts + 1
    if (attempts >= MAX_ATTEMPTS) {
      const message = `${result.message} (se intentó ${MAX_ATTEMPTS} veces)`
      return committed ? review(afterCommit(message)) : held(store.markFailed(target, message), 'failed')
    }
    return held(
      store.markRetry(target, attempts, result.retryInSec ?? retryDelaySec(attempts), result.restart ? null : checkpoint, result.message),
      'retry',
    )
  }
}
