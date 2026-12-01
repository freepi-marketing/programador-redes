import type { Db } from '@programador/db'
import type { ReplyResult } from '@programador/comments'

export type AutoReply = (input: { commentId: string; text: string; ruleId: string | null }) => Promise<ReplyResult>
export type AutoOutcome = 'sent' | 'retry' | 'failed' | 'verify' | 'answered'

const INTERRUPTED = 'El envío se interrumpió; revisa en la red si salió.'

export function outcomeOf(result: ReplyResult): AutoOutcome {
  if (result.ok) return 'sent'
  if (result.alreadyAnswered) return 'answered'
  if (result.verify) return 'verify'
  if (result.retry) return 'retry'
  return 'failed'
}

/** Envía lo que las reglas encolaron. Nunca registra textos: solo ids y resultados. */
export async function sendAutoReplies({ db, reply, limit = 10, log = console }: {
  db: Db
  reply: AutoReply
  limit?: number
  log?: Pick<Console, 'error'>
}): Promise<number> {
  const { data, error } = await db.rpc('claim_auto_replies', { p_limit: limit })
  if (error) throw error
  let sent = 0
  for (const c of data ?? []) {
    let result: ReplyResult
    if (!c.auto_reply_text) {
      result = { ok: false, error: 'La regla no tenía texto para responder.' }
    } else {
      try {
        result = await reply({ commentId: c.id, text: c.auto_reply_text, ruleId: c.auto_rule_id })
      } catch (err) {
        // No sabemos en qué punto falló: se pide revisar en vez de arriesgar una respuesta doble.
        log.error('[auto-replies] error inesperado en', c.id, err instanceof Error ? err.name : 'desconocido')
        result = { ok: false, verify: true, error: INTERRUPTED }
      }
    }
    const outcome = outcomeOf(result)
    const { error: finishError } = await db.rpc('finish_auto_reply', { p_comment_id: c.id, p_outcome: outcome, p_error: result.ok ? undefined : result.error })
    if (finishError) log.error('[auto-replies] no se pudo cerrar', c.id, finishError.message)
    if (outcome === 'sent') sent++
  }
  return sent
}
