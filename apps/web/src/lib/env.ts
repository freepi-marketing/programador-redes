import 'server-only'
import { z } from 'zod'

const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  SITE_URL: z.string().url(),
  META_APP_ID: z.string().min(1),
  META_APP_SECRET: z.string().min(1),
  META_GRAPH_VERSION: z.string().default('v26.0'),
  META_LOGIN_CONFIG_ID: z.string().optional(),
  /** Token secreto para la verificación GET del webhook de Meta (Instagram Historias). */
  META_WEBHOOK_VERIFY_TOKEN: z.string().min(1).optional(),
  INSTAGRAM_APP_ID: z.string().min(1).optional(),
  INSTAGRAM_APP_SECRET: z.string().min(1).optional(),
  /** Dirección https (por ejemplo un túnel) por la que regresa Instagram cuando el panel corre en http://localhost. */
  INSTAGRAM_REDIRECT_BASE: z.string().url().optional(),
  /** Llave de API de Zernio para TikTok; sin ella no aparece "Conectar TikTok". */
  ZERNIO_API_KEY: z.string().min(1).optional(),
  /** Token de lectura de la integración de Notion; sin él no aparece "Traer de Notion". */
  NOTION_TOKEN: z.string().min(1).optional(),
  /** App de LinkedIn (Sign In with LinkedIn + Share on LinkedIn); sin ellas no aparece "Conectar LinkedIn". */
  LINKEDIN_CLIENT_ID: z.string().min(1).optional(),
  LINKEDIN_CLIENT_SECRET: z.string().min(1).optional(),
  OAUTH_STATE_SECRET: z.string().min(32),
  R2_ACCOUNT_ID: z.string().min(1),
  R2_ACCESS_KEY_ID: z.string().min(1),
  R2_SECRET_ACCESS_KEY: z.string().min(1),
  R2_BUCKET: z.string().min(1),
})

let cached: z.infer<typeof schema> | undefined

export function serverEnv() {
  cached ??= schema.parse(process.env)
  return cached
}
