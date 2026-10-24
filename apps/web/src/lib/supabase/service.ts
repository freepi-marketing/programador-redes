import 'server-only'
import { createServiceClient } from '@programador/db'
import { serverEnv } from '@/lib/env'

export function createService() {
  const env = serverEnv()
  return createServiceClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
}
