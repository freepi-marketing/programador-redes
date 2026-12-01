import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { admin, cleanupUsers, createTestUser, oauthToken, tokenClient, tokenUserId } from './int-helpers'

let token: string
let other: string
let brandId: string
let accountId: string
let mediaId: string
const FUTURE = '2030-06-01T16:00:00.000Z'

beforeAll(async () => {
  token = await oauthToken(await createTestUser(true))
  other = await oauthToken(await createTestUser(true))
  const { data: brand, error } = await admin.from('brands').insert({ name: `Confirmar ${randomUUID().slice(0, 8)}` }).select('id').single()
  if (error) throw error
  brandId = brand.id
  const { data: account, error: accErr } = await admin.from('social_accounts')
    .insert({ brand_id: brandId, network: 'instagram', external_id: randomUUID(), display_name: '@confirmar' })
    .select('id').single()
  if (accErr) throw accErr
  accountId = account.id
  const { data: media, error: mediaErr } = await admin.from('media_assets').insert({
    brand_id: brandId, storage_path: `${brandId}/m1/foto.jpg`, kind: 'image', mime: 'image/jpeg', size_bytes: 1000,
    uploaded_at: new Date().toISOString(), probed_at: new Date().toISOString(), publish_mime: 'image/jpeg', publish_size_bytes: 1000, width: 1080, height: 1350,
    // Sin publish_path la base lo considera "todavía procesándose" (assert_post_publishable → media_not_ready).
    publish_path: `${brandId}/m1/publish.jpg`,
  }).select('id').single()
  if (mediaErr) throw mediaErr
  mediaId = media.id
})

afterAll(async () => {
  await admin.from('brands').delete().eq('id', brandId)
  await cleanupUsers()
})

/** Borrador de Claude con una red y un archivo, fecha tentativa en el futuro. */
async function draft(): Promise<string> {
  const { data, error } = await tokenClient(token).rpc('save_claude_draft', {
    p_brand_id: brandId, p_base_caption: 'Prueba', p_scheduled_at: FUTURE,
    p_targets: [{ social_account_id: accountId, format: 'post', caption_override: '', options: {}, media_ids: [mediaId] }],
  })
  if (error) throw error
  return data as string
}

async function fingerprint(postId: string, who = token): Promise<string> {
  const { data, error } = await tokenClient(who).rpc('read_post_fingerprint', { p_post_id: postId })
  if (error) throw error
  return data as string
}

async function prepare(action: string, postId: string, at?: string, who = token): Promise<string> {
  const { data, error } = await tokenClient(who).rpc('prepare_confirmation', {
    p_action: action, p_post_id: postId, p_expected_fingerprint: await fingerprint(postId, who), p_scheduled_at: at,
  })
  if (error) throw error
  return data as string
}

const confirm = (id: string, who = token) => tokenClient(who).rpc('confirm_action', { p_confirmation_id: id })

async function statuses(postId: string) {
  const { data } = await admin.from('post_targets').select('status').eq('post_id', postId)
  return data?.map((t) => t.status)
}

