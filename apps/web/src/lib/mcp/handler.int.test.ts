import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { ReplyResult } from '@programador/comments'
import { REPLY_LOST } from './comments'
import { admin, call, cleanupUsers, createTestUser, oauthToken, toolText, tokenUserId } from './int-helpers'

let member: string
let memberSession: string
let outsider: string
let brandId: string
let emptyBrandId: string
let postId: string
let accountId: string
let mediaId: string
const brandName = `MCP prueba ${randomUUID().slice(0, 8)}`

beforeAll(async () => {
  const memberUser = await createTestUser(true)
  member = await oauthToken(memberUser)
  memberSession = memberUser.sessionToken
  outsider = await oauthToken(await createTestUser(false))
  const { data, error } = await admin.from('brands').insert({ name: brandName }).select('id').single()
  if (error) throw error
  brandId = data.id
  const { data: empty, error: emptyErr } = await admin.from('brands').insert({ name: `${brandName} vacía` }).select('id').single()
  if (emptyErr) throw emptyErr
  emptyBrandId = empty.id

  // Una publicación publicada en Instagram con sus números (la marca usa la zona por defecto, America/Mexico_City).
  const { data: account, error: accErr } = await admin
    .from('social_accounts')
    .insert({ brand_id: brandId, network: 'instagram', external_id: randomUUID(), display_name: '@mcp_prueba' })
    .select('id')
    .single()
  if (accErr) throw accErr
  accountId = account.id
  const { data: post, error: postErr } = await admin
    .from('posts')
    .insert({ brand_id: brandId, scheduled_at: '2030-01-01T18:00:00Z', base_caption: 'Prueba MCP' })
    .select('id')
    .single()
  if (postErr) throw postErr
  postId = post.id
  const { error: targetErr } = await admin.from('post_targets').insert({
    post_id: postId,
    brand_id: brandId,
    social_account_id: account.id,
    format: 'post',
    status: 'published',
    external_id: 'ext-1',
    permalink: 'https://www.instagram.com/p/ext-1/',
    published_at: '2030-01-01T18:00:05Z',
  } as never)
  if (targetErr) throw targetErr
  const { error: statsErr } = await admin.from('post_stats').insert({
    social_account_id: account.id,
    brand_id: brandId,
    external_post_id: 'ext-1',
    published_at: '2030-01-01T18:00:05Z',
    views: 1234,
  })
  if (statsErr) throw statsErr

  // Reel de Facebook en la misma publicación: el destino guarda el id del video y la estadística el de la publicación.
  const { data: fbAccount, error: fbAccErr } = await admin
    .from('social_accounts')
    .insert({ brand_id: brandId, network: 'facebook', external_id: randomUUID(), display_name: 'Página MCP prueba' })
    .select('id')
    .single()
  if (fbAccErr) throw fbAccErr
  const { error: fbTargetErr } = await admin.from('post_targets').insert({
    post_id: postId,
    brand_id: brandId,
    social_account_id: fbAccount.id,
    format: 'reel',
    status: 'published',
    external_id: 'video-9',
    permalink: 'https://www.facebook.com/reel/9/',
    published_at: '2030-01-01T18:00:05Z',
  } as never)
  if (fbTargetErr) throw fbTargetErr
  const { error: fbStatsErr } = await admin.from('post_stats').insert({
    social_account_id: fbAccount.id,
    brand_id: brandId,
    external_post_id: 'pagina_9',
    permalink: 'https://www.facebook.com/reel/9',
    published_at: '2030-01-01T18:00:05Z',
    views: 77,
  } as never)
  if (fbStatsErr) throw fbStatsErr
  // 0b: archivo listo, destino fallido, pauta y campaña.
  const { data: media, error: mediaErr } = await admin
    .from('media_assets')
    .insert({
      brand_id: brandId, storage_path: `${brandId}/m1/foto.jpg`, kind: 'image', mime: 'image/jpeg', size_bytes: 1000,
      uploaded_at: new Date().toISOString(), probed_at: new Date().toISOString(), publish_mime: 'image/jpeg', publish_size_bytes: 1000, width: 1080, height: 1350,
      publish_path: `${brandId}/m1/publish.jpg`,
    })
    .select('id')
    .single()
  if (mediaErr) throw mediaErr
  mediaId = media.id
  const { data: failedPost, error: failedPostErr } = await admin
    .from('posts')
    .insert({ brand_id: brandId, scheduled_at: '2030-01-02T18:00:00Z', base_caption: 'Fallida MCP' })
    .select('id')
    .single()
  if (failedPostErr) throw failedPostErr
  const { error: failedTargetErr } = await admin.from('post_targets').insert({
    post_id: failedPost.id, brand_id: brandId, social_account_id: accountId, format: 'post', status: 'failed', last_error: 'Token vencido',
  } as never)
  if (failedTargetErr) throw failedTargetErr
  const { error: pautaErr } = await admin.from('pautas').insert({ brand_id: brandId, name: 'Pauta MCP', platform: 'meta', price: 0 })
  if (pautaErr) throw pautaErr
  const { error: campErr } = await admin.from('campaigns').insert({ brand_id: brandId, name: 'Campaña MCP', starts_on: '2030-01-01', ends_on: '2030-01-31' })
  if (campErr) throw campErr
})

