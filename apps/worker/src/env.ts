import { z } from 'zod'

export const workerEnv = () =>
  z
    .object({
      SUPABASE_URL: z.string().url(),
      SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
      R2_ACCOUNT_ID: z.string().min(1),
      R2_ACCESS_KEY_ID: z.string().min(1),
      R2_SECRET_ACCESS_KEY: z.string().min(1),
      R2_BUCKET: z.string().min(1),
      META_APP_SECRET: z.string().min(1),
      META_GRAPH_VERSION: z.string().default('v26.0'),
      LOOP_INTERVAL_MS: z.coerce.number().int().positive().default(60_000),
    })
    .parse(process.env)