describe('confirmar con token de Claude', () => {
  it('programar deja la publicación programada y aprobada por quien confirma', async () => {
    const postId = await draft()
    const { data, error } = await confirm(await prepare('schedule', postId, FUTURE))
    expect(error).toBeNull()
    expect(data).toMatchObject({ action: 'schedule', post_id: postId, brand_id: brandId, timezone: 'America/Mexico_City' })
    expect(await statuses(postId)).toEqual(['scheduled'])
    const { data: post } = await admin.from('posts').select('approved_by, scheduled_at').eq('id', postId).single()
    expect(post?.approved_by).toBe(tokenUserId(token))
    expect(new Date(post!.scheduled_at!).toISOString()).toBe(FUTURE)
  })

  it('preparar no cambia nada', async () => {
    const postId = await draft()
    await prepare('schedule', postId, FUTURE)
    expect(await statuses(postId)).toEqual(['draft'])
  })

  it('una confirmación se usa una sola vez', async () => {
    const postId = await draft()
    const id = await prepare('schedule', postId, FUTURE)
    expect((await confirm(id)).error).toBeNull()
    expect((await confirm(id)).error?.message).toContain('confirmation_used')
  })

  it('otra persona no puede usar mi confirmación', async () => {
    const postId = await draft()
    const id = await prepare('schedule', postId, FUTURE)
    expect((await confirm(id, other)).error?.message).toContain('confirmation_not_found')
    expect(await statuses(postId)).toEqual(['draft'])
  })

  it('vence a los 10 minutos', async () => {
    const postId = await draft()
    const id = await prepare('schedule', postId, FUTURE)
    await admin.from('claude_confirmations').update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('id', id)
    expect((await confirm(id)).error?.message).toContain('confirmation_expired')
  })

  it('si la publicación cambió, no se ejecuta', async () => {
    const postId = await draft()
    const id = await prepare('schedule', postId, FUTURE)
    await admin.from('posts').update({ base_caption: 'Cambiado en el panel' }).eq('id', postId)
    expect((await confirm(id)).error?.message).toContain('confirmation_stale')
    expect(await statuses(postId)).toEqual(['draft'])
  })

  it('publicar ya programa en unos 2 minutos', async () => {
    const postId = await draft()
    expect((await confirm(await prepare('publish_now', postId))).error).toBeNull()
    const { data: post } = await admin.from('posts').select('scheduled_at').eq('id', postId).single()
    const inMs = new Date(post!.scheduled_at!).getTime() - Date.now()
    expect(inMs).toBeGreaterThan(60_000)
    expect(inMs).toBeLessThan(180_000)
    expect(await statuses(postId)).toEqual(['scheduled'])
  })

  it('cambiar fecha y desprogramar', async () => {
    const postId = await draft()
    await confirm(await prepare('schedule', postId, FUTURE))
    const later = '2030-07-01T16:00:00.000Z'
    expect((await confirm(await prepare('reschedule', postId, later))).error).toBeNull()
    const { data: post } = await admin.from('posts').select('scheduled_at').eq('id', postId).single()
    expect(new Date(post!.scheduled_at!).toISOString()).toBe(later)
    expect(await statuses(postId)).toEqual(['scheduled'])
    expect((await confirm(await prepare('unschedule', postId))).error).toBeNull()
    expect(await statuses(postId)).toEqual(['draft'])
  })

  it('aprobar algo por aprobar', async () => {
    const postId = await draft()
    await admin.from('post_targets').update({ status: 'pending_approval' } as never).eq('post_id', postId)
    expect((await confirm(await prepare('approve', postId))).error).toBeNull()
    expect(await statuses(postId)).toEqual(['scheduled'])
    const { data: post } = await admin.from('posts').select('approved_by').eq('id', postId).single()
    expect(post?.approved_by).toBe(tokenUserId(token))
  })

  it('programar rechaza una fecha pasada al preparar', async () => {
    const postId = await draft()
    const { error } = await tokenClient(token).rpc('prepare_confirmation', {
      p_action: 'schedule', p_post_id: postId, p_expected_fingerprint: await fingerprint(postId), p_scheduled_at: '2020-01-01T00:00:00Z',
    })
    expect(error?.message).toContain('scheduled_at_in_past')
  })

  it('preparar con una huella distinta a la actual se rechaza (cambió mientras se revisaba)', async () => {
    const postId = await draft()
    const seen = await fingerprint(postId)
    await admin.from('posts').update({ base_caption: 'Cambiado mientras se preparaba' }).eq('id', postId)
    const { data, error } = await tokenClient(token).rpc('prepare_confirmation', {
      p_action: 'schedule', p_post_id: postId, p_expected_fingerprint: seen, p_scheduled_at: FUTURE,
    })
    expect(data).toBeNull()
    expect(error?.code).toBe('P0001')
    expect(error?.message).toContain('confirmation_stale')
  })

  it('preparar borra mis confirmaciones de hace más de un día', async () => {
    const postId = await draft()
    const old = await prepare('schedule', postId, FUTURE)
    await admin.from('claude_confirmations').update({ created_at: new Date(Date.now() - 2 * 86_400_000).toISOString() }).eq('id', old)
    const recent = await prepare('schedule', postId, FUTURE)
    const { data } = await admin.from('claude_confirmations').select('id').in('id', [old, recent])
    expect(data?.map((r) => r.id)).toEqual([recent])
  })
})