afterAll(async () => {
  // Borrar la marca arrastra cuentas, publicaciones, destinos y números (on delete cascade).
  const brands = [brandId, emptyBrandId].filter(Boolean)
  if (brands.length) {
    await admin.from('claude_actions').delete().in('brand_id', brands)
    // La pauta tiene on delete restrict: se borra antes que la marca.
    await admin.from('pautas').delete().in('brand_id', brands)
    await admin.from('brands').delete().in('id', brands)
  }
  await cleanupUsers()
})

describe('handleMcp', () => {
  it('sin token responde 401 con la URL de los metadatos', async () => {
    const res = await call(null, 'tools/list')
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toContain('resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/api/mcp"')
  })

  it('con token inválido responde 401', async () => {
    const res = await call('no-es-un-token', 'tools/list')
    expect(res.status).toBe(401)
  })

  it('rechaza el token de la sesión del navegador', async () => {
    const res = await call(memberSession, 'tools/list')
    expect(res.status).toBe(401)
  })

  it('initialize devuelve el servidor planner', async () => {
    const res = await call(member, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'prueba', version: '0' },
    })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.result.serverInfo.name).toBe('planner')
  })

  it('lista las herramientas y marca las de solo lectura', async () => {
    const res = await call(member, 'tools/list')
    const body = await res.json()
    const tools = body.result.tools as { name: string; annotations?: { readOnlyHint?: boolean } }[]
    expect(tools.map((t) => t.name).sort()).toEqual([
      'confirm', 'create_draft', 'get_agenda', 'get_pautas', 'get_post', 'import_media_from_url', 'list_brands', 'list_campaigns', 'list_comments', 'list_pending', 'list_trash', 'mark_comments_read', 'move_draft',
      'prepare_approve', 'prepare_publish_now', 'prepare_remove_from_network', 'prepare_reply', 'prepare_reschedule', 'prepare_schedule', 'prepare_trash', 'prepare_unschedule', 'restore_from_trash', 'search_media', 'trash_draft', 'update_draft',
    ])
    expect(tools.filter((t) => t.annotations?.readOnlyHint).map((t) => t.name).sort()).toEqual([
      'get_agenda', 'get_pautas', 'get_post', 'list_brands', 'list_campaigns', 'list_comments', 'list_pending', 'list_trash', 'search_media',
    ])
    const destructive = tools.filter((t) => (t.annotations as { destructiveHint?: boolean } | undefined)?.destructiveHint).map((t) => t.name).sort()
    expect(destructive).toEqual(['confirm', 'prepare_approve', 'prepare_publish_now', 'prepare_remove_from_network', 'prepare_reply', 'prepare_reschedule', 'prepare_schedule', 'prepare_trash', 'prepare_unschedule'])
  })

  it('list_brands muestra la marca a quien es del equipo', async () => {
    expect(await toolText(member, 'list_brands')).toContain(`${brandName} (id ${brandId}`)
    expect(await toolText(member, 'list_brands')).toContain(`(cuenta ${accountId})`)
  })

  it('list_brands no muestra nada a quien no es del equipo', async () => {
    expect(await toolText(outsider, 'list_brands')).not.toContain(brandName)
  })

  it('get_agenda de una marca sin publicaciones', async () => {
    expect(await toolText(member, 'get_agenda', { brand_id: emptyBrandId, from: '2030-01-01', days: 2 })).toBe(
      'No hay publicaciones con fecha en 2030-01-01 al 2030-01-02.',
    )
  })

  it('get_agenda muestra la publicación con hora local y estado por red', async () => {
    const text = await toolText(member, 'get_agenda', { brand_id: brandId, from: '2030-01-01' })
    expect(text).toContain('12:00 · ')
    expect(text).toContain('Prueba MCP')
    expect(text).toContain('instagram: Publicada')
    expect(text).toContain(`id ${postId}`)
  })

  it('get_agenda rechaza una fecha que no existe', async () => {
    const res = await call(member, 'tools/call', { name: 'get_agenda', arguments: { brand_id: brandId, from: '2030-02-31' } })
    const body = await res.json()
    expect(JSON.stringify(body)).toContain('Fecha inválida, usa YYYY-MM-DD.')
  })

  it('get_post muestra los números de la publicación', async () => {
    const text = await toolText(member, 'get_post', { post_id: postId })
    expect(text).toContain('Prueba MCP')
    expect(text).toContain('vistas 1,234')
  })

  it('get_post empareja la estadística del reel de Facebook por enlace', async () => {
    expect(await toolText(member, 'get_post', { post_id: postId })).toContain('vistas 77')
  })

  it('get_post no muestra la publicación a quien no es del equipo', async () => {
    expect(await toolText(outsider, 'get_post', { post_id: postId })).toBe('La publicación no existe o no es visible para tu cuenta.')
  })

  it('get_agenda con una marca que no existe', async () => {
    expect(await toolText(member, 'get_agenda', { brand_id: randomUUID() })).toBe('Marca no encontrada.')
  })

  it('get_post de un id que no existe', async () => {
    expect(await toolText(member, 'get_post', { post_id: randomUUID() })).toBe('La publicación no existe o no es visible para tu cuenta.')
  })
  it('list_pending muestra el destino fallido', async () => {
    const text = await toolText(member, 'list_pending')
    expect(text).toContain(brandName)
    expect(text).toContain('Token vencido')
  })

  it('get_pautas y list_campaigns encuentran lo sembrado', async () => {
    expect(await toolText(member, 'get_pautas', { brand_id: brandId, search: 'mcp' })).toContain('Pauta MCP')
    expect(await toolText(member, 'list_campaigns', { brand_id: brandId })).toContain('Campaña MCP')
  })

  it('get_pautas encuentra una pauta por el nombre de su campaña de Meta y aguanta comas en la búsqueda', async () => {
    const campaignId = `camp-${randomUUID().slice(0, 8)}`
    const { data: pauta, error } = await admin.from('pautas').insert({ brand_id: brandId, name: 'Otra pauta', platform: 'meta', price: 0 }).select('id').single()
    if (error) throw error
    await admin.from('ad_campaign_state').insert({ ad_account_external_id: 'act_mcp', campaign_id: campaignId, name: `Navidad ${campaignId}`, effective_status: 'ACTIVE', running: true })
    await admin.from('pauta_campaigns').insert({ pauta_id: pauta.id, ad_account_external_id: 'act_mcp', campaign_id: campaignId })
    try {
      const text = await toolText(member, 'get_pautas', { brand_id: brandId, search: `navidad ${campaignId}` })
      expect(text).toContain('Otra pauta')
      expect(text).toContain(`campaña "Navidad ${campaignId}": activa`)
      expect(text).not.toContain('Pauta MCP')
      expect(text).not.toContain('Campañas de Meta que coinciden')
      expect(await toolText(member, 'get_pautas', { brand_id: brandId, search: 'mcp, (x)' })).toBe('No hay pautas que coincidan.')
    } finally {
      await admin.from('ad_campaign_state').delete().eq('campaign_id', campaignId)
    }
  })

  it('search_media da el id del archivo', async () => {
    expect(await toolText(member, 'search_media', { brand_id: brandId, search: 'foto' })).toContain(`id ${mediaId}`)
  })

  it('create_draft, update_draft y move_draft dejan un borrador de Claude y su registro', async () => {
    const created = await toolText(member, 'create_draft', { brand_id: brandId, caption: 'Hecho por Claude', title: 'Prueba', targets: [{ account_id: accountId }], media_ids: [mediaId] })
    expect(created).toContain('Borrador creado')
    const id = created.match(/id ([0-9a-f-]{36})/)![1]
    expect(await toolText(member, 'get_post', { post_id: id })).toContain('Creada por Claude')

    expect(await toolText(member, 'update_draft', { post_id: id, caption: 'Editado' })).toContain('Borrador actualizado')
    expect(await toolText(member, 'move_draft', { post_id: id, date: '2030-03-01T10:00' })).toContain('Borrador movido al 2030-03-01 10:00')

    const { data: log } = await admin.from('claude_actions').select('tool, result, client_id').eq('entity', id).order('id')
    expect(log?.map((l) => `${l.tool}:${l.result}`)).toEqual(['create_draft:ok', 'update_draft:ok', 'move_draft:ok'])
    // El client_id lo pone la base desde el token de Claude.
    expect(log?.every((l) => typeof l.client_id === 'string' && l.client_id.length > 0)).toBe(true)
  })

  it('update_draft rechaza algo publicado y lo registra como rechazado', async () => {
    expect(await toolText(member, 'update_draft', { post_id: postId, caption: 'x' })).toContain('Solo se pueden cambiar borradores')
    const { data: log } = await admin.from('claude_actions').select('result').eq('entity', postId).eq('tool', 'update_draft')
    expect(log?.[0].result).toBe('rejected')
  })

  it('create_draft rechaza la misma cuenta dos veces', async () => {
    expect(await toolText(member, 'create_draft', { brand_id: brandId, caption: 'x', targets: [{ account_id: accountId }, { account_id: accountId }] }))
      .toBe('Una cuenta está repetida.')
  })

  it('create_draft y update_draft rechazan una fecha que ya pasó', async () => {
    expect(await toolText(member, 'create_draft', { brand_id: brandId, caption: 'x', targets: [{ account_id: accountId }], date: '2020-01-01T10:00' }))
      .toBe('La fecha ya pasó.')
    const created = await toolText(member, 'create_draft', { brand_id: brandId, caption: 'x', targets: [{ account_id: accountId }] })
    const id = created.match(/id ([0-9a-f-]{36})/)![1]
    expect(await toolText(member, 'update_draft', { post_id: id, date: '2020-01-01T10:00' })).toBe('La fecha ya pasó.')
  })

  it('create_draft rechaza una fecha u hora que no existe', async () => {
    for (const date of ['2030-02-31T10:00', '2030-13-01T10:00', '2030-01-01T24:00', '2030-01-01T10:60']) {
      const res = await call(member, 'tools/call', { name: 'create_draft', arguments: { brand_id: brandId, caption: 'x', targets: [{ account_id: accountId }], date } })
      expect(JSON.stringify(await res.json())).toContain('Usa YYYY-MM-DDTHH:mm en la hora de la marca.')
    }
  })

  it('alguien fuera del equipo no puede crear borradores', async () => {
    expect(await toolText(outsider, 'create_draft', { brand_id: brandId, caption: 'x', targets: [{ account_id: accountId }] })).toBe('Marca no encontrada.')
  })

  it('crear → preparar → confirmar deja la publicación programada y registrada', async () => {
    const created = await toolText(member, 'create_draft', { brand_id: brandId, caption: 'Va a salir', targets: [{ account_id: accountId }], media_ids: [mediaId], date: '2030-04-01T10:00' })
    const id = created.match(/id ([0-9a-f-]{36})/)![1]
    const prepared = await toolText(member, 'prepare_schedule', { post_id: id })
    expect(prepared).toContain('Programar · ')
    expect(prepared).toContain('Cuándo: 2030-04-01 10:00 (America/Mexico_City)')
    expect(prepared).toContain('Redes:\n  · instagram @mcp_prueba (post)\n')
    // Sin avisos no se agrega el texto de "listo para programar" de create_draft.
    expect(prepared).not.toContain('Sin avisos')
    expect(await toolText(member, 'get_post', { post_id: id })).toContain('Borrador')
    const confirmationId = prepared.match(/confirmation_id ([0-9a-f-]{36})/)![1]
    expect(await toolText(member, 'confirm', { confirmation_id: confirmationId })).toContain('Programada para el 2030-04-01 10:00')
    expect(await toolText(member, 'get_post', { post_id: id })).toContain('Programada')
    expect(await toolText(member, 'confirm', { confirmation_id: confirmationId })).toContain('ya se usó')
    const { data: log } = await admin.from('claude_actions').select('tool, result, brand_id').in('entity', [id, confirmationId]).order('id')
    expect(log?.map((l) => `${l.tool}:${l.result}`)).toEqual(['create_draft:ok', 'prepare_schedule:ok', 'confirm:ok', 'confirm:rejected'])
    // El rechazo también queda ligado a la publicación y su marca, no solo al id de la confirmación.
    expect(log?.every((l) => l.brand_id === brandId)).toBe(true)
  })

  it('confirm de una confirmación que no existe se registra con su id', async () => {
    const missing = randomUUID()
    expect(await toolText(member, 'confirm', { confirmation_id: missing })).toContain('no existe o no es tuya')
    const { data: log } = await admin.from('claude_actions').select('result, brand_id').eq('entity', missing)
    expect(log).toEqual([{ result: 'rejected', brand_id: null }])
  })

  it('si confirm no recibe respuesta, no dice que intente de nuevo y lo registra como error', async () => {
    const created = await toolText(member, 'create_draft', { brand_id: brandId, caption: 'Sin respuesta', targets: [{ account_id: accountId }], media_ids: [mediaId], date: '2030-04-02T10:00' })
    const id = created.match(/id ([0-9a-f-]{36})/)![1]
    const confirmationId = (await toolText(member, 'prepare_schedule', { post_id: id })).match(/confirmation_id ([0-9a-f-]{36})/)![1]
    const realFetch = globalThis.fetch
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const target = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      return target.includes('/rpc/confirm_action') ? Promise.reject(new TypeError('fetch failed')) : realFetch(input, init)
    })
    try {
      expect(await toolText(member, 'confirm', { confirmation_id: confirmationId })).toBe('No sé si se ejecutó; revisa con get_post antes de reintentar.')
    } finally {
      spy.mockRestore()
    }
    const { data: log } = await admin.from('claude_actions').select('result, brand_id').eq('tool', 'confirm').eq('entity', id)
    expect(log).toEqual([{ result: 'error', brand_id: brandId }])
    expect(await toolText(member, 'get_post', { post_id: id })).toContain('Borrador')
  })

  /** Publicación sembrada con la service role, con opciones por red que create_draft no pone. */
  async function seedPost(targets: { account: string; format: string; status?: string; override?: string; options?: Record<string, unknown> }[]) {
    const { data: post, error } = await admin.from('posts')
      .insert({ brand_id: brandId, scheduled_at: '2030-04-03T16:00:00Z', base_caption: 'Texto base sembrado' }).select('id').single()
    if (error) throw error
    for (const t of targets) {
      const { data: target, error: tErr } = await admin.from('post_targets').insert({
        post_id: post.id, brand_id: brandId, social_account_id: t.account, format: t.format, status: t.status ?? 'draft',
        caption_override: t.override ?? null, options: t.options ?? {},
      } as never).select('id').single()
      if (tErr) throw tErr
      const { error: mErr } = await admin.from('post_target_media').insert({ post_target_id: (target as { id: string }).id, brand_id: brandId, media_asset_id: mediaId, position: 0 } as never)
      if (mErr) throw mErr
    }
    return post.id as string
  }

  async function newAccount(network: string, name: string, status = 'active') {
    const { data, error } = await admin.from('social_accounts')
      .insert({ brand_id: brandId, network, external_id: randomUUID(), display_name: name, status } as never).select('id').single()
    if (error) throw error
    return (data as { id: string }).id
  }

  it('el resumen muestra por red el texto propio, la privacidad de TikTok y la portada, y solo lo que cambia', async () => {
    const tiktok = await newAccount('tiktok', '@mcp_tt')
    const facebook = await newAccount('facebook', 'Página resumen')
    const long = `Texto propio de Instagram ${'x'.repeat(400)}`
    const id = await seedPost([
      { account: accountId, format: 'post', status: 'pending_approval', override: long, options: { instagram: { cover: { kind: 'frame', offsetMs: 500 } } } },
      { account: tiktok, format: 'photo_carousel', status: 'pending_approval', options: { tiktok: { privacy: 'SELF_ONLY' } } },
      { account: facebook, format: 'post', status: 'published' },
    ])
    const text = await toolText(member, 'prepare_approve', { post_id: id })
    expect(text).toContain(`  · instagram @mcp_prueba (post) · portada elegida · texto propio: ${long}\n`)
    expect(text).toContain('  · tiktok @mcp_tt (photo_carousel) · privacidad: Solo yo\n')
    expect(text).not.toContain('Página resumen')
    expect(text).toContain('Texto: Texto base sembrado')
  })

  it('desprogramar dice qué deja de salir y no lista lo ya publicado', async () => {
    const facebook = await newAccount('facebook', 'Página publicada')
    const id = await seedPost([
      { account: accountId, format: 'post', status: 'scheduled' },
      { account: facebook, format: 'post', status: 'published' },
    ])
    const text = await toolText(member, 'prepare_unschedule', { post_id: id })
    expect(text).toContain('Ya no sale el 2030-04-03 10:00 (America/Mexico_City); queda como borrador')
    expect(text).toContain('  · instagram @mcp_prueba (post)')
    expect(text).not.toContain('Página publicada')
  })

  it('prepare_* rechaza si alguna cuenta necesita reconectarse', async () => {
    const broken = await newAccount('instagram', '@mcp_reconectar', 'needs_reconnect')
    const draftId = await seedPost([{ account: broken, format: 'post' }])
    expect(await toolText(member, 'prepare_schedule', { post_id: draftId })).toBe('Alguna cuenta necesita reconectarse.')
    expect(await toolText(member, 'prepare_publish_now', { post_id: draftId })).toBe('Alguna cuenta necesita reconectarse.')
    const pendingId = await seedPost([{ account: broken, format: 'post', status: 'pending_approval' }])
    expect(await toolText(member, 'prepare_approve', { post_id: pendingId })).toBe('Alguna cuenta necesita reconectarse.')
    expect(await toolText(member, 'prepare_reschedule', { post_id: pendingId, date: '2030-05-01T10:00' })).toBe('Alguna cuenta necesita reconectarse.')
    const { data: log } = await admin.from('claude_actions').select('result, error').eq('entity', draftId).eq('tool', 'prepare_schedule')
    expect(log).toEqual([{ result: 'rejected', error: 'account_not_active' }])
  })

  it('revisa la portada de cada destino de Instagram, no solo la del primero', async () => {
    const second = await newAccount('instagram', '@mcp_segunda')
    const id = await seedPost([
      { account: accountId, format: 'post', options: { instagram: { cover: { kind: 'frame', offsetMs: 0 } } } },
      { account: second, format: 'post', options: { instagram: { cover: { kind: 'image', mediaId: randomUUID() } } } },
    ])
    expect(await toolText(member, 'prepare_schedule', { post_id: id })).toBe('La imagen de portada ya no existe en la biblioteca de la marca.')
  })

  it('prepare_schedule no deja programar con avisos en rojo', async () => {
    const created = await toolText(member, 'create_draft', { brand_id: brandId, caption: 'Sin foto', targets: [{ account_id: accountId }], date: '2030-04-01T10:00' })
    const id = created.match(/id ([0-9a-f-]{36})/)![1]
    expect(await toolText(member, 'prepare_schedule', { post_id: id })).toContain('Corrige los avisos en rojo antes de programar.')
  })

  it('prepare_* rechaza lo que ya se publicó', async () => {
    expect(await toolText(member, 'prepare_schedule', { post_id: postId, date: '2030-05-01T10:00' })).toContain('Ya está saliendo o salió')
    expect(await toolText(member, 'prepare_approve', { post_id: postId })).toContain('No hay nada por aprobar.')
  })

  it('quien no es del equipo no puede preparar', async () => {
    expect(await toolText(outsider, 'prepare_unschedule', { post_id: postId })).toContain('no existe o no es visible')
  })

  it('import_media_from_url trae el archivo con la dependencia y lo registra sin la query del enlace', async () => {
    const assetId = randomUUID()
    const importMedia = vi.fn(async () => ({ ok: true as const, assetId, name: 'clip.mp4', kind: 'video' as const, sizeBytes: 12_300_000 }))
    const text = await toolText(member, 'import_media_from_url', { brand_id: brandId, url: 'https://cdn.example.com/clip.mp4?token=secreto' }, { importMedia })
    expect(text).toContain(`Archivo agregado a la biblioteca de ${brandName}: clip.mp4 (video, 12.3 MB) · id ${assetId}`)
    expect(importMedia).toHaveBeenCalledWith({ brandId, url: 'https://cdn.example.com/clip.mp4?token=secreto' })
    const { data } = await admin.from('claude_actions').select('result, entity, args').eq('tool', 'import_media_from_url').eq('brand_id', brandId)
    expect(data).toEqual([{ result: 'ok', entity: assetId, args: { brand_id: brandId, url: 'https://cdn.example.com/clip.mp4' } }])
  })

  it('import_media_from_url devuelve el error de la importación como rechazo', async () => {
    const importMedia = vi.fn(async () => ({ ok: false as const, error: 'El enlace debe empezar con https://.' }))
    expect(await toolText(member, 'import_media_from_url', { brand_id: emptyBrandId, url: 'https://cdn.example.com/a.jpg' }, { importMedia }))
      .toBe('El enlace debe empezar con https://.')
    const { data } = await admin.from('claude_actions').select('result, error').eq('tool', 'import_media_from_url').eq('brand_id', emptyBrandId)
    expect(data).toEqual([{ result: 'rejected', error: 'El enlace debe empezar con https://.' }])
  })

  it('import_media_from_url no trae nada a una marca que la persona no ve', async () => {
    const importMedia = vi.fn()
    expect(await toolText(outsider, 'import_media_from_url', { brand_id: brandId, url: 'https://cdn.example.com/a.jpg' }, { importMedia })).toBe('Marca no encontrada.')
    expect(importMedia).not.toHaveBeenCalled()
  })

  it('import_media_from_url avisa si el servidor no tiene la importación', async () => {
    expect(await toolText(member, 'import_media_from_url', { brand_id: brandId, url: 'https://cdn.example.com/a.jpg' })).toBe('La importación no está disponible en este servidor.')
  })
})

