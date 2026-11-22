import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { Db } from '../src/client'
import { admin, signedInClient } from './helpers'

let member: Db
let outsider: Db
let brandId: string
let accountId: string

beforeAll(async () => {
  member = await signedInClient({ allowed: true })
  outsider = await signedInClient({ allowed: false })
  const { data: brand, error } = await admin.from('brands').insert({ name: `Prueba claude ${randomUUID().slice(0, 6)}` }).select('id').single()
  if (error) throw error
  brandId = brand.id
  const { data: account, error: accErr } = await admin
    .from('social_accounts')
    .insert({ brand_id: brandId, network: 'instagram', external_id: randomUUID(), display_name: '@prueba' })
    .select('id')
    .single()
  if (accErr) throw accErr
  accountId = account.id
})

const targets = () => [{ social_account_id: accountId, format: 'post', caption_override: '', options: {}, media_ids: [] }]

describe('save_claude_draft', () => {
  it('crea un borrador marcado como de Claude, con título', async () => {
    const { data: postId, error } = await member.rpc('save_claude_draft', { p_brand_id: brandId, p_base_caption: 'Hola', p_targets: targets(), p_title: 'Idea' })
    expect(error).toBeNull()
    const { data: post } = await admin.from('posts').select('source, title, base_caption').eq('id', postId!).single()
    expect(post).toEqual({ source: 'claude', title: 'Idea', base_caption: 'Hola' })
  })

  it('edita un borrador del panel y lo marca como de Claude', async () => {
    const { data: postId } = await member.rpc('save_post_draft', { p_brand_id: brandId, p_base_caption: 'Del panel', p_targets: targets() })
    const { error } = await member.rpc('save_claude_draft', { p_brand_id: brandId, p_base_caption: 'Editado', p_targets: targets(), p_post_id: postId! })
    expect(error).toBeNull()
    const { data: post } = await admin.from('posts').select('source, base_caption').eq('id', postId!).single()
    expect(post).toEqual({ source: 'claude', base_caption: 'Editado' })
  })

  it('no edita algo que ya no es borrador', async () => {
    const { data: postId } = await member.rpc('save_post_draft', { p_brand_id: brandId, p_base_caption: 'x', p_targets: targets() })
    await admin.from('post_targets').update({ status: 'scheduled' } as never).eq('post_id', postId!)
    const { error } = await member.rpc('save_claude_draft', { p_brand_id: brandId, p_base_caption: 'y', p_targets: targets(), p_post_id: postId! })
    expect(error?.message).toContain('not_a_draft')
  })

  it('alguien fuera del equipo no puede', async () => {
    const { error } = await outsider.rpc('save_claude_draft', { p_brand_id: brandId, p_base_caption: 'x', p_targets: targets() })
    expect(error).not.toBeNull()
  })
})

describe('move_draft', () => {
  it('cambia la fecha de un borrador', async () => {
    const { data: postId } = await member.rpc('save_post_draft', { p_brand_id: brandId, p_base_caption: 'x', p_targets: targets() })
    const { error } = await member.rpc('move_draft', { p_post_id: postId!, p_scheduled_at: '2030-05-01T16:00:00Z' })
    expect(error).toBeNull()
    const { data: post } = await admin.from('posts').select('scheduled_at').eq('id', postId!).single()
    expect(new Date(post!.scheduled_at!).toISOString()).toBe('2030-05-01T16:00:00.000Z')
  })

  it('no mueve algo programado', async () => {
    const { data: postId } = await member.rpc('save_post_draft', { p_brand_id: brandId, p_base_caption: 'x', p_targets: targets() })
    await admin.from('post_targets').update({ status: 'scheduled' } as never).eq('post_id', postId!)
    const { error } = await member.rpc('move_draft', { p_post_id: postId!, p_scheduled_at: '2030-05-01T16:00:00Z' })
    expect(error?.message).toContain('not_a_draft')
  })
})

describe('claude_actions', () => {
  // Las inserciones con token de cliente OAuth (el MCP) se prueban en apps/web (pnpm test:web-int).
  it('el equipo lee el registro', async () => {
    const { error } = await admin.from('claude_actions').insert({ tool: 'create_draft', brand_id: brandId, result: 'ok', args: { a: 1 }, user_email: 'x@example.com' })
    expect(error).toBeNull()
    const { data } = await member.from('claude_actions').select('tool, user_email, result').eq('brand_id', brandId)
    expect(data?.[0]).toMatchObject({ tool: 'create_draft', result: 'ok', user_email: 'x@example.com' })
  })

  it('una sesión normal (sin client_id en el token) no puede registrar', async () => {
    const { error } = await member.from('claude_actions').insert({ tool: 'create_draft', brand_id: brandId, result: 'ok', args: {} })
    expect(error).not.toBeNull()
  })

  it('no se puede fijar client_id ni registrar a nombre de otra persona, y alguien fuera del equipo no lo lee', async () => {
    expect((await member.from('claude_actions').insert({ tool: 'x', result: 'ok', client_id: 'falso' } as never)).error).not.toBeNull()
    expect((await member.from('claude_actions').insert({ tool: 'x', result: 'ok', user_id: randomUUID() } as never)).error).not.toBeNull()
    const { data } = await outsider.from('claude_actions').select('id')
    expect(data ?? []).toEqual([])
  })

  it('borrar a la persona deja el registro sin user_id', async () => {
    const { data: created, error: userErr } = await admin.auth.admin.createUser({ email: `baja-${randomUUID().slice(0, 8)}@example.com`, email_confirm: true })
    if (userErr) throw userErr
    const { data: row, error } = await admin.from('claude_actions')
      .insert({ tool: 'create_draft', brand_id: brandId, result: 'ok', user_id: created.user.id, user_email: created.user.email! }).select('id').single()
    expect(error).toBeNull()
    await admin.auth.admin.deleteUser(created.user.id)
    const { data } = await admin.from('claude_actions').select('user_id, user_email').eq('id', row!.id).single()
    expect(data).toEqual({ user_id: null, user_email: created.user.email })
  })
})