async function comment(over: Record<string, unknown> = {}): Promise<string> {
  const { data, error } = await admin.from('post_comments').insert({
    social_account_id: accountId, brand_id: brandId, external_comment_id: randomUUID(), external_post_id: 'ext-post',
    author_name: 'Ana', text: '¿Cuánto cuesta?', commented_at: new Date().toISOString(), ...over,
  }).select('id').single()
  if (error) throw error
  return data.id
}

const prepareReply = (commentId: string, text: string, who = token) =>
  tokenClient(who).rpc('prepare_reply_confirmation', { p_comment_id: commentId, p_text: text })

describe('responder un comentario con token de Claude', () => {
  it('guarda el texto sin espacios de más y confirm lo devuelve una sola vez', async () => {
    const id = await comment()
    const { data: confirmationId, error } = await prepareReply(id, '  Cuesta 99 pesos  ')
    expect(error).toBeNull()
    const { data, error: confirmError } = await confirm(confirmationId as string)
    expect(confirmError).toBeNull()
    expect(data).toEqual({ action: 'reply', comment_id: id, reply_text: 'Cuesta 99 pesos', brand_id: brandId })
    const again = await confirm(confirmationId as string)
    expect(again.error?.message).toContain('confirmation_used')
  })

  it('no prepara para un comentario ya respondido, de la marca, vacío o que no existe', async () => {
    expect((await prepareReply(await comment({ status: 'answered' }), 'Hola')).error?.message).toContain('comment_answered')
    expect((await prepareReply(await comment({ is_own: true }), 'Hola')).error?.message).toContain('comment_is_own')
    expect((await prepareReply(await comment(), '   ')).error?.message).toContain('reply_empty')
    expect((await prepareReply(randomUUID(), 'Hola')).error?.message).toContain('comment_not_found')
  })

  it('si alguien respondió mientras tanto, confirm rechaza y no gasta la confirmación', async () => {
    const id = await comment()
    const { data: confirmationId } = await prepareReply(id, 'Hola')
    await admin.from('post_comments').update({ status: 'answered' }).eq('id', id)
    expect((await confirm(confirmationId as string)).error?.message).toContain('comment_answered')
    const { data: row } = await admin.from('claude_confirmations').select('used_at').eq('id', confirmationId as string).single()
    expect(row?.used_at).toBeNull()
  })

  it('otra persona no puede confirmar la respuesta', async () => {
    const { data: confirmationId } = await prepareReply(await comment(), 'Hola')
    expect((await confirm(confirmationId as string, other)).error?.message).toContain('confirmation_not_found')
  })

  it('si se borra el comentario, la confirmación desaparece', async () => {
    const id = await comment()
    const { data: confirmationId } = await prepareReply(id, 'Hola')
    await admin.from('post_comments').delete().eq('id', id)
    expect((await confirm(confirmationId as string)).error?.message).toContain('confirmation_not_found')
  })
})

