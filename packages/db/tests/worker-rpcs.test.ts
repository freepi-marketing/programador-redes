import { describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { admin, signedInClient } from './helpers'

async function targetWith(fields: { status: 'scheduled' | 'pending_approval'; nextAttemptAt?: string | null; attempts?: number; postScheduledAt?: string }) {
  const { data: brand } = await admin.from('brands').insert({ name: `Prueba ${randomUUID().slice(0, 8)}` }).select('id').single()
  const { data: account } = await admin
    .from('social_accounts')
    .insert({ brand_id: brand!.id, network: 'instagram', external_id: randomUUID(), display_name: '@prueba' })
    .select('id')
    .single()
  const { data: post } = await admin
    .from('posts')
    .insert({ brand_id: brand!.id, scheduled_at: fields.postScheduledAt ?? new Date().toISOString() })
    .select('id')
    .single()
  const { data: target, error } = await admin
    .from('post_targets')
    .insert({
      post_id: post!.id, brand_id: brand!.id, social_account_id: account!.id, format: 'post',
      status: fields.status, next_attempt_at: fields.nextAttemptAt ?? null, attempts: fields.attempts ?? 0,
    })
    .select('id')
    .single()
  if (error) throw error
  return { brandId: brand!.id, targetId: target!.id }
}

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString()

describe('RPCs del worker', () => {
  it('dos workers nunca reclaman el mismo destino', async () => {
    const { targetId } = await targetWith({ status: 'scheduled', nextAttemptAt: minutesAgo(1) })
    const [a, b] = await Promise.all([
      admin.rpc('claim_due_targets', { p_limit: 100 }),
      admin.rpc('claim_due_targets', { p_limit: 100 }),
    ])
    const claimed = [...(a.data ?? []), ...(b.data ?? [])].filter((t) => t.id === targetId)
    expect(claimed).toHaveLength(1)
    expect(claimed[0].status).toBe('publishing')
    expect(new Date(claimed[0].next_attempt_at!).getTime()).toBeGreaterThan(Date.now())
  })

  it('vence lo programado con más de 2 h de atraso', async () => {
    const { targetId } = await targetWith({ status: 'scheduled', nextAttemptAt: minutesAgo(180) })
    const { data } = await admin.rpc('expire_overdue_targets', {})
    const row = data!.find((t) => t.id === targetId)
    expect(row?.status).toBe('expired')
    expect(row?.last_error).toBe('No se publicó a tiempo (más de 2 h de atraso).')
  })

  it('no vence un reintento atrasado', async () => {
    const { targetId } = await targetWith({ status: 'scheduled', nextAttemptAt: minutesAgo(180), attempts: 2 })
    const { data } = await admin.rpc('expire_overdue_targets', {})
    expect(data!.some((t) => t.id === targetId)).toBe(false)
  })

  it('vence lo que no se aprobó antes de su hora', async () => {
    const { targetId } = await targetWith({ status: 'pending_approval', postScheduledAt: minutesAgo(5) })
    const { data } = await admin.rpc('expire_overdue_targets', {})
    expect(data!.find((t) => t.id === targetId)?.last_error).toBe('No se aprobó antes de la hora programada.')
  })

  it('reclama medios por medir sin duplicar', async () => {
    const { brandId } = await targetWith({ status: 'scheduled', nextAttemptAt: null })
    const { data: media } = await admin
      .from('media_assets')
      .insert({
        brand_id: brandId, storage_path: `${brandId}/${randomUUID()}/a.jpg`, kind: 'image',
        mime: 'image/jpeg', size_bytes: 1, uploaded_at: new Date().toISOString(),
      })
      .select('id')
      .single()
    const [a, b] = await Promise.all([
      admin.rpc('claim_media_to_probe', { p_limit: 100 }),
      admin.rpc('claim_media_to_probe', { p_limit: 100 }),
    ])
    const claimed = [...(a.data ?? []), ...(b.data ?? [])].filter((m) => m.id === media!.id)
    expect(claimed).toHaveLength(1)
  })

  it('el equipo no puede llamar las funciones del worker', async () => {
    const member = await signedInClient({ allowed: true })
    expect((await member.rpc('claim_due_targets', { p_limit: 1 })).error).not.toBeNull()
    expect((await member.rpc('claim_media_to_probe', { p_limit: 1 })).error).not.toBeNull()
  })
})