describe('comentarios desde Claude', () => {
  const postExt = `post-${randomUUID()}`

  async function comment(over: Record<string, unknown> = {}): Promise<string> {
    const { data, error } = await admin.from('post_comments').insert({
      social_account_id: accountId, brand_id: brandId, external_comment_id: randomUUID(), external_post_id: postExt,
      author_name: 'Ana', text: '¿Tienen envío a Monterrey?', commented_at: new Date().toISOString(), ...over,
    }).select('id').single()
    if (error) throw error
    return data.id
  }

  beforeAll(async () => {
    const { error } = await admin.from('comment_posts').insert({
      social_account_id: accountId, brand_id: brandId, external_post_id: postExt,
      published_at: new Date().toISOString(), caption: 'Lanzamiento de diciembre', permalink: 'https://instagram.com/p/prueba',
    })
    if (error) throw error
  })

  const idFrom = (summary: string) => /confirmation_id ([0-9a-f-]{36})/.exec(summary)![1]

  it('list_comments muestra lo nuevo con su id y el aviso de terceros', async () => {
    const id = await comment()
    const out = await toolText(member, 'list_comments', { brand_id: brandId })
    expect(out).toContain('Lanzamiento de diciembre')
    expect(out).toContain(`id ${id}: ¿Tienen envío a Monterrey?`)
    expect(out).toContain('terceros')
    expect(await toolText(member, 'list_comments', { brand_id: brandId, status: 'respondidos' })).not.toContain(id)
  })

  it('prepare_reply no prepara lo que una regla automática está respondiendo', async () => {
    const id = await comment({ auto_state: 'queued', auto_reply_text: 'Te escribimos por DM' })
    expect(await toolText(member, 'prepare_reply', { comment_id: id, text: 'Hola' })).toBe('Una regla automática lo está respondiendo.')
  })

  it('prepare_reply + confirm envía el texto guardado a nombre de quien confirma', async () => {
    const id = await comment()
    const replyToComment = vi.fn(async (): Promise<ReplyResult> => ({ ok: true }))
    const summary = await toolText(member, 'prepare_reply', { comment_id: id, text: '  Sí, enviamos a todo México.  ' })
    expect(summary).toContain('Responder un comentario')
    expect(summary).toContain('Comentario de Ana: ¿Tienen envío a Monterrey?')
    expect(summary).toContain('Sí, enviamos a todo México.')
    expect(await toolText(member, 'confirm', { confirmation_id: idFrom(summary) }, { replyToComment })).toContain('Respuesta enviada')
    expect(replyToComment).toHaveBeenCalledWith({ commentId: id, text: 'Sí, enviamos a todo México.', userId: tokenUserId(member) })
    const { data: log } = await admin.from('claude_actions').select('tool, result, brand_id').eq('entity', id).order('id')
    expect(log).toEqual([
      { tool: 'prepare_reply', result: 'ok', brand_id: brandId },
      { tool: 'confirm', result: 'ok', brand_id: brandId },
    ])
  })

  it('sin quien envíe no gasta la confirmación', async () => {
    const summary = await toolText(member, 'prepare_reply', { comment_id: await comment(), text: 'Hola' })
    expect(await toolText(member, 'confirm', { confirmation_id: idFrom(summary) })).toContain('no está disponible')
    const { data } = await admin.from('claude_confirmations').select('used_at').eq('id', idFrom(summary)).single()
    expect(data?.used_at).toBeNull()
  })

  it('si la red no confirma, lo dice como error y no como rechazo', async () => {
    const id = await comment()
    const summary = await toolText(member, 'prepare_reply', { comment_id: id, text: 'Hola' })
    const replyToComment = async (): Promise<ReplyResult> => ({ ok: false, verify: true, error: 'No sabemos si la respuesta salió.' })
    expect(await toolText(member, 'confirm', { confirmation_id: idFrom(summary) }, { replyToComment })).toBe('No sabemos si la respuesta salió.')
    const { data: log } = await admin.from('claude_actions').select('result').eq('tool', 'confirm').eq('entity', id)
    expect(log).toEqual([{ result: 'error' }])
  })

  it('si la red rechaza la respuesta, sugiere prepararla de nuevo y lo registra como rechazo', async () => {
    const id = await comment()
    const summary = await toolText(member, 'prepare_reply', { comment_id: id, text: 'Hola' })
    const replyToComment = async (): Promise<ReplyResult> => ({ ok: false, error: 'La red rechazó la respuesta: x' })
    expect(await toolText(member, 'confirm', { confirmation_id: idFrom(summary) }, { replyToComment })).toContain('prepárala de nuevo')
    const { data: log } = await admin.from('claude_actions').select('result').eq('tool', 'confirm').eq('entity', id)
    expect(log).toEqual([{ result: 'rejected' }])
  })

  it('si el envío truena, avisa que no se sabe si salió y lo registra como error', async () => {
    const id = await comment()
    const summary = await toolText(member, 'prepare_reply', { comment_id: id, text: 'Hola' })
    const replyToComment = async (): Promise<ReplyResult> => { throw new Error('boom') }
    expect(await toolText(member, 'confirm', { confirmation_id: idFrom(summary) }, { replyToComment })).toBe(REPLY_LOST)
    const { data: log } = await admin.from('claude_actions').select('result').eq('tool', 'confirm').eq('entity', id)
    expect(log).toEqual([{ result: 'error' }])
  })

  it('si ya estaba respondido, no sugiere prepararla de nuevo', async () => {
    const summary = await toolText(member, 'prepare_reply', { comment_id: await comment(), text: 'Hola' })
    const replyToComment = async (): Promise<ReplyResult> => ({ ok: false, error: 'Ya se respondió este comentario.', alreadyAnswered: true })
    const out = await toolText(member, 'confirm', { confirmation_id: idFrom(summary) }, { replyToComment })
    expect(out).toContain('No se envió nada.')
    expect(out).not.toContain('prepárala')
  })

  it('no prepara respuesta a algo ya respondido ni más largo que el límite de la red', async () => {
    expect(await toolText(member, 'prepare_reply', { comment_id: await comment({ status: 'answered' }), text: 'Hola' })).toContain('Ya se respondió')
    expect(await toolText(member, 'prepare_reply', { comment_id: await comment(), text: 'a'.repeat(2201) })).toContain('límite de 2200')
  })

  it('mark_comments_read los pasa a leídos', async () => {
    const id = await comment()
    expect(await toolText(member, 'mark_comments_read', { comment_ids: [id] })).toBe('Listo: 1 comentario queda como leído (los que ya estaban leídos no cambian).')
    const { data } = await admin.from('post_comments').select('status').eq('id', id).single()
    expect(data?.status).toBe('read')
  })

  it('alguien fuera del equipo no ve comentarios', async () => {
    await comment()
    expect(await toolText(outsider, 'list_comments', { brand_id: brandId })).toBe('No hay comentarios nuevos.')
  })
})

