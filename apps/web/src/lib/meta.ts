import 'server-only'
import { createGraphClient } from '@programador/publishers'
import { serverEnv } from '@/lib/env'

export function metaClient() {
  const env = serverEnv()
  return createGraphClient({ version: env.META_GRAPH_VERSION, appSecret: env.META_APP_SECRET })
}

export function metaRedirectUri() {
  return `${serverEnv().SITE_URL}/api/oauth/meta/callback`
}
