import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../src/types'
import { admin, signedInClient } from './helpers'

let member: SupabaseClient<Database>
beforeAll(async () => {
  member = await signedInClient({ allowed: true })
})

const inOneHour = () => new Date(Date.now() + 3600_000).toISOString()

async function setup(opts: { source?: 'panel' | 'claude'; autoApprove?: boolean; network?: 'instagram' | 'youtube'; scheduledAt?: string } = {}) {
  const scheduledAt = opts.scheduledAt ?? inOneHour()
  const { data: brand } = await admin
    .from('brands')
    .insert({ name: `Prueba ${randomUUID().slice(0, 8)}`, auto_approve_claude: opts.autoApprove ?? false })
    .select('id')
    .single()
  const { data: account } = await admin
    .from('social_accounts')
    .insert({ brand_id: brand!.id, network: opts.network ?? 'instagram', external_id: randomUUID(), display_name: '@prueba' })
    .select('id')
    .single()
  // Lo del panel lo crea el miembro (prueba los grants); lo de Claude solo puede crearlo el servidor.
  const creator = opts.source === 'claude' ? admin : member
  const { data: post, error: postError } = await creator
    .from('posts')
    .insert({ brand_id: brand!.id, scheduled_at: scheduledAt, ...(opts.source === 'claude' ? { source: 'claude' as const } : {}) })
    .select('id')
    .single()
  if (postError) throw postError
  const { data: target, error: targetError } = await creator
    .from('post_targets')
    .insert({ post_id: post!.id, brand_id: brand!.id, social_account_id: account!.id, format: 'post' })
    .select('id')
    .single()
  if (targetError) throw targetError
  const { data: media, error: mediaError } = await admin
    .from('media_assets')
    .insert({
      brand_id: brand!.id, storage_path: `${brand!.id}/${randomUUID()}/a.jpg`, kind: 'image', mime: 'image/jpeg',
      size_bytes: 1000, uploaded_at: new Date().toISOString(), probed_at: new Date().toISOString(),
      width: 1080, height: 1350, publish_path: `${brand!.id}/x/a.jpg`, publish_mime: 'image/jpeg', publish_size_bytes: 1000,
    })
    .select('id')
    .single()
  if (mediaError) throw mediaError
  const { error: linkError } = await creator
    .from('post_target_media')
    .insert({ post_target_id: target!.id, brand_id: brand!.id, media_asset_id: media!.id, position: 0 })
  if (linkError) throw linkError
  return { postId: post!.id, targetId: target!.id, scheduledAt }
}

async function targetRow(id: string) {
  const { data } = await admin.from('post_targets').select('*').eq('id', id).single()
  return data!
}

