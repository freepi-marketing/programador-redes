import 'server-only'
import { createGraphClient, INSTAGRAM_GRAPH_HOST } from '@programador/publishers'
import { serverEnv } from '@/lib/env'

export function instagramLoginEnabled(): boolean {
  const env = serverEnv()
  return Boolean(env.INSTAGRAM_APP_ID && env.INSTAGRAM_APP_SECRET)
}

export function instagramRedirectUri(): string {
  return `${serverEnv().SITE_URL}/api/oauth/instagram/callback`
}

export function instagramClient() {
  return createGraphClient({ version: serverEnv().META_GRAPH_VERSION, host: INSTAGRAM_GRAPH_HOST })
}
