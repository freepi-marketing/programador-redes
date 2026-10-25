import { beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../src/types'
import { admin, signedInClient } from './helpers'

let member: SupabaseClient<Database>
let actor: string
beforeAll(async () => {
  member = await signedInClient({ allowed: true })
  actor = (await member.auth.getUser()).data.user!.id
})

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
const inOneHour = () => new Date(Date.now() + 3600_000).toISOString()

type TargetFields = Database['public']['Tables']['post_targets']['Update']

async function brandWithAccount() {
  const { data: brand } = await admin.from('brands').insert({ name: `Prueba ${randomUUID().slice(0, 8)}` }).select('id').single()
  const { data: account } = await admin
    .from('social_accounts')
    .insert({ brand_id: brand!.id, network: 'facebook', external_id: randomUUID(), display_name: 'cuenta' })
    .select('id')
    .single()
  return { brandId: brand!.id, accountId: account!.id }
}

async function addTarget(brandId: string, accountId: string, fields: TargetFields, postScheduledAt = inOneHour()) {
  const { data: post } = await admin
    .from('posts')
    .insert({ brand_id: brandId, scheduled_at: postScheduledAt, base_caption: 'hola' })
    .select('id')
    .single()
  const { data: target, error } = await admin
    .from('post_targets')
    .insert({ post_id: post!.id, brand_id: brandId, social_account_id: accountId, format: 'post' })
    .select('id')
    .single()
  if (error) throw error
  const upd = await admin.from('post_targets').update(fields).eq('id', target!.id)
  if (upd.error) throw upd.error
  return { postId: post!.id, targetId: target!.id }
}

async function target(fields: TargetFields, postScheduledAt?: string) {
  const { brandId, accountId } = await brandWithAccount()
  return addTarget(brandId, accountId, fields, postScheduledAt)
}

async function row(targetId: string) {
  const { data, error } = await admin.from('post_targets').select('*').eq('id', targetId).single()
  if (error) throw error
  return data
}

const now = () => new Date().toISOString()

describe('destinos comprometidos', () => {
  it('no se puede desprogramar un post con un destino comprometido', async () => {
    const { postId, targetId } = await target({ status: 'failed', committed_at: now() })
    const { error } = await admin.rpc('unschedule_post_as', { p_post_id: postId, p_actor: actor })
    expect(error?.message).toContain('post_committed')
    expect((await row(targetId)).status).toBe('failed')
  })

  it('no se puede desprogramar un post con un destino de Instagram comprometido (media_publish pendiente)', async () => {
    const { data: brand } = await admin.from('brands').insert({ name: `Prueba ${randomUUID().slice(0, 8)}` }).select('id').single()
    const { data: account } = await admin
      .from('social_accounts')
      .insert({ brand_id: brand!.id, network: 'instagram', external_id: randomUUID(), display_name: 'ig' })
      .select('id')
      .single()
    const { postId, targetId } = await addTarget(brand!.id, account!.id, {
      status: 'scheduled', next_attempt_at: inOneHour(), committed_at: now(),
      checkpoint: { step: 'committing', containerId: 'C1' },
    })
    const { error } = await admin.rpc('unschedule_post_as', { p_post_id: postId, p_actor: actor })
    expect(error?.message).toContain('post_committed')
    expect((await row(targetId)).status).toBe('scheduled')
  })

  it('un destino comprometido ya publicado no impide desprogramar', async () => {
    const { postId } = await target({ status: 'published', committed_at: now() })
    expect((await admin.rpc('unschedule_post_as', { p_post_id: postId, p_actor: actor })).error).toBeNull()
  })

  it('no se puede reintentar un destino comprometido', async () => {
    const { targetId } = await target({ status: 'failed', committed_at: now() })
    const { error } = await admin.rpc('retry_target_as', { p_target_id: targetId, p_actor: actor })
    expect(error?.message).toContain('target_committed')
    expect((await row(targetId)).status).toBe('failed')
  })

  it('expire_overdue_targets no vence un destino comprometido y atrasado', async () => {
    const { targetId } = await target(
      { status: 'scheduled', next_attempt_at: minutesAgo(180), committed_at: minutesAgo(170) },
      minutesAgo(180),
    )
    const { data } = await admin.rpc('expire_overdue_targets', {})
    expect(data!.some((t) => t.id === targetId)).toBe(false)
    expect((await row(targetId)).status).toBe('scheduled')
  })

  it('el veneno de reclamos manda a revisar lo comprometido y a fallido lo que no', async () => {
    const poisoned = { status: 'publishing' as const, next_attempt_at: minutesAgo(1), claim_count: 10, lease_token: randomUUID() }
    const committed = await target({ ...poisoned, committed_at: minutesAgo(5), checkpoint: { step: 'committing' } })
    const plain = await target(poisoned)
    const { error } = await admin.rpc('claim_due_targets', { p_limit: 0 })
    expect(error).toBeNull()

    const c = await row(committed.targetId)
    expect(c.status).toBe('needs_review')
    expect(c.last_error).toBe('El publicador se detuvo varias veces después de publicar; revisa si salió.')
    expect(c.checkpoint).toEqual({ step: 'committing' })
    expect(c.lease_token).toBeNull()

    const p = await row(plain.targetId)
    expect(p.status).toBe('failed')
    expect(p.last_error).toBe('El publicador se detuvo demasiadas veces con esta publicación.')
  })

  it('pause_account no pausa destinos comprometidos', async () => {
    const { brandId, accountId } = await brandWithAccount()
    const lease = randomUUID()
    const held = await addTarget(brandId, accountId, { status: 'publishing', lease_token: lease })
    const committed = await addTarget(brandId, accountId, { status: 'scheduled', next_attempt_at: inOneHour(), committed_at: now() })
    const plain = await addTarget(brandId, accountId, { status: 'scheduled', next_attempt_at: inOneHour() })

    const { error } = await admin.rpc('pause_account', {
      p_account_id: accountId, p_target_id: held.targetId, p_lease_token: lease, p_message: 'Token vencido',
    })
    expect(error).toBeNull()
    expect((await row(held.targetId)).status).toBe('paused')
    expect((await row(committed.targetId)).status).toBe('scheduled')
    expect((await row(plain.targetId)).status).toBe('paused')
  })

  it('programar limpia committed_at', async () => {
    const { postId, targetId } = await target({ status: 'draft', committed_at: now() })
    expect((await admin.rpc('schedule_post_as', { p_post_id: postId, p_actor: actor })).error).toBeNull()
    const r = await row(targetId)
    expect(r.status).toBe('scheduled')
    expect(r.committed_at).toBeNull()
  })
})

describe('revisar', () => {
  const review = () => ({
    status: 'needs_review' as const, committed_at: minutesAgo(5), checkpoint: { step: 'committing' },
    lease_token: randomUUID(), last_error: 'No sabemos si salió.',
  })

  it('"sí salió" lo marca publicado', async () => {
    const { targetId } = await target(review())
    const { error } = await member.rpc('resolve_review', {
      p_target_id: targetId, p_published: true, p_permalink: 'https://facebook.com/123',
    })
    expect(error).toBeNull()
    const r = await row(targetId)
    expect(r.status).toBe('published')
    expect(r.permalink).toBe('https://facebook.com/123')
    expect(r.published_at).not.toBeNull()
    expect(r.lease_token).toBeNull()
  })

  it('"sí salió" limpia el último error', async () => {
    const { targetId } = await target({ ...review(), last_error: 'Error viejo' })
    expect((await member.rpc('resolve_review', { p_target_id: targetId, p_published: true })).error).toBeNull()
    const r = await row(targetId)
    expect(r.status).toBe('published')
    expect(r.last_error).toBeNull()
  })

  it('"sí salió" sin permalink ni id conserva los que había', async () => {
    const { targetId } = await target({ ...review(), permalink: 'https://facebook.com/viejo', external_id: 'VIEJO' })
    expect((await admin.rpc('resolve_review_as', { p_target_id: targetId, p_actor: actor, p_published: true })).error).toBeNull()
    const r = await row(targetId)
    expect(r.permalink).toBe('https://facebook.com/viejo')
    expect(r.external_id).toBe('VIEJO')
  })

  it('"sí salió" guarda el id externo que da la persona', async () => {
    const { targetId } = await target({ ...review(), external_id: 'VIEJO' })
    const { error } = await member.rpc('resolve_review', { p_target_id: targetId, p_published: true, p_external_id: '111_42' })
    expect(error).toBeNull()
    const r = await row(targetId)
    expect(r.status).toBe('published')
    expect(r.external_id).toBe('111_42')
  })

  it('"no salió" lo deja fallido y se puede reintentar', async () => {
    const { targetId } = await target(review())
    const { error } = await admin.rpc('resolve_review_as', { p_target_id: targetId, p_actor: actor, p_published: false })
    expect(error).toBeNull()
    const r = await row(targetId)
    expect(r.status).toBe('failed')
    expect(r.committed_at).toBeNull()
    expect(r.checkpoint).toBeNull()
    expect(r.last_error).toBe('Se confirmó que no se publicó; puedes reintentar.')
    expect((await admin.rpc('retry_target_as', { p_target_id: targetId, p_actor: actor })).error).toBeNull()
  })

  it('solo resuelve destinos en revisión', async () => {
    const { targetId } = await target({ status: 'failed' })
    const { error } = await admin.rpc('resolve_review_as', { p_target_id: targetId, p_actor: actor, p_published: true })
    expect(error?.message).toContain('target_not_in_review')
  })

  it('exige un miembro del equipo', async () => {
    const { targetId } = await target(review())
    const { error } = await admin.rpc('resolve_review_as', { p_target_id: targetId, p_actor: randomUUID(), p_published: true })
    expect(error?.message).toContain('not_team_member')
    const outsider = await signedInClient({ allowed: false })
    const res = await outsider.rpc('resolve_review', { p_target_id: targetId, p_published: true })
    expect(res.error?.message).toContain('not_team_member')
    expect((await row(targetId)).status).toBe('needs_review')
  })

  it('resolve_review_as es solo para el servidor', async () => {
    const { targetId } = await target(review())
    const { error } = await member.rpc('resolve_review_as', { p_target_id: targetId, p_actor: actor, p_published: true })
    expect(error).not.toBeNull()
    expect((await row(targetId)).status).toBe('needs_review')
  })

  it('un destino en revisión no es editable', async () => {
    const { postId } = await target(review())
    const { error } = await member.from('posts').update({ base_caption: 'nuevo' }).eq('id', postId)
    expect(error?.message).toContain('post_not_editable')
  })
})
