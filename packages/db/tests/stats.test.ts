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

  it('un upsert parcial del día conserva las columnas que no trae', async () => {
    const { social_account_id, brand_id, day } = await setup()
    const onConflict = 'social_account_id,day'
    expect((await admin.from('account_stats_daily').upsert({ social_account_id, brand_id, day: day.day, views: 5 }, { onConflict })).error).toBeNull()
    const { data } = await admin.from('account_stats_daily').select('followers, views').eq('social_account_id', social_account_id).single()
    expect(data).toEqual({ followers: 100, views: 5 })
  })

  it('acepta la fecha de Meta y el filtro de cuentas atrasadas del worker', async () => {
    const { social_account_id, brand_id, post } = await setup()
    const { error } = await admin.from('post_stats').insert({ ...post, external_post_id: 'fecha', published_at: '2026-10-01T12:00:00+0000', completion_rate: 0.25 })
    expect(error).toBeNull()
    const staleBefore = '2026-11-01T12:00:00.000Z'
    const select = () => admin
      .from('social_accounts')
      .select('id, brands(timezone)')
      .eq('brand_id', brand_id)
      .or(`stats_synced_at.is.null,stats_synced_at.lt.${staleBefore}`)
      .order('stats_synced_at', { ascending: true, nullsFirst: true })
    expect((await select()).data).toEqual([{ id: social_account_id, brands: { timezone: 'America/Mexico_City' } }])
    await admin.from('social_accounts').update({ stats_synced_at: '2026-11-01T13:00:00.000Z' }).eq('id', social_account_id)
    expect((await select()).data).toEqual([])
  })

  it('el dato tardío reemplaza al anterior y sin columna no se borra', async () => {
    const { social_account_id, brand_id } = await setup()
    const onConflict = 'social_account_id,day'
    const day = '2026-10-30'
    await admin.from('account_stats_daily').upsert({ social_account_id, brand_id, day, views: 5, reach: 3 }, { onConflict })
    await admin.from('account_stats_daily').upsert({ social_account_id, brand_id, day, views: 9 }, { onConflict })
    const { data } = await admin.from('account_stats_daily').select('views, reach').eq('social_account_id', social_account_id).eq('day', day).single()
    expect(data).toEqual({ views: 9, reach: 3 })
  })
})
