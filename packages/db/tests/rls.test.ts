import { beforeAll, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../src/types'
import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { admin, anonKey, signedInClient, url } from './helpers'

let member: SupabaseClient<Database>
let outsider: SupabaseClient<Database>

beforeAll(async () => {
  member = await signedInClient({ allowed: true })
  outsider = await signedInClient({ allowed: false })
})

describe('RLS por equipo', () => {
  it('un miembro del equipo ve las marcas', async () => {
    const { data, error } = await member.from('brands').select('id')
    expect(error).toBeNull()
    expect(data!.length).toBeGreaterThan(0)
  })

  it('alguien fuera de la lista no ve marcas', async () => {
    const { data, error } = await outsider.from('brands').select('id')
    expect(error).toBeNull()
    expect(data).toEqual([])
  })

  it('alguien fuera de la lista no puede crear marcas', async () => {
    const { error } = await outsider.from('brands').insert({ name: 'Intrusa' })
    expect(error?.code).toBe('42501')
  })

  it('is_team_member responde según la lista', async () => {
    expect((await member.rpc('is_team_member')).data).toBe(true)
    expect((await outsider.rpc('is_team_member')).data).toBe(false)
  })

  it('un miembro no puede escribir cuentas sociales directo', async () => {
    const { data: brand } = await member.from('brands').select('id').limit(1).single()
    const { error } = await member.from('social_accounts').insert({
      brand_id: brand!.id, network: 'facebook', external_id: 'x', display_name: 'x',
    })
    expect(error?.code).toBe('42501')
  })

  it('un miembro no puede leer oauth_sessions ni llamar a Vault', async () => {
    const sessions = await member.from('oauth_sessions').select('id')
    expect(sessions.error).not.toBeNull()
    const vault = await member.rpc('vault_store_secret', { p_secret: 'x' })
    expect(vault.error).not.toBeNull()
  })

  it('registrarse directo con un correo permitido no da acceso', async () => {
    const email = `test-${randomUUID()}@example.com`
    const { error: allowErr } = await admin.from('allowed_emails').insert({ email })
    expect(allowErr).toBeNull()
    const anon = createClient<Database>(url, anonKey, { auth: { persistSession: false } })
    const { data, error } = await anon.auth.signUp({ email, password: 'test-password-123' })
    expect(error).toBeNull()
    expect(data.session).toBeNull()
  })
})
