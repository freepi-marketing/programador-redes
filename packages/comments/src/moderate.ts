import { readSecret, type Db, type Json } from '@programador/db'
import { GraphError, isMetaPermission, isMetaRateLimit, isMetaTokenError, sanitize } from '@programador/publishers'

export type ModerateAction = 'delete' | 'hide'

export interface ModerateSendInput {
  action: ModerateAction
  network: 'instagram' | 'facebook'
  meta: Json
  token: string
  commentExternalId: string
}

export type CommentModerator = (input: ModerateSendInput) => Promise<void>

export type ModerateResult = { ok: true } | { ok: false; error: string }

/**
 * Elimina u oculta un comentario en Instagram o Facebook y refleja el cambio en la bandeja.
 * Quien llama ya comprobó que es del equipo.
 */
export async function moderateComment(
  { service, run, now = new Date() }: { service: Db; run: CommentModerator; now?: Date },
  { commentId, action }: { commentId: string; action: ModerateAction },
): Promise<ModerateResult> {
  const { data: comment } = await service
    .from('post_comments')
    .select('id, social_account_id, external_comment_id, is_own, auto_state, dm_state')
    .eq('id', commentId)
    .maybeSingle()
  if (!comment) return { ok: false, error: 'Comentario no encontrado.' }
  if (action === 'hide' && comment.is_own) return { ok: false, error: 'Los comentarios de la marca solo se pueden eliminar.' }

  const { data: account } = await service
    .from('social_accounts')
    .select('id, network, status, access_token_secret_id, meta')
    .eq('id', comment.social_account_id)
    .maybeSingle()
  if (!account) return { ok: false, error: 'Cuenta no encontrada.' }
  if (account.network !== 'instagram' && account.network !== 'facebook') {
    return { ok: false, error: 'En esta red los comentarios se moderan directo desde la app.' }
  }
  if (account.status !== 'active' || !account.access_token_secret_id) {
    return { ok: false, error: 'Reconecta la cuenta desde su marca para moderar comentarios.' }
  }
  const secretId = account.access_token_secret_id
  const token = await readSecret(service, secretId)
  if (!token) return { ok: false, error: 'Reconecta la cuenta desde su marca para moderar comentarios.' }

  try {
    await run({
      action,
      network: account.network,
      meta: account.meta,
      token,
      commentExternalId: comment.external_comment_id,
    })
  } catch (err) {
    if (isMetaTokenError(err)) {
      await service.from('social_accounts').update({ status: 'needs_reconnect' }).eq('id', account.id).eq('access_token_secret_id', secretId)
      return { ok: false, error: 'Meta rechazó el token. Reconecta la cuenta desde su marca.' }
    }
    if (isMetaRateLimit(err)) return { ok: false, error: 'Meta pidió esperar por exceso de llamadas. Intenta en unos minutos.' }
    if (isMetaPermission(err)) {
      return { ok: false, error: 'Meta no dio permiso para moderar comentarios en esta cuenta. Reconéctala aceptando los permisos de comentarios.' }
    }
    const detail = err instanceof GraphError ? err.userMessage ?? err.message : err instanceof Error ? err.message : 'error desconocido'
    return { ok: false, error: `La red rechazó la acción: ${sanitize(detail, token)}` }
  }

  if (action === 'delete') {
    // Al borrar un comentario en Meta también se borran sus respuestas en la red.
    await service
      .from('post_comments')
      .delete()
      .eq('social_account_id', comment.social_account_id)
      .eq('parent_external_id', comment.external_comment_id)
    await service.from('post_comments').delete().eq('id', commentId)
    return { ok: true }
  }

  const stamp = now.toISOString()
  await service
    .from('post_comments')
    .update({
      status: 'read',
      notified_at: stamp,
      ...(comment.auto_state === 'queued' ? { auto_state: 'cancelled' } : {}),
      ...(comment.dm_state === 'queued' ? { dm_state: 'cancelled' } : {}),
    })
    .eq('id', commentId)
  return { ok: true }
}
