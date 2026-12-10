import { createZernioClient, deleteGraphComment, hideGraphComment, sendGraphReply, sendTikTokReply, type GraphClient } from '@programador/publishers'
import type { CommentModerator } from './moderate'
import type { ReplySender } from './reply'

/**
 * Arma el enviador con los clientes de Graph de quien llama (la web y el worker leen sus propias variables).
 * En TikTok el token guardado es la llave de Zernio y external_id es la cuenta en Zernio.
 */
export function createReplySender({ graph, instagramGraph }: { graph: GraphClient; instagramGraph: GraphClient }): ReplySender {
  return async ({ network, accountExternalId, meta, token, postId, targetId, text, idempotencyKey }) => {
    if (network === 'tiktok') return sendTikTokReply(createZernioClient(token), { accountId: accountExternalId, postId, commentId: targetId, text, idempotencyKey })
    const viaInstagram = network === 'instagram' && (meta as { login?: unknown } | null)?.login === 'instagram'
    return sendGraphReply(viaInstagram ? instagramGraph : graph, network, targetId, text, token)
  }
}

export function createCommentModerator({ graph, instagramGraph }: { graph: GraphClient; instagramGraph: GraphClient }): CommentModerator {
  return async ({ action, network, meta, token, commentExternalId }) => {
    const viaInstagram = network === 'instagram' && (meta as { login?: unknown } | null)?.login === 'instagram'
    const client = viaInstagram ? instagramGraph : graph
    if (action === 'delete') return deleteGraphComment(client, commentExternalId, token)
    return hideGraphComment(client, network, commentExternalId, true, token)
  }
}
