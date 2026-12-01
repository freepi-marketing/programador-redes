import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../src/types'
import { admin, signedInClient } from './helpers'

type Status = Database['public']['Enums']['target_status']
let member: SupabaseClient<Database>
let outsider: SupabaseClient<Database>
beforeAll(async () => {
  member = await signedInClient({ allowed: true })
  outsider = await signedInClient({ allowed: false })
})

/** Una publicación con un destino por red, cada uno en el estado pedido. */
async function setup(targets: { network: 'instagram' | 'facebook' | 'tiktok' | 'linkedin'; status: Status; externalId?: string | null }[]) {
  const { data: brand } = await admin.from('brands').insert({ name: `Papelera ${randomUUID().slice(0, 8)}` }).select('id').single()
  const { data: post } = await admin.from('posts').insert({ brand_id: brand!.id, base_caption: 'x' }).select('id').single()
  const ids: string[] = []
  for (const t of targets) {
    const { data: account } = await admin.from('social_accounts')
      .insert({ brand_id: brand!.id, network: t.network, external_id: randomUUID(), display_name: `@${t.network}` }).select('id').single()
    const externalId = t.externalId === undefined ? (t.status === 'published' ? randomUUID() : null) : t.externalId
    const { data: target, error } = await admin.from('post_targets').insert({
      post_id: post!.id, brand_id: brand!.id, social_account_id: account!.id, format: 'post', status: t.status,
      external_id: externalId, published_at: t.status === 'published' ? new Date().toISOString() : null,
    }).select('id').single()
    if (error) throw error
    ids.push(target!.id)
  }
  return { brandId: brand!.id, postId: post!.id, targetIds: ids }
}
const postRow = async (id: string) => (await admin.from('posts').select('*').eq('id', id).single()).data!
const targetRow = async (id: string) => (await admin.from('post_targets').select('*').eq('id', id).single()).data!

describe('trash_post', () => {
  it('manda a la papelera y deja borradores lo programado, fallido y por aprobar', async () => {
    const { postId, targetIds } = await setup([
      { network: 'instagram', status: 'scheduled' }, { network: 'facebook', status: 'failed' }, { network: 'tiktok', status: 'pending_approval' },
    ])
    const { error } = await member.rpc('trash_post', { p_post_id: postId })
    expect(error).toBeNull()
    expect((await postRow(postId)).deleted_at).not.toBeNull()
    for (const id of targetIds) expect((await targetRow(id)).status).toBe('draft')
  })

  it('con drafts_only rechaza lo programado', async () => {
    const { postId } = await setup([{ network: 'instagram', status: 'scheduled' }])
    const { error } = await member.rpc('trash_post', { p_post_id: postId, p_drafts_only: true })
    expect(error?.message).toContain('post_scheduled')
    expect((await postRow(postId)).deleted_at).toBeNull()
  })

  it('rechaza algo publicado o en curso', async () => {
    const published = await setup([{ network: 'instagram', status: 'published' }, { network: 'facebook', status: 'draft' }])
    expect((await member.rpc('trash_post', { p_post_id: published.postId })).error?.message).toContain('post_has_published')
    const publishing = await setup([{ network: 'instagram', status: 'publishing' }])
    expect((await member.rpc('trash_post', { p_post_id: publishing.postId })).error?.message).toContain('post_in_progress')
  })

  it('rechaza a alguien fuera del equipo', async () => {
    const { postId } = await setup([{ network: 'instagram', status: 'draft' }])
    expect((await outsider.rpc('trash_post', { p_post_id: postId })).error?.message).toContain('not_team_member')
  })

  it('en la papelera no se edita', async () => {
    const { postId } = await setup([{ network: 'instagram', status: 'draft' }])
    await member.rpc('trash_post', { p_post_id: postId })
    const { error } = await member.from('posts').update({ base_caption: 'otro' }).eq('id', postId)
    expect(error?.message).toContain('post_in_trash')
  })
})

describe('restore_post y purge_post', () => {
  it('restaura como borrador', async () => {
    const { postId, targetIds } = await setup([{ network: 'instagram', status: 'scheduled' }])
    await member.rpc('trash_post', { p_post_id: postId })
    expect((await member.rpc('restore_post', { p_post_id: postId })).error).toBeNull()
    expect((await postRow(postId)).deleted_at).toBeNull()
    expect((await targetRow(targetIds[0])).status).toBe('draft')
  })

  it('no restaura ni borra lo que no está en la papelera', async () => {
    const { postId } = await setup([{ network: 'instagram', status: 'draft' }])
    expect((await member.rpc('restore_post', { p_post_id: postId })).error?.message).toContain('post_not_in_trash')
    expect((await member.rpc('purge_post', { p_post_id: postId })).error?.message).toContain('post_not_in_trash')
  })

  it('eliminar ya borra la publicación', async () => {
    const { postId } = await setup([{ network: 'instagram', status: 'draft' }])
    await member.rpc('trash_post', { p_post_id: postId })
    expect((await member.rpc('purge_post', { p_post_id: postId })).error).toBeNull()
    expect((await admin.from('posts').select('id').eq('id', postId)).data).toEqual([])
  })
})

