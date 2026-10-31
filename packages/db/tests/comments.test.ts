import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../src/types'
import { admin, signedInClient } from './helpers'

let member: SupabaseClient<Database>
let outsider: SupabaseClient<Database>
beforeAll(async () => {
  member = await signedInClient({ allowed: true })
  outsider = await signedInClient({ allowed: false })
})

async function setup() {
  const { data: brand } = await admin.from('brands').insert({ name: `Prueba ${randomUUID().slice(0, 8)}` }).select('id').single()
  const { data: account } = await admin
    .from('social_accounts')
    .insert({ brand_id: brand!.id, network: 'instagram', external_id: randomUUID(), display_name: '@prueba' })
    .select('id')
    .single()
  const ids = { social_account_id: account!.id, brand_id: brand!.id }
  const comment = { ...ids, external_comment_id: randomUUID(), external_post_id: 'p1', author_name: 'ana', text: 'Hola', commented_at: new Date().toISOString() }
  const { data, error } = await admin.from('post_comments').insert(comment).select('id').single()
  expect(error).toBeNull()
  return { ...ids, comment, id: data!.id }
}

const status = async (id: string) => (await admin.from('post_comments').select('status').eq('id', id).single()).data!.status

describe('comentarios', () => {
  it('el equipo lee; quien no es del equipo, no', async () => {
    const { id } = await setup()
    expect((await member.from('post_comments').select('text').eq('id', id)).data).toEqual([{ text: 'Hola' }])
    expect((await outsider.from('post_comments').select('text').eq('id', id)).data).toEqual([])
  })

  it('el equipo no escribe directo en las tablas', async () => {
    const { id, comment, social_account_id, brand_id } = await setup()
    expect((await member.from('post_comments').insert({ ...comment, external_comment_id: 'otro' })).error).not.toBeNull()
    expect((await member.from('post_comments').update({ status: 'read' }).eq('id', id)).error).not.toBeNull()
    expect((await member.from('post_comments').delete().eq('id', id)).error).not.toBeNull()
    const post = { social_account_id, brand_id, external_post_id: 'p1', published_at: new Date().toISOString() }
    expect((await member.from('comment_posts').insert(post)).error).not.toBeNull()
    expect(await status(id)).toBe('new')
  })

  it('el equipo marca como leído, solo desde nuevo', async () => {
    const { id } = await setup()
    expect((await member.rpc('mark_comment_read', { p_id: id })).error).toBeNull()
    expect(await status(id)).toBe('read')

    const other = await setup()
    await admin.from('post_comments').update({ status: 'answered' }).eq('id', other.id)
    expect((await member.rpc('mark_comment_read', { p_id: other.id })).error).toBeNull()
    expect(await status(other.id)).toBe('answered')
  })

  it('quien no es del equipo no marca', async () => {
    const { id } = await setup()
    expect((await outsider.rpc('mark_comment_read', { p_id: id })).error).not.toBeNull()
    expect(await status(id)).toBe('new')
  })

  it('no se repite un comentario por cuenta y releer no pisa el estado', async () => {
    const { id, comment } = await setup()
    expect((await admin.from('post_comments').insert(comment)).error).not.toBeNull()
    await admin.from('post_comments').update({ status: 'answered' }).eq('id', id)
    await admin.from('post_comments').upsert(comment, { onConflict: 'social_account_id,external_comment_id', ignoreDuplicates: true })
    expect(await status(id)).toBe('answered')
  })

  it('un estado desconocido se rechaza y no se apunta a otra marca', async () => {
    const one = await setup()
    const other = await setup()
    expect((await admin.from('post_comments').update({ status: 'otro' }).eq('id', one.id)).error).not.toBeNull()
    expect((await admin.from('post_comments').insert({ ...one.comment, external_comment_id: 'cruzado', brand_id: other.brand_id })).error).not.toBeNull()
  })

  describe('una cuenta con dos filas', () => {
    async function twin() {
      const one = await setup()
      const { data: acc } = await admin.from('social_accounts').select('network, external_id').eq('id', one.social_account_id).single()
      const { data: brand } = await admin.from('brands').insert({ name: `Prueba ${randomUUID().slice(0, 8)}` }).select('id').single()
      const { data: other } = await admin.from('social_accounts').insert({ brand_id: brand!.id, network: acc!.network, external_id: acc!.external_id, display_name: '@prueba' }).select('id').single()
      const { data: copy } = await admin.from('post_comments').insert({ ...one.comment, social_account_id: other!.id, brand_id: brand!.id }).select('id').single()
      return { one, copy: copy!.id }
    }

    it('el contador la cuenta una vez y leer alcanza a las dos', async () => {
      const before = Number((await member.rpc('count_new_comments')).data)
      const { one, copy } = await twin()
      expect(Number((await member.rpc('count_new_comments')).data)).toBe(before + 1)
      await member.rpc('mark_comment_read', { p_id: one.id })
      expect(await status(one.id)).toBe('read')
      expect(await status(copy)).toBe('read')
    })
  })

  it('quien no es del equipo cuenta cero', async () => {
    await setup()
    expect(Number((await outsider.rpc('count_new_comments')).data)).toBe(0)
  })

  it('el equipo ve el error de la cuenta pero no lo cambia', async () => {
    const { social_account_id } = await setup()
    await admin.from('social_accounts').update({ comments_error: 'sin permiso' }).eq('id', social_account_id)
    await member.from('social_accounts').update({ comments_error: 'x' }).eq('id', social_account_id)
    const { data } = await member.from('social_accounts').select('comments_error').eq('id', social_account_id).single()
    expect(data).toEqual({ comments_error: 'sin permiso' })
  })
})
