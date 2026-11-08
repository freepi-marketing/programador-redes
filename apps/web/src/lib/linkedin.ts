import 'server-only'
import { serverEnv } from '@/lib/env'

export function linkedInEnabled(): boolean {
  const env = serverEnv()
  return Boolean(env.LINKEDIN_CLIENT_ID && env.LINKEDIN_CLIENT_SECRET)
}

export function linkedInRedirectUri(): string {
  return `${serverEnv().SITE_URL.replace(/\/$/, '')}/api/oauth/linkedin/callback`
}
