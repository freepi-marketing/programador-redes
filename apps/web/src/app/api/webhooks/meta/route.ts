import { createServiceClient } from '@programador/db'
import { serverEnv } from '@/lib/env'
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
  })
}