describe('estados de publicación', () => {
  it('programar desde el panel deja el destino listo para el worker', async () => {
    const { postId, targetId, scheduledAt } = await setup()
    const { error } = await member.rpc('schedule_post', { p_post_id: postId })
    expect(error).toBeNull()
    const t = await targetRow(targetId)
    expect(t.status).toBe('scheduled')
    expect(new Date(t.next_attempt_at!).getTime()).toBe(new Date(scheduledAt).getTime())
  })

  it('YouTube se programa para subirse de inmediato', async () => {
    const { postId, targetId } = await setup({ network: 'youtube' })
    await member.rpc('schedule_post', { p_post_id: postId })
    expect(new Date((await targetRow(targetId)).next_attempt_at!).getTime()).toBeLessThanOrEqual(Date.now() + 5000)
  })

  it('un miembro no puede cambiar el estado directamente', async () => {
    const { targetId } = await setup()
    const { error } = await member.from('post_targets').update({ status: 'published' }).eq('id', targetId)
    expect(error?.code).toBe('42501')
  })

  it('no se puede editar una publicación programada sin desprogramarla', async () => {
    const { postId } = await setup()
    await member.rpc('schedule_post', { p_post_id: postId })
    const blocked = await member.from('posts').update({ base_caption: 'nuevo' }).eq('id', postId)
    expect(blocked.error?.message).toContain('post_not_editable')
    expect((await member.rpc('unschedule_post', { p_post_id: postId })).error).toBeNull()
    expect((await member.from('posts').update({ base_caption: 'nuevo' }).eq('id', postId)).error).toBeNull()
  })

  it('no se puede programar en el pasado', async () => {
    const { postId } = await setup({ scheduledAt: new Date(Date.now() - 60_000).toISOString() })
    const { error } = await member.rpc('schedule_post', { p_post_id: postId })
    expect(error?.message).toContain('scheduled_at_in_past')
  })

  it('lo que crea Claude queda por aprobar y se aprueba', async () => {
    const { postId, targetId } = await setup({ source: 'claude' })
    await member.rpc('schedule_post', { p_post_id: postId })
    expect((await targetRow(targetId)).status).toBe('pending_approval')
    expect((await member.rpc('approve_post', { p_post_id: postId })).error).toBeNull()
    expect((await targetRow(targetId)).status).toBe('scheduled')
    const { data: post } = await admin.from('posts').select('approved_by, approved_at').eq('id', postId).single()
    expect(post!.approved_by).not.toBeNull()
  })

  it('con autoaprobación, lo de Claude se programa directo', async () => {
    const { postId, targetId } = await setup({ source: 'claude', autoApprove: true })
    await member.rpc('schedule_post', { p_post_id: postId })
    expect((await targetRow(targetId)).status).toBe('scheduled')
  })

  it('reintentar solo aplica a destinos fallidos o vencidos', async () => {
    const { targetId } = await setup()
    expect((await member.rpc('retry_target', { p_target_id: targetId })).error?.message).toContain('target_not_retryable')
    await admin.from('post_targets').update({ status: 'failed', last_error: 'x', attempts: 5 }).eq('id', targetId)
    expect((await member.rpc('retry_target', { p_target_id: targetId })).error).toBeNull()
    const t = await targetRow(targetId)
    expect(t.status).toBe('scheduled')
    expect(t.attempts).toBe(0)
    expect(t.last_error).toBeNull()
  })
  it('borrar una publicación programada está bloqueado', async () => {
    const { postId } = await setup()
    await member.rpc('schedule_post', { p_post_id: postId })
    const blocked = await member.from('posts').delete().eq('id', postId)
    expect(blocked.error?.message).toContain('post_not_editable')
    expect((await member.rpc('unschedule_post', { p_post_id: postId })).error).toBeNull()
    expect((await member.from('posts').delete().eq('id', postId)).error).toBeNull()
  })

  it('el servidor programa y aprueba en nombre de un miembro', async () => {
    const memberId = (await member.auth.getUser()).data.user!.id
    const { postId } = await setup({ source: 'claude' })
    expect((await admin.rpc('schedule_post_as', { p_post_id: postId, p_actor: memberId })).error).toBeNull()
    const { data: scheduled } = await admin.from('post_targets').select('status').eq('post_id', postId)
    expect(scheduled![0].status).toBe('pending_approval')
    expect((await admin.rpc('approve_post_as', { p_post_id: postId, p_actor: memberId })).error).toBeNull()
    const { data: post } = await admin.from('posts').select('approved_by').eq('id', postId).single()
    expect(post!.approved_by).toBe(memberId)

    const other = await setup({ source: 'claude' })
    const { error } = await admin.rpc('schedule_post_as', { p_post_id: other.postId, p_actor: randomUUID() })
    expect(error?.message).toContain('not_team_member')
  })

  it('reprogramar lo de Claude borra la aprobación anterior', async () => {
    const { postId, targetId } = await setup({ source: 'claude' })
    await member.rpc('schedule_post', { p_post_id: postId })
    expect((await member.rpc('approve_post', { p_post_id: postId })).error).toBeNull()
    expect((await member.rpc('unschedule_post', { p_post_id: postId })).error).toBeNull()
    expect((await member.rpc('schedule_post', { p_post_id: postId })).error).toBeNull()
    const { data: post } = await admin.from('posts').select('approved_by').eq('id', postId).single()
    expect(post!.approved_by).toBeNull()
    expect((await targetRow(targetId)).status).toBe('pending_approval')
  })
})
