import 'server-only'
import { createGraphClient } from '@programador/publishers'
import { serverEnv } from '@/lib/env'

export function metaClient() {
  return createGraphClient({ version: serverEnv().META_GRAPH_VERSION })
}

export function metaRedirectUri() {
  return `${serverEnv().SITE_URL}/api/oauth/meta/callback`
}
