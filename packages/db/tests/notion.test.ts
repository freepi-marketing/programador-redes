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

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString()

async function setup() {
  const { data: brand } = await admin.from('brands').insert({ name: `Prueba ${randomUUID().slice(0, 8)}` }).select('id').single()
  const { data: account } = await admin
    .from('social_accounts')
    .insert({ brand_id: brand!.id, network: 'instagram', external_id: randomUUID(), display_name: '@prueba' })
    .select('id')
    .single()
  const pageId = randomUUID()
  const targets = [{ social_account_id: account!.id, format: 'reel', options: {}, media_ids: [] }]
  const args = {
    p_brand_id: brand!.id, p_notion_page_id: pageId, p_title: 'Pieza', p_base_caption: 'Texto',
    p_targets: targets, p_scheduled_at: inDays(5),
  }
  return { brandId: brand!.id, accountId: account!.id, pageId, targets, args }
}

async function postOf(brandId: string, pageId: string) {
  const { data } = await admin.from('posts').select('*').eq('brand_id', brandId).eq('notion_page_id', pageId).single()
  return data!
}

describe('import_notion_draft', () => {
  it('crea un borrador con nombre, destinos y sin medios', async () => {
    const { brandId, pageId, args } = await setup()
    const { data, error } = await member.rpc('import_notion_draft', args)
    expect(error).toBeNull()
    expect(data).toBe('created')
    const post = await postOf(brandId, pageId)
    expect(post).toMatchObject({ title: 'Pieza', base_caption: 'Texto' })
    expect(post.notion_synced_at).toBe(post.updated_at)
    const { data: targets } = await admin.from('post_targets').select('format, status').eq('post_id', post.id)
    expect(targets).toEqual([{ format: 'reel', status: 'draft' }])
  })

  it('acepta una pieza sin destinos', async () => {
    const { args } = await setup()
    const { data, error } = await member.rpc('import_notion_draft', { ...args, p_targets: [] })
    expect(error).toBeNull()
    expect(data).toBe('created')
  })

  it('volver a traer lo mismo no toca nada', async () => {
    const { brandId, pageId, args } = await setup()
    await member.rpc('import_notion_draft', args)
    const before = await postOf(brandId, pageId)
    const { data } = await member.rpc('import_notion_draft', args)
    expect(data).toBe('unchanged')
    expect((await postOf(brandId, pageId)).updated_at).toBe(before.updated_at)
    const { count } = await admin.from('posts').select('id', { count: 'exact', head: true }).eq('brand_id', brandId)
    expect(count).toBe(1)
  })

  it('actualiza texto, nombre, fecha y formato de un borrador intacto', async () => {
    const { brandId, pageId, accountId, args } = await setup()
    await member.rpc('import_notion_draft', args)
    const at = inDays(9)
    const { data } = await member.rpc('import_notion_draft', {
      ...args, p_title: 'Nueva', p_base_caption: 'Otro', p_scheduled_at: at,
      p_targets: [{ social_account_id: accountId, format: 'story', options: {}, media_ids: [] }],
    })
    expect(data).toBe('updated')
    const post = await postOf(brandId, pageId)
    expect(post).toMatchObject({ title: 'Nueva', base_caption: 'Otro' })
    expect(new Date(post.scheduled_at!).toISOString()).toBe(at)
    expect(post.notion_synced_at).toBe(post.updated_at)
    const { data: targets } = await admin.from('post_targets').select('format').eq('post_id', post.id)
    expect(targets).toEqual([{ format: 'story' }])
    // Tras actualizar sigue contando como intacto.
    const again = await member.rpc('import_notion_draft', { ...args, p_title: 'Otra vez' })
    expect(again.data).toBe('updated')
  })

  it('no pisa un borrador editado en Planner', async () => {
    const { brandId, pageId, targets, args } = await setup()
    await member.rpc('import_notion_draft', args)
    const post = await postOf(brandId, pageId)
    await member.rpc('save_post_draft', {
      p_post_id: post.id, p_brand_id: brandId, p_base_caption: 'A mano', p_targets: targets, p_scheduled_at: post.scheduled_at!,
    })
    const { data } = await member.rpc('import_notion_draft', { ...args, p_base_caption: 'De Notion' })
    expect(data).toBe('edited')
    const after = await postOf(brandId, pageId)
    expect(after.base_caption).toBe('A mano')
    expect(after.title).toBe('Pieza')
  })

  it('mover el borrador en el calendario también cuenta como edición', async () => {
    const { brandId, pageId, args } = await setup()
    await member.rpc('import_notion_draft', args)
    const post = await postOf(brandId, pageId)
    await member.from('posts').update({ scheduled_at: inDays(7) }).eq('id', post.id)
    const { data } = await member.rpc('import_notion_draft', { ...args, p_base_caption: 'De Notion' })
    expect(data).toBe('edited')
  })

  it('no pisa lo programado ni lo publicado', async () => {
    const { brandId, pageId, args } = await setup()
    await member.rpc('import_notion_draft', args)
    const post = await postOf(brandId, pageId)
    for (const status of ['scheduled', 'published'] as const) {
      await admin.from('post_targets').update({ status }).eq('post_id', post.id)
      const { data } = await member.rpc('import_notion_draft', { ...args, p_base_caption: 'De Notion' })
      expect(data).toBe('not_draft')
    }
    expect((await postOf(brandId, pageId)).base_caption).toBe('Texto')
  })

  it('la misma pieza puede estar en dos marcas', async () => {
    const a = await setup()
    const b = await setup()
    await member.rpc('import_notion_draft', a.args)
    const { data } = await member.rpc('import_notion_draft', { ...b.args, p_notion_page_id: a.pageId })
    expect(data).toBe('created')
  })

  it('rechaza a quien no es del equipo', async () => {
    const { args } = await setup()
    const { error } = await outsider.rpc('import_notion_draft', args)
    expect(error).not.toBeNull()
  })

  it('el worker no toca un borrador importado, aunque su fecha ya pasó', async () => {
    const { brandId, pageId, args } = await setup()
    await member.rpc('import_notion_draft', { ...args, p_scheduled_at: inDays(-1) })
    const post = await postOf(brandId, pageId)
    await admin.rpc('expire_overdue_targets', {})
    const { data: claimed } = await admin.rpc('claim_due_targets', { p_limit: 100 })
    expect((claimed ?? []).some((t) => t.post_id === post.id)).toBe(false)
    const { data: targets } = await admin.from('post_targets').select('status').eq('post_id', post.id)
    expect(targets).toEqual([{ status: 'draft' }])
  })
})

