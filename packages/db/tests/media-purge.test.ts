import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../src/types'
import { admin, signedInClient } from './helpers'

let member: SupabaseClient<Database>
beforeAll(async () => {
  member = await signedInClient({ allowed: true })
})

const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString()

async function setup() {
  const { data: brand } = await admin.from('brands').insert({ name: `Prueba ${randomUUID().slice(0, 8)}` }).select('id').single()
  const { data: account } = await admin
    .from('social_accounts')
    .insert({ brand_id: brand!.id, network: 'instagram', external_id: randomUUID(), display_name: '@prueba' })
    .select('id')
    .single()
  const media = async (size = 1000, publish: { path: string; size: number } | null = null) => {
    const path = `${brand!.id}/${randomUUID()}/a.jpg`
    const { data } = await admin
      .from('media_assets')
      .insert({
        brand_id: brand!.id, storage_path: path, kind: 'image', mime: 'image/png', size_bytes: size,
        uploaded_at: new Date().toISOString(), probed_at: new Date().toISOString(), width: 1080, height: 1350,
        publish_path: publish?.path ?? path, publish_mime: 'image/jpeg', publish_size_bytes: publish?.size ?? size,
      })
      .select('id')
      .single()
    return data!.id
  }
  const use = async (mediaId: string, status: Database['public']['Enums']['target_status'], publishedAt: string | null = null) => {
    const { data: post } = await admin.from('posts').insert({ brand_id: brand!.id }).select('id').single()
    const { data: target } = await admin
      .from('post_targets')
      .insert({ post_id: post!.id, brand_id: brand!.id, social_account_id: account!.id, format: 'post', status, published_at: publishedAt })
      .select('id')
      .single()
    await admin.from('post_target_media').insert({ post_target_id: target!.id, brand_id: brand!.id, media_asset_id: mediaId, position: 0 })
    return post!.id
  }
  return { brandId: brand!.id, media, use }
}

async function purgeable() {
  const { data, error } = await admin.rpc('purgeable_media', { p_days: 30, p_limit: 500 })
  expect(error).toBeNull()
  return new Set((data ?? []).map((r) => r.id))
}

describe('purgeable_media', () => {
  it('solo archiva lo publicado hace 30 días o más sin usos pendientes', async () => {
    const { media, use } = await setup()
    const old = await media()
    await use(old, 'published', daysAgo(31))
    const recent = await media()
    await use(recent, 'published', daysAgo(5))
    const reused = await media()
    await use(reused, 'published', daysAgo(40))
    await use(reused, 'scheduled')
    const retryable = await media()
    await use(retryable, 'published', daysAgo(40))
    await use(retryable, 'failed')
    const unused = await media()
    const draftOnly = await media()
    await use(draftOnly, 'draft')

    const ids = await purgeable()
    expect(ids.has(old)).toBe(true)
    for (const id of [recent, reused, retryable, unused, draftOnly]) expect(ids.has(id)).toBe(false)

    await admin.from('media_assets').update({ purged_at: new Date().toISOString() }).eq('id', old)
    expect((await purgeable()).has(old)).toBe(false)
  })

  it('no la puede llamar un miembro del equipo', async () => {
    const { error } = await member.rpc('purgeable_media', { p_days: 30 })
    expect(error).not.toBeNull()
  })
})

describe('media_storage_usage', () => {
  it('suma original más copia distinta, sin archivados', async () => {
    const { brandId, media } = await setup()
    await media(1000)
    await media(2000, { path: `${brandId}/copia.jpg`, size: 500 })
    const gone = await media(9000)
    await admin.from('media_assets').update({ purged_at: new Date().toISOString() }).eq('id', gone)
    const { data, error } = await member.rpc('media_storage_usage')
    expect(error).toBeNull()
    const row = data!.find((r) => r.brand_id === brandId)!
    expect(Number(row.bytes)).toBe(3500)
    expect(Number(row.files)).toBe(2)
  })
})

describe('assert_post_publishable', () => {
  it('rechaza programar con un archivo archivado', async () => {
    const { media, use } = await setup()
    const id = await media()
    const postId = await use(id, 'draft')
    await admin.from('media_assets').update({ purged_at: new Date().toISOString() }).eq('id', id)
    const { error } = await admin.rpc('assert_post_publishable', { p_post_id: postId })
    expect(error?.message).toContain('media_purged')
  })
})
