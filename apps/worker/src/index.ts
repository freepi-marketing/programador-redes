import { createServiceClient } from '@programador/db'
import { workerEnv } from './env'
import { probePendingMedia } from './jobs/probe-media'
import { runForever } from './loop'

const env = workerEnv()
const db = createServiceClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
const controller = new AbortController()
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => controller.abort())

console.log(`worker iniciado (ciclo de ${env.LOOP_INTERVAL_MS} ms)`)
await runForever([{ name: 'probe-media', run: () => probePendingMedia(db) }], env.LOOP_INTERVAL_MS, controller.signal)
console.log('worker detenido')
