import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../src/types'
import { admin, signedInClient } from './helpers'

let member: SupabaseClient<Database>
beforeAll(async () => {
  member = await signedInClient({ allowed: true })
})

async function brandWithAccounts() {
  const { data: brand } = await admin.from('brands').insert({ name: `Prueba ${randomUUID().slice(0, 8)}` }).select('id').single()
  const { data: accounts } = await admin
    .from('social_accounts')
    .insert([
      { brand_id: brand!.id, network: 'instagram', external_id: randomUUID(), display_name: '@prueba' },
      { brand_id: brand!.id, network: 'facebook', external_id: randomUUID(), display_name: 'Página' },
    ])
    .select('id, network')
  const { data: media } = await admin
    .from('media_assets')
    .insert({
      brand_id: brand!.id, storage_path: `${brand!.id}/${randomUUID()}/a.jpg`, kind: 'image', mime: 'image/jpeg', size_bytes: 1000,
      uploaded_at: new Date().toISOString(), probed_at: new Date().toISOString(), width: 1080, height: 1350,
      publish_path: 'x.jpg', publish_mime: 'image/jpeg', publish_size_bytes: 1000,
    })
    .select('id')
    .single()
  const ig = accounts!.find((a) => a.network === 'instagram')!.id
  const fb = accounts!.find((a) => a.network === 'facebook')!.id
  return { brandId: brand!.id, ig, fb, mediaId: media!.id }
}

const inOneHour = () => new Date(Date.now() + 3600_000).toISOString()

describe('save_post_draft', () => {
  it('crea la publicación con sus destinos y medios en orden', async () => {
    const { brandId, ig, fb, mediaId } = await brandWithAccounts()
    const { data: postId, error } = await member.rpc('save_post_draft', {
      p_brand_id: brandId, p_base_caption: 'Hola', p_scheduled_at: inOneHour(),
      p_targets: [
        { social_account_id: ig, format: 'post', caption_override: '', options: {}, media_ids: [mediaId] },
        { social_account_id: fb, format: 'post', caption_override: 'Hola FB', options: {}, media_ids: [mediaId] },
      ],
    })
    expect(error).toBeNull()
    const { data: targets } = await admin.from('post_targets').select('social_account_id, format, caption_override, status').eq('post_id', postId!)
    expect(targets).toHaveLength(2)
    expect(targets!.find((t) => t.social_account_id === fb)!.caption_override).toBe('Hola FB')
    expect(targets!.find((t) => t.social_account_id === ig)!.caption_override).toBeNull()
    expect(targets!.every((t) => t.status === 'draft')).toBe(true)
    const { data: links } = await admin.from('post_target_media').select('media_asset_id, position').eq('brand_id', brandId)
    expect(links).toHaveLength(2)
  })

  it('al editar reemplaza destinos y medios', async () => {
    const { brandId, ig, fb, mediaId } = await brandWithAccounts()
    const { data: postId } = await member.rpc('save_post_draft', {
      p_brand_id: brandId, p_base_caption: 'v1', p_targets: [{ social_account_id: ig, format: 'post', options: {}, media_ids: [mediaId] }],
    })
    await member.rpc('save_post_draft', {
      p_post_id: postId!, p_brand_id: brandId, p_base_caption: 'v2', p_targets: [{ social_account_id: fb, format: 'post', options: {}, media_ids: [] }],
    })
    const { data: post } = await admin.from('posts').select('base_caption, scheduled_at').eq('id', postId!).single()
    expect(post).toEqual({ base_caption: 'v2', scheduled_at: null })
    const { data: targets } = await admin.from('post_targets').select('social_account_id').eq('post_id', postId!)
    expect(targets).toEqual([{ social_account_id: fb }])
  })

  it('no edita una publicación programada', async () => {
    const { brandId, ig, mediaId } = await brandWithAccounts()
    const { data: postId } = await member.rpc('save_post_draft', {
      p_brand_id: brandId, p_base_caption: 'x', p_scheduled_at: inOneHour(), p_targets: [{ social_account_id: ig, format: 'post', options: {}, media_ids: [mediaId] }],
    })
    expect((await member.rpc('schedule_post', { p_post_id: postId! })).error).toBeNull()
    const { error } = await member.rpc('save_post_draft', { p_post_id: postId!, p_brand_id: brandId, p_base_caption: 'y', p_targets: [] })
    expect(error?.message).toContain('post_not_editable')
  })

  it('no mezcla cuentas ni medios de otra marca', async () => {
    const a = await brandWithAccounts()
    const b = await brandWithAccounts()
    const { error } = await member.rpc('save_post_draft', {
      p_brand_id: a.brandId, p_base_caption: 'x', p_targets: [{ social_account_id: b.ig, format: 'post', options: {}, media_ids: [] }],
    })
    expect(error?.code).toBe('23503')
  })

  it('alguien fuera del equipo no puede guardar', async () => {
    const outsider = await signedInClient({ allowed: false })
    const { brandId } = await brandWithAccounts()
    const { error } = await outsider.rpc('save_post_draft', { p_brand_id: brandId, p_base_caption: 'x', p_targets: [] })
    expect(error).not.toBeNull()
  })
})

describe('zona horaria de la marca', () => {
  it('rechaza zonas que Postgres no conoce', async () => {
    const { error } = await member.from('brands').insert({ name: `Prueba ${randomUUID().slice(0, 8)}`, timezone: 'America/Atlantida' })
    expect(error?.message).toContain('invalid_timezone')
    const ok = await member.from('brands').insert({ name: `Prueba ${randomUUID().slice(0, 8)}`, timezone: 'Europe/Madrid' })
    expect(ok.error).toBeNull()
  })
})
