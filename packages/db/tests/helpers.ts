import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import type { Database } from '../src/types'
import { createServiceClient } from '../src/client'

export const url = process.env.API_URL!
export const anonKey = process.env.ANON_KEY!
export const serviceKey = process.env.SERVICE_ROLE_KEY!
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) {
  throw new Error(`Las pruebas de base de datos solo corren contra Supabase local (API_URL=${url}).`)
}
export const admin = createServiceClient(url, serviceKey)

export async function signedInClient(opts: { allowed: boolean }) {
  const email = `test-${randomUUID()}@example.com`
  const password = 'test-password-123'
  if (opts.allowed) {
    const { error } = await admin.from('allowed_emails').insert({ email })
    if (error) throw error
  }
  const { error: createErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (createErr) throw createErr
  const client = createClient<Database>(url, anonKey, { auth: { persistSession: false } })
  const { error } = await client.auth.signInWithPassword({ email, password })
  if (error) throw error
  return client
}