describe('eliminar de una red', () => {
  it('Facebook va por API: queda removing', async () => {
    const { targetIds } = await setup([{ network: 'facebook', status: 'published' }])
    const { data, error } = await member.rpc('request_target_removal', { p_target_id: targetIds[0] })
    expect(error).toBeNull()
    expect((data as { mode: string }).mode).toBe('api')
    expect((await targetRow(targetIds[0])).status).toBe('removing')
  })

  it('Instagram por página va por API', async () => {
    const { targetIds } = await setup([{ network: 'instagram', status: 'published' }])
    const { data } = await member.rpc('request_target_removal', { p_target_id: targetIds[0] })
    expect((data as { mode: string }).mode).toBe('api')
    expect((await targetRow(targetIds[0])).status).toBe('removing')
  })

  it('TikTok, Instagram con login directo y lo que no tiene id son manuales: no cambia nada', async () => {
    const { targetIds } = await setup([
      { network: 'tiktok', status: 'published' }, { network: 'instagram', status: 'published' }, { network: 'facebook', status: 'published', externalId: null },
    ])
    const ig = await targetRow(targetIds[1])
    await admin.from('social_accounts').update({ meta: { login: 'instagram' } }).eq('id', ig.social_account_id)
    for (const id of targetIds) {
      const { data } = await member.rpc('request_target_removal', { p_target_id: id })
      expect((data as { mode: string }).mode).toBe('manual')
      expect((await targetRow(id)).status).toBe('published')
    }
  })

  it('solo destinos publicados', async () => {
    const { targetIds } = await setup([{ network: 'facebook', status: 'draft' }])
    expect((await member.rpc('request_target_removal', { p_target_id: targetIds[0] })).error?.message).toContain('target_not_published')
  })

  it('marcar a mano: removed, estadística marcada y, si era la última red, a la papelera', async () => {
    const { brandId, postId, targetIds } = await setup([{ network: 'tiktok', status: 'published' }, { network: 'instagram', status: 'published' }])
    const tiktok = await targetRow(targetIds[0])
    await admin.from('post_stats').insert({
      social_account_id: tiktok.social_account_id, brand_id: brandId, external_post_id: tiktok.external_id!, published_at: new Date().toISOString(),
    })
    expect((await member.rpc('mark_target_removed_manual', { p_target_id: targetIds[0] })).error).toBeNull()
    const t = await targetRow(targetIds[0])
    expect([t.status, t.removed_mode]).toEqual(['removed', 'manual'])
    const { data: stat } = await admin.from('post_stats').select('removed_at').eq('external_post_id', tiktok.external_id!).single()
    expect(stat!.removed_at).not.toBeNull()
    expect((await postRow(postId)).deleted_at).toBeNull()
    await member.rpc('mark_target_removed_manual', { p_target_id: targetIds[1] })
    expect((await postRow(postId)).deleted_at).not.toBeNull()
    // Todo eliminado de las redes: no hay qué restaurar.
    expect((await member.rpc('restore_post', { p_post_id: postId })).error?.message).toContain('post_all_removed')
  })
})

describe('worker', () => {
  it('claim_removals y finish_removal: listo, reintento y fallo', async () => {
    const ok = await setup([{ network: 'facebook', status: 'published' }])
    const retry = await setup([{ network: 'facebook', status: 'published' }])
    const failed = await setup([{ network: 'facebook', status: 'published' }])
    for (const s of [ok, retry, failed]) await member.rpc('request_target_removal', { p_target_id: s.targetIds[0] })

    const { data: claimed, error } = await admin.rpc('claim_removals', { p_limit: 50 })
    expect(error).toBeNull()
    const mine = (claimed ?? []).filter((c) => [ok, retry, failed].some((s) => s.targetIds[0] === c.id))
    expect(mine).toHaveLength(3)
    expect(mine.every((c) => c.removal_attempts === 1)).toBe(true)

    await admin.rpc('finish_removal', { p_target_id: ok.targetIds[0], p_outcome: 'removed' })
    await admin.rpc('finish_removal', { p_target_id: retry.targetIds[0], p_outcome: 'retry', p_error: 'Meta tardó', p_retry_sec: 600 })
    await admin.rpc('finish_removal', { p_target_id: failed.targetIds[0], p_outcome: 'failed', p_error: 'No se pudo eliminar de Facebook: x' })

    expect((await targetRow(ok.targetIds[0])).removed_mode).toBe('api')
    expect((await postRow(ok.postId)).deleted_at).not.toBeNull()
    expect((await targetRow(retry.targetIds[0])).status).toBe('removing')
    const f = await targetRow(failed.targetIds[0])
    expect([f.status, f.last_error]).toEqual(['published', 'No se pudo eliminar de Facebook: x'])
    // El reintento no se vuelve a tomar antes de su hora.
    const { data: again } = await admin.rpc('claim_removals', { p_limit: 50 })
    expect((again ?? []).some((c) => c.id === retry.targetIds[0])).toBe(false)
  })

  it('el equipo no puede llamar las funciones del worker', async () => {
    expect((await member.rpc('claim_removals', { p_limit: 1 })).error).not.toBeNull()
  })

  it('purge_trash borra lo viejo y deja las estadísticas', async () => {
    const { brandId, postId, targetIds } = await setup([{ network: 'tiktok', status: 'published' }])
    const t = await targetRow(targetIds[0])
    await admin.from('post_stats').insert({ social_account_id: t.social_account_id, brand_id: brandId, external_post_id: t.external_id!, published_at: new Date().toISOString() })
    await member.rpc('mark_target_removed_manual', { p_target_id: targetIds[0] })
    await admin.from('posts').update({ deleted_at: new Date(Date.now() - 31 * 86400_000).toISOString() }).eq('id', postId)
    const { data: purged, error } = await admin.rpc('purge_trash', { p_days: 30 })
    expect(error).toBeNull()
    expect(purged).toBeGreaterThanOrEqual(1)
    expect((await admin.from('posts').select('id').eq('id', postId)).data).toEqual([])
    expect((await admin.from('post_stats').select('id').eq('external_post_id', t.external_id!)).data).toHaveLength(1)
  })
})
