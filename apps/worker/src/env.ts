import { z } from 'zod'

export const workerEnv = () =>
  z
    .object({
      SUPABASE_URL: z.string().url(),
      SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
      LOOP_INTERVAL_MS: z.coerce.number().int().positive().default(60_000),
    })
    .parse(process.env)
