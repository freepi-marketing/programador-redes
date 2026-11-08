import { z } from 'zod'

// En un archivo de variables, una línea vacía es no tenerla.
const optional = z.preprocess((v) => (v === '' ? undefined : v), z.string().optional())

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
      TELEGRAM_BOT_TOKEN: optional,
      TELEGRAM_CHAT_ID: optional,
      /** Versión de la API de LinkedIn (AAAAMM); LinkedIn retira las de más de un año. */
      LINKEDIN_API_VERSION: optional,
      /** Llave de Claude para variar el mensaje al equipo; sin ella se usan textos fijos. */
      ANTHROPIC_API_KEY: optional,
      // Solo arma enlaces en los avisos: si está mal, salen sin enlace.
      SITE_URL: z.string().url().optional().catch(undefined),
      LOOP_INTERVAL_MS: z.coerce.number().int().positive().default(60_000),
    })
    .parse(process.env)
