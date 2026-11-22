import { createClient } from '@supabase/supabase-js'
import type { Database, Db } from '@programador/db'
import { bearerToken, type McpEnv } from './http'

/** Cliente de Supabase con el token de la persona: RLS aplica igual que en el panel. Null si el token no sirve. */
export async function authenticate(req: Request, env: McpEnv): Promise<{ db: Db; userId: string } | null> {
  const token = bearerToken(req.headers.get('authorization'))
  if (!token) return null
  const db = createClient<Database>(env.supabaseUrl, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { data, error } = await db.auth.getUser(token)
  if (error || !data.user) return null
  return { db, userId: data.user.id }
}
