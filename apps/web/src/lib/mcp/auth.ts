import { createClient } from '@supabase/supabase-js'
import type { Database, Db } from '@programador/db'
import { bearerToken, type McpEnv } from './http'

export interface McpAuth {
  db: Db
  userId: string
  clientId: string
}

/**
 * client_id del JWT. Supabase lo pone en los tokens que emite a clientes OAuth (Claude);
 * los de la sesión del navegador no lo traen. La firma ya la validó getUser: aquí solo se lee.
 */
export function tokenClientId(token: string): string | null {
  const payload = token.split('.')[1]
  if (!payload) return null
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { client_id?: unknown }
    return typeof claims.client_id === 'string' && claims.client_id ? claims.client_id : null
  } catch {
    return null
  }
}

/** Cliente de Supabase con el token de la persona: RLS aplica igual que en el panel. Null si el token no sirve aquí. */
export async function authenticate(req: Request, env: McpEnv): Promise<McpAuth | null> {
  const token = bearerToken(req.headers.get('authorization'))
  if (!token) return null
  const clientId = tokenClientId(token)
  if (!clientId) return null
  const db = createClient<Database>(env.supabaseUrl, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { data, error } = await db.auth.getUser(token)
  if (error || !data.user) return null
  return { db, userId: data.user.id, clientId }
}
