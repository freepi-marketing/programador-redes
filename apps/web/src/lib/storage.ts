import 'server-only'
import { createStorage, type Storage } from '@programador/storage'
import { serverEnv } from '@/lib/env'

let cached: Storage | undefined

export function mediaStorage(): Storage {
  const env = serverEnv()
  cached ??= createStorage({
    accountId: env.R2_ACCOUNT_ID,
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    bucket: env.R2_BUCKET,
  })
  return cached
}
