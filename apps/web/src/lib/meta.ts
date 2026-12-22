import 'server-only'
import { createGraphClient, createMetaQuotaRecorder } from '@programador/publishers'
import { serverEnv } from '@/lib/env'
import { createService } from '@/lib/supabase/service'

const recordMetaQuota = createMetaQuotaRecorder(async (usage) => {
  const service = createService()
  await service.from('meta_app_quota').upsert({
    id: 1,
    call_count: usage.callCount,
    total_cputime: usage.totalCpuTime,
    total_time: usage.totalTime,
    peak_pct: usage.peakPct,
    updated_at: new Date().toISOString(),
  })
})

export function metaClient() {
  const env = serverEnv()
  return createGraphClient({ version: env.META_GRAPH_VERSION, appSecret: env.META_APP_SECRET, onResponse: recordMetaQuota })
}

export function metaRedirectUri() {
  return `${serverEnv().SITE_URL}/api/oauth/meta/callback`
}
