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

const createdUsers: string[] = []
const createdEmails: string[] = []

async function tokenFor(allowed: boolean): Promise<string> {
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
let emptyBrandId: string
let postId: string
const brandName = `MCP prueba ${randomUUID().slice(0, 8)}`

beforeAll(async () => {
  member = await tokenFor(true)
  outsider = await tokenFor(false)
  const { data, error } = await admin.from('brands').insert({ name: brandName }).select('id').single()
  if (error) throw error
  brandId = data.id
  const { data: empty, error: emptyErr } = await admin.from('brands').insert({ name: `${brandName} vacía` }).select('id').single()
  if (emptyErr) throw emptyErr
  emptyBrandId = empty.id

  // Una publicación publicada en Instagram con sus números (la marca usa la zona por defecto, America/Mexico_City).
  const { data: account, error: accErr } = await admin
    .from('social_accounts')
    .insert({ brand_id: brandId, network: 'instagram', external_id: randomUUID(), display_name: '@mcp_prueba' })
    .select('id')
    .single()
  if (accErr) throw accErr
  const { data: post, error: postErr } = await admin
    .from('posts')
    .insert({ brand_id: brandId, scheduled_at: '2030-01-01T18:00:00Z', base_caption: 'Prueba MCP' })
    .select('id')
    .single()
  if (postErr) throw postErr
  postId = post.id
  const { error: targetErr } = await admin.from('post_targets').insert({
    post_id: postId,
    brand_id: brandId,
    social_account_id: account.id,
    format: 'post',
    status: 'published',
    external_id: 'ext-1',
    permalink: 'https://www.instagram.com/p/ext-1/',
    published_at: '2030-01-01T18:00:05Z',
  } as never)
  if (targetErr) throw targetErr
  const { error: statsErr } = await admin.from('post_stats').insert({
    social_account_id: account.id,
    brand_id: brandId,
    external_post_id: 'ext-1',
    published_at: '2030-01-01T18:00:05Z',
    views: 1234,
  })
  if (statsErr) throw statsErr
})

afterAll(async () => {
  // Borrar la marca arrastra cuentas, publicaciones, destinos y números (on delete cascade).
  const brands = [brandId, emptyBrandId].filter(Boolean)
  if (brands.length) await admin.from('brands').delete().in('id', brands)
  for (const id of createdUsers) await admin.auth.admin.deleteUser(id)
  if (createdEmails.length) await admin.from('allowed_emails').delete().in('email', createdEmails)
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
    expect(await toolText(member, 'get_agenda', { brand_id: emptyBrandId, from: '2030-01-01', days: 2 })).toBe(
      'No hay publicaciones con fecha en 2030-01-01 al 2030-01-02.',
    )
  })

  it('get_agenda muestra la publicación con hora local y estado por red', async () => {
    const text = await toolText(member, 'get_agenda', { brand_id: brandId, from: '2030-01-01' })
    expect(text).toContain('12:00 · ')
    expect(text).toContain('Prueba MCP')
    expect(text).toContain('instagram: Publicada')
    expect(text).toContain(`id ${postId}`)
  })

  it('get_agenda rechaza una fecha que no existe', async () => {
    const res = await call(member, 'tools/call', { name: 'get_agenda', arguments: { brand_id: brandId, from: '2030-02-31' } })
    const body = await res.json()
    expect(JSON.stringify(body)).toContain('Fecha inválida, usa YYYY-MM-DD.')
  })

  it('get_post muestra los números de la publicación', async () => {
    const text = await toolText(member, 'get_post', { post_id: postId })
    expect(text).toContain('Prueba MCP')
    expect(text).toContain('vistas 1,234')
  })

  it('get_post no muestra la publicación a quien no es del equipo', async () => {
    expect(await toolText(outsider, 'get_post', { post_id: postId })).toBe('La publicación no existe o no es visible para tu cuenta.')
  })

  it('get_agenda con una marca que no existe', async () => {
    expect(await toolText(member, 'get_agenda', { brand_id: randomUUID() })).toBe('Marca no encontrada.')
  })

  it('get_post de un id que no existe', async () => {
    expect(await toolText(member, 'get_post', { post_id: randomUUID() })).toBe('La publicación no existe o no es visible para tu cuenta.')
  })
})
