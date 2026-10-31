import 'server-only'
import { createZernioClient, sendGraphReply, sendTikTokReply } from '@programador/publishers'
import { instagramClient } from '@/lib/instagram'
import { metaClient } from '@/lib/meta'
import type { ReplySender } from './reply'

/** En TikTok el token guardado es la llave de Zernio y external_id es la cuenta en Zernio. */
export const sendReply: ReplySender = async ({ network, accountExternalId, meta, token, postId, targetId, text, idempotencyKey }) => {
  if (network === 'tiktok') return sendTikTokReply(createZernioClient(token), { accountId: accountExternalId, postId, commentId: targetId, text, idempotencyKey })
  const viaInstagram = network === 'instagram' && (meta as { login?: unknown } | null)?.login === 'instagram'
  return sendGraphReply(viaInstagram ? instagramClient() : metaClient(), network, targetId, text, token)
}