describe('papelera y eliminar desde Claude', () => {
  const idFrom = (summary: string) => /confirmation_id ([0-9a-f-]{36})/.exec(summary)![1]
  const draftId = async (caption: string) => {
    const created = await toolText(member, 'create_draft', { brand_id: brandId, caption, targets: [{ account_id: accountId }], media_ids: [mediaId] })
    return created.match(/id ([0-9a-f-]{36})/)![1]
  }
  const deleted = async (id: string) => (await admin.from('posts').select('deleted_at').eq('id', id).single()).data?.deleted_at ?? null

  it('trash_draft, list_trash y restore_from_trash', async () => {
    const id = await draftId('Para la papelera')
    expect(await toolText(member, 'trash_draft', { post_id: id })).toContain('Quedó en la papelera')
    expect(await deleted(id)).not.toBeNull()
    expect(await toolText(member, 'list_trash', { brand_id: brandId })).toContain(`id ${id}`)
    expect(await toolText(member, 'get_post', { post_id: id })).toContain('En la papelera desde')
    expect(await toolText(member, 'restore_from_trash', { post_id: id })).toContain('Restaurada como borrador')
    expect(await deleted(id)).toBeNull()
  })

  it('prepare_trash + confirm manda varias, incluso programadas', async () => {
    const a = await draftId('Uno')
    const b = await draftId('Dos')
    const scheduled = await toolText(member, 'prepare_schedule', { post_id: b, date: '2030-05-01T10:00' })
    await toolText(member, 'confirm', { confirmation_id: idFrom(scheduled) })
    expect(await toolText(member, 'trash_draft', { post_id: b })).toContain('usa prepare_trash')
    const summary = await toolText(member, 'prepare_trash', { post_ids: [a, b] })
    expect(summary).toContain('Mandar a la papelera 2 publicaciones')
    expect(summary).toContain('deja de estar programado')
    expect(await toolText(member, 'confirm', { confirmation_id: idFrom(summary) })).toContain('Quedaron 2 en la papelera')
    expect(await deleted(a)).not.toBeNull()
    expect(await deleted(b)).not.toBeNull()
  })

  it('prepare_remove_from_network + confirm en TikTok la marca como eliminada', async () => {
    const { data: tiktok } = await admin.from('social_accounts')
      .insert({ brand_id: brandId, network: 'tiktok', external_id: randomUUID(), display_name: '@tk' }).select('id').single()
    const { data: post } = await admin.from('posts').insert({ brand_id: brandId, base_caption: 'Ya salió' }).select('id').single()
    await admin.from('post_targets').insert({
      post_id: post!.id, brand_id: brandId, social_account_id: tiktok!.id, format: 'video', status: 'published',
      external_id: randomUUID(), permalink: 'https://tiktok.com/@tk/video/1', published_at: new Date().toISOString(),
    })
    expect(await toolText(member, 'prepare_trash', { post_ids: [post!.id] })).toContain('elimínala primero')
    expect(await toolText(member, 'prepare_remove_from_network', { post_id: post!.id, networks: ['facebook'] })).toBe('No está publicada en Facebook.')
    const summary = await toolText(member, 'prepare_remove_from_network', { post_id: post!.id })
    expect(summary).toContain('bórrala tú en la app (https://tiktok.com/@tk/video/1)')
    expect(await toolText(member, 'confirm', { confirmation_id: idFrom(summary) })).toContain('Quedó como eliminada en TikTok')
    expect(await toolText(member, 'get_post', { post_id: post!.id })).toContain('Eliminada')
    expect(await deleted(post!.id)).not.toBeNull()
  })
})
