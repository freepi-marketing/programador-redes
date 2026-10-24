import { describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { admin } from './helpers'

async function newBrand() {
  const { data, error } = await admin.from('brands').insert({ name: `Prueba ${randomUUID().slice(0, 8)}` }).select('id').single()
  if (error) throw error
  return data.id
}

async function newAccount(brandId: string) {
  const { data, error } = await admin
    .from('social_accounts')
    .insert({ brand_id: brandId, network: 'instagram', external_id: randomUUID(), display_name: '@prueba' })
    .select('id')
    .single()
  if (error) throw error
  return data.id
}

async function newPost(brandId: string) {
  const { data, error } = await admin.from('posts').insert({ brand_id: brandId }).select('id').single()
  if (error) throw error
  return data.id
}

async function newMedia(brandId: string) {
  const { data, error } = await admin
    .from('media_assets')
    .insert({
      brand_id: brandId, storage_path: `${brandId}/${randomUUID()}/a.jpg`, kind: 'image',
      mime: 'image/jpeg', size_bytes: 1, uploaded_at: new Date().toISOString(),
    })
    .select('id')
    .single()
  if (error) throw error
  return data.id
}

describe('consistencia de marca', () => {
  it('no deja publicar en una cuenta de otra marca', async () => {
    const a = await newBrand()
    const b = await newBrand()
    const postA = await newPost(a)
    const accountB = await newAccount(b)
    const { error } = await admin
      .from('post_targets')
      .insert({ post_id: postA, brand_id: a, social_account_id: accountB, format: 'post' })
    expect(error?.code).toBe('23503')
  })

  it('no deja usar medios de otra marca', async () => {
    const a = await newBrand()
    const b = await newBrand()
    const { data: target, error } = await admin
      .from('post_targets')
      .insert({ post_id: await newPost(a), brand_id: a, social_account_id: await newAccount(a), format: 'post' })
      .select('id')
      .single()
    expect(error).toBeNull()
    const { error: mediaError } = await admin
      .from('post_target_media')
      .insert({ post_target_id: target!.id, brand_id: a, media_asset_id: await newMedia(b), position: 0 })
    expect(mediaError?.code).toBe('23503')
  })

  it('borrar una marca con publicaciones y medios funciona', async () => {
    const a = await newBrand()
    const { data: target } = await admin
      .from('post_targets')
      .insert({ post_id: await newPost(a), brand_id: a, social_account_id: await newAccount(a), format: 'post' })
      .select('id')
      .single()
    const mediaId = await newMedia(a)
    await admin.from('post_target_media').insert({ post_target_id: target!.id, brand_id: a, media_asset_id: mediaId, position: 0 })

    const { error } = await admin.from('brands').delete().eq('id', a)
    expect(error).toBeNull()
    const { data: left } = await admin.from('media_assets').select('id').eq('id', mediaId)
    expect(left).toEqual([])
  })

  it('no deja borrar un medio que usa una publicación', async () => {
    const a = await newBrand()
    const { data: target } = await admin
      .from('post_targets')
      .insert({ post_id: await newPost(a), brand_id: a, social_account_id: await newAccount(a), format: 'post' })
      .select('id')
      .single()
    const mediaId = await newMedia(a)
    await admin.from('post_target_media').insert({ post_target_id: target!.id, brand_id: a, media_asset_id: mediaId, position: 0 })

    const { error } = await admin.from('media_assets').delete().eq('id', mediaId)
    expect(error?.code).toBe('23503')
  })
})
