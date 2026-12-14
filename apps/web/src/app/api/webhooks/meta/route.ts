import { createServiceClient, readSecret } from '@programador/db'
import { fetchMetaParticipantName } from '@programador/publishers'
import { serverEnv } from '@/lib/env'
import { instagramClient } from '@/lib/instagram'
import { metaClient } from '@/lib/meta'
import { handleMetaWebhookPost, handleMetaWebhookVerify } from '@/lib/webhooks/meta'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const env = serverEnv()
  return handleMetaWebhookVerify(new URL(request.url), env.META_WEBHOOK_VERIFY_TOKEN)
}

export async function POST(request: Request) {
  const env = serverEnv()
  const rawBody = await request.text()
  const db = createServiceClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
  return handleMetaWebhookPost({
    rawBody,
    signature: request.headers.get('x-hub-signature-256'),
    appSecret: env.META_APP_SECRET,
    db,
    resolveParticipant: async ({ network, accountId, participantId }) => {
      const { data: acc } = await db
        .from('social_accounts')
        .select('access_token_secret_id, meta')
        .eq('id', accountId)
        .maybeSingle()
      if (!acc?.access_token_secret_id) return null
      const token = await readSecret(db, acc.access_token_secret_id)
      if (!token) return null
      const viaInstagram = network === 'instagram' && (acc.meta as { login?: unknown } | null)?.login === 'instagram'
      return fetchMetaParticipantName(viaInstagram ? instagramClient() : metaClient(), { network, participantId, token })
    },
  })
}
