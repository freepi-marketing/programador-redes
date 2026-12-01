import { createHash } from 'node:crypto'
import { readSecret, type Db, type Json } from '@programador/db'
import { COMMENT_TEXT_LIMIT } from '@programador/publishers/rules'
import { GraphError, isAmbiguousMetaError, isMetaRateLimit, isMetaTokenError, sanitize, ZernioError, type SentReply } from '@programador/publishers'

const CLAIM_MS = 2 * 60_000
const SAVED_LATER = 'La respuesta salió, pero no se pudo guardar aquí; aparecerá en la próxima sincronización. No la envíes de nuevo.'
const AUTO_BUSY = 'Una regla automática lo está respondiendo.'
const VERIFY = 'No sabemos si la respuesta salió. Revisa la publicación en la red antes de volver a intentar.'

export interface ReplySendInput {
  network: keyof typeof COMMENT_TEXT_LIMIT
  accountExternalId: string
  meta: Json
  token: string
  postId: string
  targetId: string
  text: string
  idempotencyKey: string
}
export type ReplySender = (input: ReplySendInput) => Promise<SentReply>

/** retry: conviene intentarlo de nuevo más tarde (límite de la red u otro envío en curso). */
export type ReplyResult =
  | { ok: true; warning?: string }
  | { ok: false; error: string; verify?: boolean; alreadyAnswered?: boolean; retry?: boolean }

const isMetaPermission = (err: unknown) => err instanceof GraphError && err.code !== undefined && (err.code === 10 || (err.code >= 200 && err.code < 300))
const isAmbiguous = (err: unknown) => (err instanceof ZernioError ? err.status >= 500 : isAmbiguousMetaError(err))

/**
 * Por acción de una persona (userId) o del worker de respuestas automáticas (userId null y auto).
 * Quien llama ya comprobó que es del equipo o que es el worker.
 */
