import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { createServiceClient } from '@programador/db'
import { handleMcp } from './handler'

const url = process.env.API_URL!
const anonKey = process.env.ANON_KEY!
const serviceKey = process.env.SERVICE_ROLE_KEY!
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url ?? '')) {
  throw new Error(`La prueba del MCP solo corre contra Supabase local (API_URL=${url}).`)
}
const admin = createServiceClient(url, serviceKey)
const env = { siteUrl: 'http://localhost:3000', supabaseUrl: url, anonKey }

async function tokenFor(allowed: boolean): Promise<string> {
  const email = `mcp-${randomUUID()}@example.com`
  const password = 'test-password-123'
  if (allowed) {
    const { error } = await admin.from('allowed_emails').insert({ email })
    if (error) throw error
  }
  const { error: createErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (createErr) throw createErr
  const client = createClient(url, anonKey, { auth: { persistSession: false } })
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error || !data.session) throw error ?? new Error('sin sesión')
  return data.session.access_token
}

let nextId = 1
async function call(token: string | null, method: string, params: Record<string, unknown> = {}) {
  const res = await handleMcp(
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
  )
  return res
}

async function toolText(token: string, name: string, args: Record<string, unknown> = {}): Promise<string> {
  const res = await call(token, 'tools/call', { name, arguments: args })
  expect(res.status).toBe(200)
  const body = await res.json()
  return body.result.content[0].text as string
}

let member: string
let outsider: string
let brandId: string
const brandName = `MCP prueba ${randomUUID().slice(0, 8)}`

beforeAll(async () => {
  member = await tokenFor(true)
  outsider = await tokenFor(false)
  const { data, error } = await admin.from('brands').insert({ name: brandName }).select('id').single()
  if (error) throw error
  brandId = data.id
})

afterAll(async () => {
  if (brandId) await admin.from('brands').delete().eq('id', brandId)
})

describe('handleMcp', () => {
  it('sin token responde 401 con la URL de los metadatos', async () => {
    const res = await call(null, 'tools/list')
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toContain('resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/api/mcp"')
  })

  it('con token inválido responde 401', async () => {
    const res = await call('no-es-un-token', 'tools/list')
    expect(res.status).toBe(401)
  })

  it('initialize devuelve el servidor planner', async () => {
    const res = await call(member, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'prueba', version: '0' },
    })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.result.serverInfo.name).toBe('planner')
  })

  it('lista las tres herramientas de solo lectura', async () => {
    const res = await call(member, 'tools/list')
    const body = await res.json()
    const tools = body.result.tools as { name: string; annotations?: { readOnlyHint?: boolean } }[]
    expect(tools.map((t) => t.name).sort()).toEqual(['get_agenda', 'get_post', 'list_brands'])
    expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true)
  })

  it('list_brands muestra la marca a quien es del equipo', async () => {
    expect(await toolText(member, 'list_brands')).toContain(`${brandName} (id ${brandId}`)
  })

  it('list_brands no muestra nada a quien no es del equipo', async () => {
    expect(await toolText(outsider, 'list_brands')).not.toContain(brandName)
  })

  it('get_agenda de una marca sin publicaciones', async () => {
    expect(await toolText(member, 'get_agenda', { brand_id: brandId, from: '2030-01-01', days: 2 })).toBe(
      'No hay publicaciones con fecha en 2030-01-01 al 2030-01-02.',
    )
  })

  it('get_agenda con una marca que no existe', async () => {
    expect(await toolText(member, 'get_agenda', { brand_id: randomUUID() })).toBe('Marca no encontrada.')
  })

  it('get_post de un id que no existe', async () => {
    expect(await toolText(member, 'get_post', { post_id: randomUUID() })).toBe('La publicación no existe o no es visible para tu cuenta.')
  })
})