describe('papelera y eliminar con token de Claude', () => {
  /** Publicación publicada con un destino por red (cuentas nuevas en la misma marca). */
  async function published(networks: ('facebook' | 'tiktok')[]) {
    const { data: post } = await admin.from('posts').insert({ brand_id: brandId, base_caption: 'Salió' }).select('id').single()
    const ids: string[] = []
    for (const network of networks) {
      const { data: acc } = await admin.from('social_accounts')
        .insert({ brand_id: brandId, network, external_id: randomUUID(), display_name: `@${network}` }).select('id').single()
      const { data: t, error } = await admin.from('post_targets').insert({
        post_id: post!.id, brand_id: brandId, social_account_id: acc!.id, format: 'post', status: 'published',
        external_id: randomUUID(), published_at: new Date().toISOString(),
      }).select('id').single()
      if (error) throw error
      ids.push(t!.id)
    }
    return { postId: post!.id, targetIds: ids }
  }

  const prepareTrash = async (postIds: string[]) =>
    tokenClient(token).rpc('prepare_trash_confirmation', {
      p_items: await Promise.all(postIds.map(async (id) => ({ post_id: id, fingerprint: await fingerprint(id) }))),
    })

  it('manda varias a la papelera en una sola confirmación', async () => {
    const a = await draft()
    const b = await draft()
    await confirm(await prepare('schedule', b, FUTURE))
    const { data: id, error } = await prepareTrash([a, b])
    expect(error).toBeNull()
    const { data, error: confirmError } = await confirm(id as string)
    expect(confirmError).toBeNull()
    expect(data).toMatchObject({ action: 'trash', post_ids: [a, b], brand_id: brandId })
    const { data: posts } = await admin.from('posts').select('deleted_at').in('id', [a, b])
    expect(posts?.every((p) => p.deleted_at)).toBe(true)
    expect(await statuses(b)).toEqual(['draft'])
  })

  it('si una cambió, no se mueve ninguna', async () => {
    const a = await draft()
    const b = await draft()
    const { data: id } = await prepareTrash([a, b])
    await admin.from('posts').update({ base_caption: 'Cambió' }).eq('id', b)
    expect((await confirm(id as string)).error?.message).toContain('confirmation_stale')
    const { data: posts } = await admin.from('posts').select('deleted_at').in('id', [a, b])
    expect(posts?.every((p) => p.deleted_at === null)).toBe(true)
  })

  it('lista vacía o de más de 20', async () => {
    expect((await tokenClient(token).rpc('prepare_trash_confirmation', { p_items: [] })).error?.message).toContain('invalid_items')
    const many = Array.from({ length: 21 }, () => ({ post_id: randomUUID(), fingerprint: 'x' }))
    expect((await tokenClient(token).rpc('prepare_trash_confirmation', { p_items: many })).error?.message).toContain('invalid_items')
  })

  it('eliminar: Facebook por API y TikTok manual', async () => {
    const { postId, targetIds } = await published(['facebook', 'tiktok'])
    const { data: id, error } = await tokenClient(token).rpc('prepare_remove_confirmation', {
      p_post_id: postId, p_expected_fingerprint: await fingerprint(postId), p_target_ids: targetIds,
    })
    expect(error).toBeNull()
    const { data, error: confirmError } = await confirm(id as string)
    expect(confirmError).toBeNull()
    const results = (data as { results: { network: string; mode: string }[] }).results
    expect(results.map((r) => [r.network, r.mode])).toEqual([['facebook', 'api'], ['tiktok', 'manual']])
    const { data: rows } = await admin.from('post_targets').select('id, status').in('id', targetIds)
    const byId = new Map(rows?.map((r) => [r.id, r.status]))
    expect([byId.get(targetIds[0]), byId.get(targetIds[1])]).toEqual(['removing', 'removed'])
  })

  it('eliminar rechaza destinos ajenos o sin publicar', async () => {
    const { postId } = await published(['tiktok'])
    const other = await draft()
    const { data: t } = await admin.from('post_targets').select('id').eq('post_id', other).single()
    const { error } = await tokenClient(token).rpc('prepare_remove_confirmation', {
      p_post_id: postId, p_expected_fingerprint: await fingerprint(postId), p_target_ids: [t!.id],
    })
    expect(error?.message).toContain('target_not_published')
  })
})
