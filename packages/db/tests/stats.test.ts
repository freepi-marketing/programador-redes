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
  const post = { ...ids, external_post_id: 'p1', published_at: new Date().toISOString(), views: 10, likes: null, retention: [{ sec: 0, share: 1 }] }
  const day = { ...ids, day: '2026-11-01', followers: 100, views: null }
  const a = await admin.from('post_stats').insert(post)
  const b = await admin.from('account_stats_daily').insert(day)
  expect(a.error).toBeNull()
  expect(b.error).toBeNull()
  return { ...ids, post, day }
}

describe('estadísticas', () => {
  it('el equipo lee y conserva null y la curva', async () => {
    const { social_account_id } = await setup()
    const posts = await member.from('post_stats').select('views, likes, retention').eq('social_account_id', social_account_id)
    expect(posts.data).toEqual([{ views: 10, likes: null, retention: [{ sec: 0, share: 1 }] }])
    const days = await member.from('account_stats_daily').select('followers, views').eq('social_account_id', social_account_id)
    expect(days.data).toEqual([{ followers: 100, views: null }])
  })

  it('el equipo no escribe', async () => {
    const { social_account_id, brand_id, post, day } = await setup()
    expect((await member.from('post_stats').insert({ ...post, external_post_id: 'otro' })).error).not.toBeNull()
    expect((await member.from('post_stats').update({ views: 1 }).eq('social_account_id', social_account_id)).error).not.toBeNull()
    expect((await member.from('post_stats').delete().eq('social_account_id', social_account_id)).error).not.toBeNull()
    expect((await member.from('account_stats_daily').insert({ ...day, day: '2026-11-02' })).error).not.toBeNull()
    expect((await member.from('account_stats_daily').update({ followers: 1 }).eq('brand_id', brand_id)).error).not.toBeNull()
    expect((await member.from('account_stats_daily').delete().eq('brand_id', brand_id)).error).not.toBeNull()
  })

  it('quien no es del equipo no lee', async () => {
    const { social_account_id } = await setup()
    expect((await outsider.from('post_stats').select('id').eq('social_account_id', social_account_id)).data).toEqual([])
    expect((await outsider.from('account_stats_daily').select('day').eq('social_account_id', social_account_id)).data).toEqual([])
  })

  it('el equipo ve el estado en social_accounts pero no lo cambia', async () => {
    const { social_account_id } = await setup()
    await admin.from('social_accounts').update({ stats_error: 'sin permiso' }).eq('id', social_account_id)
    await member.from('social_accounts').update({ stats_error: 'hackeado', stats_synced_at: new Date().toISOString() }).eq('id', social_account_id)
    const { data } = await member.from('social_accounts').select('stats_error, stats_synced_at').eq('id', social_account_id).single()
    expect(data).toEqual({ stats_error: 'sin permiso', stats_synced_at: null })
  })

  it('una fila no puede apuntar a una cuenta de otra marca', async () => {
    const one = await setup()
    const other = await setup()
    const { error } = await admin.from('post_stats').insert({ ...one.post, external_post_id: 'cruzado', brand_id: other.brand_id })
    expect(error).not.toBeNull()
  })

  it('la misma publicación de la cuenta no se repite', async () => {
    const { post } = await setup()
    expect((await admin.from('post_stats').insert(post)).error).not.toBeNull()
    const { error } = await admin.from('post_stats').upsert({ ...post, views: 20 }, { onConflict: 'social_account_id,external_post_id' })
    expect(error).toBeNull()
  })

  it('al borrar la cuenta se borran sus filas', async () => {
    const { social_account_id } = await setup()
    await admin.from('social_accounts').delete().eq('id', social_account_id)
    expect((await admin.from('post_stats').select('id').eq('social_account_id', social_account_id)).data).toEqual([])
    expect((await admin.from('account_stats_daily').select('day').eq('social_account_id', social_account_id)).data).toEqual([])
  })
})
