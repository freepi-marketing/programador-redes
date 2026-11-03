import { beforeEach, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { admin, signedInClient } from './helpers'

const prepare = async () => {
  const { data, error } = await admin.rpc('telegram_prepare')
  expect(error).toBeNull()
  return data
}

async function account(extra: Record<string, unknown> = {}, external = randomUUID()) {
  const { data: brand } = await admin.from('brands').insert({ name: `Prueba T ${randomUUID().slice(0, 8)}` }).select('id, name').single()
  const { data, error } = await admin
    .from('social_accounts')
    .insert({ brand_id: brand!.id, network: 'tiktok', external_id: external, display_name: '@t', stats_synced_at: new Date().toISOString(), ...extra })
    .select('id, brand_id, external_id')
    .single()
  expect(error).toBeNull()
  return { ...data!, brandName: brand!.name }
}

async function target(acc: { id: string; brand_id: string }, status: string, extra: Record<string, unknown> = {}) {
  const { data: post, error: postError } = await admin.from('posts').insert({ brand_id: acc.brand_id }).select('id').single()
  expect(postError).toBeNull()
  const { data, error } = await admin.from('post_targets').insert({ post_id: post!.id, brand_id: acc.brand_id, social_account_id: acc.id, format: 'post', status, ...extra } as never).select('id').single()
  expect(error).toBeNull()
  return data!.id
}

const stat = async (acc: { id: string; brand_id: string }, postId: string, views: number | null) => {
  const { error } = await admin.from('post_stats').upsert(
    { social_account_id: acc.id, brand_id: acc.brand_id, external_post_id: postId, published_at: new Date().toISOString(), views },
    { onConflict: 'social_account_id,external_post_id' },
  )
  expect(error).toBeNull()
}

const comment = async (acc: { id: string; brand_id: string }, extra: Record<string, unknown> = {}) => {
  const { data, error } = await admin
    .from('post_comments')
    .insert({ social_account_id: acc.id, brand_id: acc.brand_id, external_comment_id: randomUUID(), external_post_id: 'p', author_name: 'ana', text: 'Hola', commented_at: new Date().toISOString(), ...extra })
    .select('id')
    .single()
  expect(error).toBeNull()
  return data!.id
}

const pendingTargets = async (id: string) => (await admin.from('telegram_pending_targets').select('*').eq('entity', id)).data!
const pendingMilestones = async (external: string) => (await admin.from('telegram_pending_milestones').select('*').eq('external_id', external)).data!
const pendingComments = async (external: string) => (await admin.from('telegram_pending_comments').select('*').eq('external_id', external)).data!
const pendingReconnects = async (external: string) => (await admin.from('telegram_pending_reconnects').select('*').eq('external_id', external)).data!
const claim = async (kind: string, entity: string | null, threshold = 0) => {
  const { error } = await admin.from('notifications_sent').insert({ kind, entity: entity!, threshold })
  expect(error).toBeNull()
}
const activated = () => admin.from('notifications_sent').delete().eq('kind', 'activated').eq('entity', 'telegram')

beforeEach(async () => {
  await prepare() // deja la base activada; cada prueba crea sus propias filas después
})

describe('primera activación', () => {
  it('registra lo existente sin dejar pendientes y solo la primera vez dice que es la primera', async () => {
    const acc = await account()
    const published = await target(acc, 'published')
    const failed = await target(acc, 'failed', { last_error: 'x' })
    await stat(acc, 'p1', 5000)
    const old = await comment(acc)
    const down = await account({ status: 'needs_reconnect' })

    await activated()
    expect(await prepare()).toBe(true)
    expect(await pendingTargets(published)).toEqual([])
    expect(await pendingTargets(failed)).toEqual([])
    expect(await pendingMilestones(acc.external_id)).toEqual([])
    expect(await pendingComments(acc.external_id)).toEqual([])
    expect(await pendingReconnects(down.external_id)).toEqual([])
    expect((await admin.from('post_comments').select('notified_at').eq('id', old).single()).data!.notified_at).not.toBeNull()
    expect(await prepare()).toBe(false)
  })
})

describe('pendientes', () => {
  it('cada estado de target da su aviso; lo demás no', async () => {
    const acc = await account()
    const ids = {
      published: await target(acc, 'published', { permalink: 'https://x/1' }),
      failed: await target(acc, 'failed', { last_error: 'falló' }),
      needs_review: await target(acc, 'needs_review', { last_error: 'duda' }),
      scheduled: await target(acc, 'draft'),
    }
    expect((await pendingTargets(ids.published))[0]).toMatchObject({ kind: 'target_published', permalink: 'https://x/1', brand: acc.brandName, network: 'tiktok', account: '@t' })
    expect((await pendingTargets(ids.failed))[0]).toMatchObject({ kind: 'target_failed', last_error: 'falló' })
    expect((await pendingTargets(ids.needs_review))[0]).toMatchObject({ kind: 'target_review', last_error: 'duda' })
    expect(await pendingTargets(ids.scheduled)).toEqual([])
    await claim('target_published', ids.published)
    expect(await pendingTargets(ids.published)).toEqual([])
  })

  it('una publicación de más de 30 días cuyas métricas llegan tarde no avisa', async () => {
    const acc = await account()
    await prepare()
    await stat(acc, 'vieja', 7000)
    await admin.from('post_stats').update({ published_at: new Date(Date.now() - 31 * 86_400_000).toISOString() }).eq('social_account_id', acc.id).eq('external_post_id', 'vieja')
    expect(await pendingMilestones(acc.external_id)).toEqual([])
  })

  it('solo el hito más alto; uno ya avisado no se repite aunque las vistas bajen', async () => {
    const acc = await account()
    await prepare()
    await stat(acc, 'p1', 99)
    expect(await pendingMilestones(acc.external_id)).toEqual([])
    await stat(acc, 'p1', 7000)
    const [row] = await pendingMilestones(acc.external_id)
    expect(row).toMatchObject({ threshold: 5000, views: 7000 })
    await claim('milestone', row!.entity, 5000)
    expect(await pendingMilestones(acc.external_id)).toEqual([])
    await stat(acc, 'p1', 4000)
    expect(await pendingMilestones(acc.external_id)).toEqual([])
    await stat(acc, 'p1', 150000)
    expect((await pendingMilestones(acc.external_id))[0]).toMatchObject({ threshold: 100000 })
  })

  it('un TikTok en dos marcas avisa una vez y nombra a las dos', async () => {
    const shared = randomUUID()
    const one = await account({}, shared)
    const two = await account({}, shared)
    await prepare()
    await stat(one, 'p1', 600)
    await stat(two, 'p1', 600)
    await comment(one, { external_comment_id: 'c1' })
    await comment(two, { external_comment_id: 'c1' })
    await admin.from('social_accounts').update({ status: 'needs_reconnect' }).in('id', [one.id, two.id])
    const milestones = await pendingMilestones(shared)
    expect(milestones).toHaveLength(1)
    expect(milestones[0]!.brand).toContain(one.brandName)
    expect(milestones[0]!.brand).toContain(two.brandName)
    expect(await pendingComments(shared)).toHaveLength(1)
    expect(await pendingReconnects(shared)).toHaveLength(1)
  })

  it('no avisa comentarios propios ni ya avisados', async () => {
    const acc = await account()
    await comment(acc, { is_own: true })
    await comment(acc, { notified_at: new Date().toISOString() })
    expect(await pendingComments(acc.external_id)).toEqual([])
    const id = await comment(acc, { text: 'nuevo' })
    const [row] = await pendingComments(acc.external_id)
    expect(row).toMatchObject({ id, text: 'nuevo', author_name: 'ana' })
    await claim('comment', row!.entity)
    expect(await pendingComments(acc.external_id)).toEqual([])
  })
})

describe('cuenta recién conectada', () => {
  it('su historial no avisa; lo que crece después sí', async () => {
    const acc = await account({ stats_synced_at: null })
    await prepare()
    await admin.from('social_accounts').update({ stats_synced_at: new Date().toISOString() }).eq('id', acc.id)
    await stat(acc, 'vieja', 800)
    expect(await pendingMilestones(acc.external_id)).toEqual([])
    await prepare()
    expect(await pendingMilestones(acc.external_id)).toEqual([])
    await stat(acc, 'vieja', 1200)
    expect((await pendingMilestones(acc.external_id))[0]).toMatchObject({ threshold: 1000 })
  })

  it('una primera lectura fallida no cuenta: el historial llega con la siguiente', async () => {
    const acc = await account({ stats_error: 'Meta falló' })
    await prepare()
    await admin.from('social_accounts').update({ stats_error: null }).eq('id', acc.id)
    await stat(acc, 'vieja', 800)
    await prepare()
    expect(await pendingMilestones(acc.external_id)).toEqual([])
  })
})

describe('base de hitos con lectura parcial', () => {
  it('con avisos no se fija: lo que traiga la lectura limpia entra callado', async () => {
    const acc = await account({ stats_error: 'Meta rechazó una métrica' })
    await stat(acc, 'parcial', 800)
    await prepare()
    await admin.from('social_accounts').update({ stats_error: null }).eq('id', acc.id)
    await stat(acc, 'faltaba', 1200)
    await prepare()
    expect(await pendingMilestones(acc.external_id)).toEqual([])
    await stat(acc, 'nueva', 5000)
    expect((await pendingMilestones(acc.external_id)).map((m) => m.threshold)).toEqual([5000])
  })
})

describe('rearmar', () => {
  it('un target que se reintenta y vuelve a fallar avisa otra vez', async () => {
    const acc = await account()
    const id = await target(acc, 'failed', { last_error: 'x' })
    await claim('target_failed', id)
    await prepare()
    expect(await pendingTargets(id)).toEqual([])
    await admin.from('post_targets').update({ status: 'scheduled' } as never).eq('id', id)
    await prepare()
    await admin.from('post_targets').update({ status: 'failed' } as never).eq('id', id)
    expect(await pendingTargets(id)).toHaveLength(1)
  })

  it('una cuenta reconectada que vuelve a caer avisa otra vez; mientras siga caída, no', async () => {
    const acc = await account({ status: 'needs_reconnect' })
    const [row] = await pendingReconnects(acc.external_id)
    await claim('needs_reconnect', row!.entity)
    await prepare()
    expect(await pendingReconnects(acc.external_id)).toEqual([])
    await admin.from('social_accounts').update({ status: 'active' }).eq('id', acc.id)
    await prepare()
    await admin.from('social_accounts').update({ status: 'needs_reconnect' }).eq('id', acc.id)
    expect(await pendingReconnects(acc.external_id)).toHaveLength(1)
  })
})

describe('permisos y llave', () => {
  it('la llave es única: insertar dos veces solo devuelve la primera', async () => {
    const entity = randomUUID()
    const row = { kind: 'comment', entity, threshold: 0 }
    const first = await admin.from('notifications_sent').upsert(row, { onConflict: 'kind,entity,threshold', ignoreDuplicates: true }).select('entity')
    const second = await admin.from('notifications_sent').upsert(row, { onConflict: 'kind,entity,threshold', ignoreDuplicates: true }).select('entity')
    expect(first.data).toHaveLength(1)
    expect(second.data).toEqual([])
  })

  it('el equipo no ve ni ejecuta nada de esto', async () => {
    const member = await signedInClient({ allowed: true })
    expect((await member.from('notifications_sent').select('kind')).error).not.toBeNull()
    expect((await member.from('telegram_pending_comments').select('id')).error).not.toBeNull()
    expect((await member.rpc('telegram_prepare')).error).not.toBeNull()
  })
})

describe('mensaje para el equipo', () => {
  const pendingShare = async (id: string) => (await admin.from('telegram_pending_team_shares').select('*').eq('entity', id)).data!

  async function post(share = true) {
    const { data: brand } = await admin.from('brands').insert({ name: `Prueba E ${randomUUID().slice(0, 8)}`, team_share: share }).select('id, name').single()
    const { data: acc } = await admin.from('social_accounts').insert({ brand_id: brand!.id, network: 'instagram', external_id: randomUUID(), display_name: '@e' }).select('id').single()
    const { data: fb } = await admin.from('social_accounts').insert({ brand_id: brand!.id, network: 'facebook', external_id: randomUUID(), display_name: '@e' }).select('id').single()
    const { data: p } = await admin.from('posts').insert({ brand_id: brand!.id }).select('id').single()
    const add = async (account: string, status: string, permalink: string | null) => {
      const { error } = await admin.from('post_targets').insert({ post_id: p!.id, brand_id: brand!.id, social_account_id: account, format: 'post', status, permalink } as never)
      expect(error).toBeNull()
    }
    return { id: p!.id, instagram: acc!.id, facebook: fb!.id, add }
  }

  it('espera a que terminen todas las redes y junta los links', async () => {
    const p = await post()
    await p.add(p.instagram, 'published', 'https://ig/1')
    await p.add(p.facebook, 'scheduled', null)
    expect(await pendingShare(p.id)).toHaveLength(0)
    await admin.from('post_targets').update({ status: 'published', permalink: 'https://fb/1' } as never).eq('post_id', p.id).eq('social_account_id', p.facebook)
    const [row] = await pendingShare(p.id)
    expect(row!.links).toEqual([{ network: 'instagram', permalink: 'https://ig/1' }, { network: 'facebook', permalink: 'https://fb/1' }])
  })

  it('sale con los links que hay si una red falla, y sin links no sale', async () => {
    const p = await post()
    await p.add(p.instagram, 'failed', null)
    expect(await pendingShare(p.id)).toHaveLength(0)
    await p.add(p.facebook, 'published', 'https://fb/1')
    const [row] = await pendingShare(p.id)
    expect(row!.links).toEqual([{ network: 'facebook', permalink: 'https://fb/1' }])
  })

  it('ignora marcas sin mensaje y lo ya enviado', async () => {
    const off = await post(false)
    await off.add(off.instagram, 'published', 'https://ig/1')
    expect(await pendingShare(off.id)).toHaveLength(0)
    const on = await post()
    await on.add(on.instagram, 'published', 'https://ig/2')
    await claim('team_share', on.id)
    expect(await pendingShare(on.id)).toHaveLength(0)
  })
})