export async function replyToComment(
  { service, send, now = new Date() }: { service: Db; send: ReplySender; now?: Date },
  { commentId, text: rawText, userId, allowAgain = false, auto }: {
    commentId: string
    text: string
    userId: string | null
    allowAgain?: boolean
    auto?: { ruleId: string | null }
  },
): Promise<ReplyResult> {
  const text = rawText.trim()
  if (!text) return { ok: false, error: 'Escribe la respuesta.' }

  const { data: comment } = await service
    .from('post_comments')
    .select('id, social_account_id, brand_id, external_comment_id, external_post_id, parent_external_id, is_own')
    .eq('id', commentId)
    .maybeSingle()
  if (!comment) return { ok: false, error: 'Comentario no encontrado.' }
  if (comment.is_own) return { ok: false, error: 'Es una respuesta de la marca.' }

  const { data: account } = await service
    .from('social_accounts')
    .select('id, network, external_id, display_name, status, access_token_secret_id, meta')
    .eq('id', comment.social_account_id)
    .maybeSingle()
  if (!account) return { ok: false, error: 'Cuenta no encontrada.' }
  const network = account.network as keyof typeof COMMENT_TEXT_LIMIT
  const limit = COMMENT_TEXT_LIMIT[network]
  if (!limit) return { ok: false, error: 'Esta red no admite respuestas desde aquí.' }
  if (text.length > limit) return { ok: false, error: `La respuesta pasa del límite de ${limit} caracteres.` }
  if (account.status !== 'active' || !account.access_token_secret_id) return { ok: false, error: 'Reconecta la cuenta desde su marca para responder.' }
  const secretId = account.access_token_secret_id
  const token = await readSecret(service, secretId)
  if (!token) return { ok: false, error: 'Reconecta la cuenta desde su marca para responder.' }

  const stamp = now.toISOString()
  const { data: claimed, error: claimError } = await service
    .from('post_comments')
    .update({ reply_claimed_at: stamp })
    .eq('id', commentId)
    .or(`reply_claimed_at.is.null,reply_claimed_at.lt.${new Date(now.getTime() - CLAIM_MS).toISOString()}`)
    .select('id, status, auto_state')
  if (claimError) return { ok: false, error: 'No se pudo preparar el envío.' }
  if (!claimed?.length) return { ok: false, retry: true, error: 'Esta respuesta se está enviando o espera revisión; intenta en un par de minutos.' }
  const release = () => service.from('post_comments').update({ reply_claimed_at: null }).eq('id', commentId)
  const autoState = claimed[0]!.auto_state
  // La Bandeja y Claude no pisan a una regla; el worker solo envía lo que tomó.
  if (auto ? autoState !== 'sending' : autoState === 'queued' || autoState === 'sending') {
    await release()
    return { ok: false, error: auto ? 'La respuesta automática ya no está en cola.' : AUTO_BUSY }
  }
  // Se mira con la reserva puesta: otra pestaña pudo responder mientras esta tenía el texto abierto.
  if (claimed[0]!.status === 'answered' && !allowAgain) {
    await release()
    return { ok: false, alreadyAnswered: true, error: 'Ya se respondió este comentario.' }
  }

  // Instagram y TikTok cuelgan toda respuesta del comentario principal; Facebook admite responder a una respuesta.
  const targetId = network === 'facebook' ? comment.external_comment_id : comment.parent_external_id ?? comment.external_comment_id

  let sent: SentReply
  try {
    sent = await send({
      network,
      accountExternalId: account.external_id,
      meta: account.meta,
      token,
      postId: comment.external_post_id,
      targetId,
      text,
      idempotencyKey: createHash('sha256').update(`${commentId}\n${text}`).digest('hex'),
    })
  } catch (err) {
    if (isAmbiguous(err)) return { ok: false, verify: true, error: VERIFY }
    await release()
    if (isMetaTokenError(err)) {
      // Con el token que falló: si la reconectaron mientras se enviaba, no se pausa.
      await service.from('social_accounts').update({ status: 'needs_reconnect' }).eq('id', account.id).eq('access_token_secret_id', secretId)
      return { ok: false, error: 'Meta rechazó el token. Reconecta la cuenta desde su marca.' }
    }
    if (isMetaRateLimit(err)) return { ok: false, retry: true, error: 'Meta pidió esperar por exceso de llamadas. Intenta en unos minutos.' }
    if (isMetaPermission(err)) return { ok: false, error: 'Meta no dio permiso para responder en esta cuenta. Reconéctala aceptando los permisos de comentarios.' }
    if (err instanceof ZernioError && err.status === 429) return { ok: false, retry: true, error: 'Zernio pidió esperar. Intenta en unos minutos.' }
    if (err instanceof ZernioError && (err.status === 403 || err.code === 'PLATFORM_LIMITATION')) return { ok: false, error: 'Zernio no permite responder en esta cuenta: requiere el add-on Inbox y TikTok for Business.' }
    const detail = err instanceof GraphError ? err.userMessage ?? err.message : err instanceof Error ? err.message : 'error desconocido'
    return { ok: false, error: `La red rechazó la respuesta: ${sanitize(detail, token)}` }
  }

  let saved = sent.externalId !== null
  if (sent.externalId !== null) {
    const { error } = await service.from('post_comments').upsert({
      social_account_id: comment.social_account_id,
      brand_id: comment.brand_id,
      external_comment_id: sent.externalId,
      external_post_id: comment.external_post_id,
      parent_external_id: targetId,
      author_name: account.display_name,
      text,
      commented_at: stamp,
      is_own: true,
      status: 'read',
      replied_at: stamp,
      replied_by: userId,
      auto_rule_id: auto?.ruleId ?? null,
      notified_at: stamp,
      synced_at: stamp,
    }, { onConflict: 'social_account_id,external_comment_id', ignoreDuplicates: true })
    if (error) saved = false
  }
  const { error: markError } = await service
    .from('post_comments')
    .update({ status: 'answered', replied_at: stamp, replied_by: userId, reply_claimed_at: null })
    .eq('id', commentId)
  return saved && !markError ? { ok: true } : { ok: true, warning: SAVED_LATER }
}