describe('permisos de Notion', () => {
  it('el equipo lee notion_calendar_id pero no lo cambia; lo demás de la marca sí', async () => {
    const { brandId } = await setup()
    const id = randomUUID()
    await admin.from('brands').update({ notion_calendar_id: id }).eq('id', brandId)
    const { data } = await member.from('brands').select('notion_calendar_id').eq('id', brandId).single()
    expect(data!.notion_calendar_id).toBe(id)
    const denied = await member.from('brands').update({ notion_calendar_id: randomUUID() }).eq('id', brandId)
    expect(denied.error).not.toBeNull()
    const inserted = await member.from('brands').insert({ name: `Prueba ${randomUUID().slice(0, 8)}`, notion_calendar_id: id })
    expect(inserted.error).not.toBeNull()
    const ok = await member.from('brands').update({ color: '#123456' }).eq('id', brandId)
    expect(ok.error).toBeNull()
  })

  it('el equipo no escribe a mano las columnas de Notion de una publicación', async () => {
    const { brandId, pageId, args } = await setup()
    await member.rpc('import_notion_draft', args)
    const post = await postOf(brandId, pageId)
    for (const patch of [{ title: 'x' }, { notion_page_id: 'x' }, { notion_synced_at: inDays(1) }]) {
      const { error } = await member.from('posts').update(patch).eq('id', post.id)
      expect(error).not.toBeNull()
    }
  })
})
