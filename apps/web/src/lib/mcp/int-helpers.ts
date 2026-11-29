import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { createServiceClient } from '@programador/db'
import { handleMcp, type McpDeps } from './handler'

export const url = process.env.API_URL!
export const anonKey = process.env.ANON_KEY!
const serviceKey = process.env.SERVICE_ROLE_KEY!
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url ?? '')) {
  throw new Error(`Las pruebas del MCP solo corren contra Supabase local (API_URL=${url}).`)
}
export const admin = createServiceClient(url, serviceKey)
export const env = { siteUrl: 'http://localhost:3000', supabaseUrl: url, anonKey }

/** Cliente de Supabase que llama con el token OAuth de Claude (como lo hace /api/mcp). */
export function tokenClient(token: string) {
  return createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export function tokenUserId(token: string): string {
  return (JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as { sub: string }).sub
}

const createdUsers: string[] = []
const createdEmails: string[] = []
const REDIRECT = 'http://localhost:3000/oauth-test-callback'

export interface TestUser { email: string; password: string; sessionToken: string }

export async function createTestUser(allowed: boolean): Promise<TestUser> {
  const email = `mcp-${randomUUID()}@example.com`
  const password = 'test-password-123'
  if (allowed) {
    const { error } = await admin.from('allowed_emails').insert({ email })
    if (error) throw error
    createdEmails.push(email)
  }
  const { data: created, error: createErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (createErr) throw createErr
  createdUsers.push(created.user.id)
  const client = createClient(url, anonKey, { auth: { persistSession: false } })
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error || !data.session) throw error ?? new Error('sin sesión')
  return { email, password, sessionToken: data.session.access_token }
}

/** Token como el que recibe Claude: registro dinámico, autorización con PKCE, aprobación y canje del código. */
export async function oauthToken(user: TestUser): Promise<string> {
  const reg = await fetch(`${url}/auth/v1/oauth/clients/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Prueba MCP',
      redirect_uris: [REDIRECT],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }),
  })
  if (!reg.ok) throw new Error(`registro OAuth ${reg.status}: ${await reg.text()}`)
  const { client_id: clientId } = (await reg.json()) as { client_id: string }

  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const authorize = new URL(`${url}/auth/v1/oauth/authorize`)
  for (const [k, v] of Object.entries({
    response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, code_challenge: challenge,
    code_challenge_method: 'S256', state: 'prueba', scope: 'openid email',
  })) authorize.searchParams.set(k, v)
  const step = await fetch(authorize, { redirect: 'manual' })
  const location = step.headers.get('location')
  const authorizationId = location ? new URL(location, 'http://x').searchParams.get('authorization_id') : null
  if (!authorizationId) throw new Error(`authorize no devolvió authorization_id (status ${step.status}, location ${location})`)

  const client = createClient(url, anonKey, { auth: { persistSession: false } })
  const { error: signErr } = await client.auth.signInWithPassword({ email: user.email, password: user.password })
  if (signErr) throw signErr
  // Leer los detalles liga la solicitud a la persona antes de aprobar (lo mismo que hace /oauth/consent).
  const { error: detailsErr } = await client.auth.oauth.getAuthorizationDetails(authorizationId)
  if (detailsErr) throw detailsErr
  const { data: approved, error: approveErr } = await client.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
  if (approveErr || !approved?.redirect_url) throw approveErr ?? new Error('sin redirect_url')
  const code = new URL(approved.redirect_url).searchParams.get('code')
  if (!code) throw new Error('sin código')

  const tok = await fetch(`${url}/auth/v1/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier }),
  })
  if (!tok.ok) throw new Error(`token OAuth ${tok.status}: ${await tok.text()}`)
  return ((await tok.json()) as { access_token: string }).access_token
}

export async function cleanupUsers() {
  for (const id of createdUsers.splice(0)) await admin.auth.admin.deleteUser(id)
  const emails = createdEmails.splice(0)
  if (emails.length) await admin.from('allowed_emails').delete().in('email', emails)
}

let nextId = 1
export function call(token: string | null, method: string, params: Record<string, unknown> = {}, deps: McpDeps = {}) {
  return handleMcp(
    new Request('http://localhost:3000/api/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2025-06-18',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
    }),
    env,
    deps,
  )
}

export async function toolText(token: string, name: string, args: Record<string, unknown> = {}, deps: McpDeps = {}): Promise<string> {
  const res = await call(token, 'tools/call', { name, arguments: args }, deps)
  if (res.status !== 200) throw new Error(`tools/call ${name} → ${res.status}`)
  const body = (await res.json()) as { result: { content: { text: string }[] } }
  return body.result.content[0].text
}
