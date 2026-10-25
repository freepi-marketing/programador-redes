import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { admin, signedInClient } from './helpers'

let actor: string
beforeAll(async () => {
  const member = await signedInClient({ allowed: true })
  actor = (await member.auth.getUser()).data.user!.id
})

const inOneHour = () => new Date(Date.now() + 3600_000).toISOString()

async function brandWithAccount(network: 'instagram' | 'facebook', status: 'active' | 'needs_reconnect' = 'active') {
  const { data: brand } = await admin.from('brands').insert({ name: `Prueba ${randomUUID().slice(0, 8)}` }).select('id').single()
  const { data: account } = await admin
    .from('social_accounts')
    .insert({ brand_id: brand!.id, network, external_id: randomUUID(), display_name: 'cuenta', status })
    .select('id')
    .single()
  return { brandId: brand!.id, accountId: account!.id }
}

async function postWithTarget(brandId: string, accountId: string, format: 'post' | 'reel' = 'post') {
  const { data: post } = await admin.from('posts').insert({ brand_id: brandId, scheduled_at: inOneHour(), base_caption: 'hola' }).select('id').single()
  const { data: target } = await admin
    .from('post_targets')
    .insert({ post_id: post!.id, brand_id: brandId, social_account_id: accountId, format })
    .select('id')
    .single()
  return { postId: post!.id, targetId: target!.id }
}

async function attachMedia(brandId: string, targetId: string, ready: boolean) {
  const { data: media } = await admin
    .from('media_assets')
    .insert({
      brand_id: brandId, storage_path: `${brandId}/${randomUUID()}/a.jpg`, kind: 'image', mime: 'image/jpeg',
      size_bytes: 1000, uploaded_at: new Date().toISOString(),
      ...(ready ? { probed_at: new Date().toISOString(), width: 1080, height: 1350, publish_path: 'x.jpg', publish_mime: 'image/jpeg', publish_size_bytes: 1000 } : {}),
    })
    .select('id')
    .single()
  await admin.from('post_target_media').insert({ post_target_id: targetId, brand_id: brandId, media_asset_id: media!.id, position: 0 })
}

describe('listo para publicar', () => {
  it('no se programa sin archivo', async () => {
    const { brandId, accountId } = await brandWithAccount('instagram')
    const { postId } = await postWithTarget(brandId, accountId)
    const { error } = await admin.rpc('schedule_post_as', { p_post_id: postId, p_actor: actor })
    expect(error?.message).toContain('target_without_media')
  })

  it('no se programa con un archivo sin procesar', async () => {
    const { brandId, accountId } = await brandWithAccount('instagram')
    const { postId, targetId } = await postWithTarget(brandId, accountId)
    await attachMedia(brandId, targetId, false)
    const { error } = await admin.rpc('schedule_post_as', { p_post_id: postId, p_actor: actor })
    expect(error?.message).toContain('media_not_ready')
  })

  it('no se programa en una cuenta por reconectar', async () => {
    const { brandId, accountId } = await brandWithAccount('instagram', 'needs_reconnect')
    const { postId, targetId } = await postWithTarget(brandId, accountId)
    await attachMedia(brandId, targetId, true)
    const { error } = await admin.rpc('schedule_post_as', { p_post_id: postId, p_actor: actor })
    expect(error?.message).toContain('account_not_active')
  })

  it('Facebook acepta publicaciones de solo texto', async () => {
    const { brandId, accountId } = await brandWithAccount('facebook')
    const { postId } = await postWithTarget(brandId, accountId)
    expect((await admin.rpc('schedule_post_as', { p_post_id: postId, p_actor: actor })).error).toBeNull()
  })
})

describe('cuentas por reconectar', () => {
  it('pausar la cuenta pausa sus programadas y reconectar las reanuda', async () => {
    const { brandId, accountId } = await brandWithAccount('instagram')
    const a = await postWithTarget(brandId, accountId)
    const b = await postWithTarget(brandId, accountId)
    await admin.from('post_targets').update({ status: 'publishing', lease_token: randomUUID() }).eq('id', a.targetId)
    const { data: claimed } = await admin.from('post_targets').select('lease_token').eq('id', a.targetId).single()
    await admin.from('post_targets').update({ status: 'scheduled', next_attempt_at: inOneHour() }).eq('id', b.targetId)

    const { data: held } = await admin.rpc('pause_account', {
      p_account_id: accountId, p_target_id: a.targetId, p_lease_token: claimed!.lease_token!, p_message: 'Token vencido',
    })
    expect(held).toBe(true)
    const { data: account } = await admin.from('social_accounts').select('status').eq('id', accountId).single()
    expect(account!.status).toBe('needs_reconnect')
    const { data: paused } = await admin.from('post_targets').select('id, status').in('id', [a.targetId, b.targetId])
    expect(paused!.every((t) => t.status === 'paused')).toBe(true)

    await admin.from('social_accounts').update({ status: 'active' }).eq('id', accountId)
    const { data: resumed } = await admin.rpc('resume_account_targets', { p_account_id: accountId })
    expect(resumed).toBe(2)
    const { data: after } = await admin.from('post_targets').select('status, next_attempt_at').eq('id', b.targetId).single()
    expect(after!.status).toBe('scheduled')
  })

  it('pausar con un lease ajeno no toca ese destino', async () => {
    const { brandId, accountId } = await brandWithAccount('facebook')
    const a = await postWithTarget(brandId, accountId)
    await admin.from('post_targets').update({ status: 'publishing', lease_token: randomUUID() }).eq('id', a.targetId)
    const { data: held } = await admin.rpc('pause_account', {
      p_account_id: accountId, p_target_id: a.targetId, p_lease_token: randomUUID(), p_message: 'x',
    })
    expect(held).toBe(false)
    expect((await admin.from('post_targets').select('status').eq('id', a.targetId).single()).data!.status).toBe('publishing')
  })
})

describe('medición', () => {
  it('el reclamo entrega tipo y peso para elegir el archivo a publicar', async () => {
    const { brandId } = await brandWithAccount('instagram')
    const { data: media } = await admin
      .from('media_assets')
      .insert({ brand_id: brandId, storage_path: `${brandId}/${randomUUID()}/a.png`, kind: 'image', mime: 'image/png', size_bytes: 1234, uploaded_at: new Date().toISOString() })
      .select('id')
      .single()
    const { data } = await admin.rpc('claim_media_to_probe', { p_limit: 100 })
    const row = data!.find((m) => m.id === media!.id)
    expect(row).toMatchObject({ mime: 'image/png', size_bytes: 1234, probe_attempts: 1 })
  })
})
