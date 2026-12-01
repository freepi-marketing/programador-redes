import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { Db } from '../src/client'
import { admin, signedInClient } from './helpers'

// La sesión con contraseña no trae client_id: es el panel, no Claude. El flujo con token OAuth
// se prueba en apps/web/src/lib/mcp/confirm.int.test.ts.
let member: Db
let outsider: Db
let postId: string

beforeAll(async () => {
  member = await signedInClient({ allowed: true })
  outsider = await signedInClient({ allowed: false })
  const { data: brand, error } = await admin.from('brands').insert({ name: `Prueba confirmar ${randomUUID().slice(0, 6)}` }).select('id').single()
  if (error) throw error
  const { data: post, error: postErr } = await admin.from('posts').insert({ brand_id: brand.id, base_caption: 'x' }).select('id').single()
  if (postErr) throw postErr
  postId = post.id
})

describe('read_post_fingerprint', () => {
  it('da la huella a quien es del equipo y cambia si cambia la publicación', async () => {
    const { data: before, error } = await member.rpc('read_post_fingerprint', { p_post_id: postId })
    expect(error).toBeNull()
    expect(before).toMatch(/^[0-9a-f]{32}$/)
    await admin.from('posts').update({ base_caption: 'otro texto' }).eq('id', postId)
    const { data: after } = await member.rpc('read_post_fingerprint', { p_post_id: postId })
    expect(after).not.toBe(before)
  })

  it('una publicación que no existe', async () => {
    const { error } = await member.rpc('read_post_fingerprint', { p_post_id: randomUUID() })
    expect(error?.message).toContain('post_not_found')
  })

  it('rechaza a alguien fuera del equipo', async () => {
    const { error } = await outsider.rpc('read_post_fingerprint', { p_post_id: postId })
    expect(error?.message).toContain('not_team_member')
  })
})

describe('prepare_confirmation', () => {
  it('rechaza una sesión que no viene de un cliente OAuth', async () => {
    const { error } = await member.rpc('prepare_confirmation', { p_action: 'unschedule', p_post_id: postId, p_expected_fingerprint: 'x' })
    expect(error?.message).toContain('oauth_client_required')
  })

  it('rechaza a alguien fuera del equipo', async () => {
    const { error } = await outsider.rpc('prepare_confirmation', { p_action: 'unschedule', p_post_id: postId, p_expected_fingerprint: 'x' })
    expect(error?.message).toContain('not_team_member')
  })
})

describe('confirm_action', () => {
  it('no encuentra una confirmación que no existe', async () => {
    const { error } = await member.rpc('confirm_action', { p_confirmation_id: randomUUID() })
    expect(error?.message).toContain('confirmation_not_found')
  })

  it('la tabla no se puede escribir directo', async () => {
    const { error } = await member.from('claude_confirmations').insert({
      user_id: randomUUID(), client_id: 'x', action: 'approve', post_id: postId, fingerprint: 'x',
    } as never)
    expect(error).not.toBeNull()
  })
})

describe('prepare_reply_confirmation', () => {
  it('rechaza una sesión que no viene de un cliente OAuth', async () => {
    const { error } = await member.rpc('prepare_reply_confirmation', { p_comment_id: randomUUID(), p_text: 'Hola' })
    expect(error?.message).toContain('oauth_client_required')
  })

  it('rechaza a alguien fuera del equipo', async () => {
    const { error } = await outsider.rpc('prepare_reply_confirmation', { p_comment_id: randomUUID(), p_text: 'Hola' })
    expect(error?.message).toContain('not_team_member')
  })
})

describe('confirmaciones de papelera y eliminación', () => {
  it('rechazan una sesión que no viene de un cliente OAuth', async () => {
    const trash = await member.rpc('prepare_trash_confirmation', { p_items: [{ post_id: postId, fingerprint: 'x' }] })
    expect(trash.error?.message).toContain('oauth_client_required')
    const remove = await member.rpc('prepare_remove_confirmation', { p_post_id: postId, p_expected_fingerprint: 'x', p_target_ids: [randomUUID()] })
    expect(remove.error?.message).toContain('oauth_client_required')
  })
})
