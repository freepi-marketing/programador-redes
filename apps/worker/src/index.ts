import { createServiceClient } from '@programador/db'
import { createFacebookPublisher, createGraphClient, createInstagramPublisher } from '@programador/publishers'
import { createStorage } from '@programador/storage'
import { workerEnv } from './env'
import { abortAbandonedUploads, purgeExpiredOauthSessions } from './jobs/housekeeping'
import { probePendingMedia } from './jobs/probe-media'
import { every, runForever } from './loop'
import { publishDueTargets } from './publish/job'
import { createLoader } from './publish/load'
import { createStore } from './publish/store'

const env = workerEnv()
const db = createServiceClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
const storage = createStorage({
  accountId: env.R2_ACCOUNT_ID,
  accessKeyId: env.R2_ACCESS_KEY_ID,
  secretAccessKey: env.R2_SECRET_ACCESS_KEY,
  bucket: env.R2_BUCKET,
})
const graph = createGraphClient({ version: env.META_GRAPH_VERSION, appSecret: env.META_APP_SECRET })
const publishers = { instagram: createInstagramPublisher(graph), facebook: createFacebookPublisher(graph) }
const publishDeps = { db, load: createLoader(db, storage), publishers, store: createStore(db) }
const controller = new AbortController()
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => controller.abort())

console.log(`worker iniciado (ciclo de ${env.LOOP_INTERVAL_MS} ms)`)
await runForever(
  [
    { name: 'probe-media', run: () => probePendingMedia({ db, storage }) },
    { name: 'publish', run: () => publishDueTargets(publishDeps, 4, controller.signal) },
    { name: 'purge-oauth-sessions', run: every(60 * 60_000, () => purgeExpiredOauthSessions(db)) },
    { name: 'abort-abandoned-uploads', run: every(60 * 60_000, () => abortAbandonedUploads(db, storage)) },
  ],
  env.LOOP_INTERVAL_MS,
  controller.signal,
)
console.log('worker detenido')
