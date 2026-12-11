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

type Net = 'instagram' | 'facebook' | 'tiktok'
/** Marca con respuestas automáticas encendidas y una cuenta por red pedida. */
export async function brandWith(networks: Net[] = ['instagram'], enabled = true) {
  const { data: brand } = await admin.from('brands').insert({ name: `Auto ${randomUUID().slice(0, 8)}`, auto_replies_enabled: enabled }).select('id').single()
  const accounts: Record<string, string> = {}
  for (const network of networks) {
    const { data } = await admin.from('social_accounts')
      .insert({ brand_id: brand!.id, network, external_id: randomUUID(), display_name: `@${network}` }).select('id').single()
    accounts[network] = data!.id
  }
  return { brandId: brand!.id, accounts }
}

describe('normalize_comment_text', () => {
  it('minúsculas, sin acentos ni signos, espacios colapsados', async () => {
    const { data } = await admin.rpc('normalize_comment_text', { p_text: '  ¿Cuánto   CUESTA?? 🙏 Información ' })
    expect(data).toBe('cuanto cuesta informacion')
  })

  it('normaliza fuentes estilizadas (NFKC) y colapsa 3+ letras estiradas sin romper dobles reales', async () => {
    const { data } = await admin.rpc('normalize_comment_text', { p_text: '𝐕𝐞𝐫𝐚𝐧𝐨𝐨𝐨𝐨!! 𝓢𝓬𝓱𝓸𝓸𝓵 infoooo' })
    expect(data).toBe('verano school info')
  })
})

describe('comment_matches_keyword', () => {
  it('reconoce letras estiradas, leetspeak y hasta 1 error de dedo (incluyendo intercambio de letras vecinas)', async () => {
    const cases: [string, string, boolean][] = [
      ['veranoo', 'verano', true],
      ['infoo', 'info', true],
      ['v3ran0', 'verano', true],
      ['inf0', 'info', true],
      ['bording', 'boarding', true],
      ['vernao', 'verano', true],
      ['cuantoo cuestaa', 'cuanto cuesta', true],
      ['cama', 'casa', false],
      ['ver', 'verano', false],
      ['2026', 'info', false],
    ]
    for (const [text, keyword, expected] of cases) {
      const { data: norm } = await admin.rpc('normalize_comment_text', { p_text: text })
      const { data: matched } = await admin.rpc('comment_matches_keyword', { p_norm_text: norm ?? '', p_keyword: keyword })
      expect(matched, `${text} vs ${keyword}`).toBe(expected)
    }
  })
})

describe('comment_rules', () => {
  it('guarda palabras normalizadas y sin repetir, y nace pausada al final', async () => {
    const { brandId } = await brandWith()
    const first = await member.from('comment_rules').insert({ brand_id: brandId, name: ' Precio ', keywords: ['Precio', 'precio', '¿Cuánto cuesta?', '  '], replies: [' Te escribimos por DM '] }).select('*').single()
    expect(first.error).toBeNull()
    expect(first.data).toMatchObject({ name: 'Precio', keywords: ['precio', 'cuanto cuesta'], replies: ['Te escribimos por DM'], enabled: false, enabled_at: null, position: 0 })
    const second = await member.from('comment_rules').insert({ brand_id: brandId, name: 'Info', keywords: ['info'], replies: ['Hola'] }).select('position').single()
    expect(second.data!.position).toBe(1)
  })

  it('rechaza reglas sin palabras o sin respuestas útiles', async () => {
    const { brandId } = await brandWith()
    const noWords = await member.from('comment_rules').insert({ brand_id: brandId, name: 'x', keywords: ['🙏'], replies: ['Hola'] })
    expect(noWords.error?.message).toBe('rule_no_keywords')
    const noReplies = await member.from('comment_rules').insert({ brand_id: brandId, name: 'x', keywords: ['info'], replies: ['  '] })
    expect(noReplies.error?.message).toBe('rule_no_replies')
  })

  it('mide el largo contra la red más corta: TikTok de la marca cuando no se eligen redes', async () => {
    const { brandId } = await brandWith(['instagram', 'tiktok'])
    const long = 'a'.repeat(151)
    const all = await member.from('comment_rules').insert({ brand_id: brandId, name: 'x', keywords: ['info'], replies: [long] })
    expect(all.error?.message).toBe('rule_reply_too_long:150')
    const onlyIg = await member.from('comment_rules').insert({ brand_id: brandId, name: 'x', keywords: ['info'], replies: [long], networks: ['instagram'] })
    expect(onlyIg.error).toBeNull()
  })

  it('al activarla se renueva enabled_at; contar envíos no vuelve a validar', async () => {
    const { brandId } = await brandWith(['instagram'])
    const { data: rule } = await member.from('comment_rules').insert({ brand_id: brandId, name: 'x', keywords: ['info'], replies: ['a'.repeat(300)] }).select('id').single()
    await member.from('comment_rules').update({ enabled: true }).eq('id', rule!.id)
    const on = (await admin.from('comment_rules').select('enabled_at').eq('id', rule!.id).single()).data!
    expect(on.enabled_at).not.toBeNull()
    // Conectar TikTok después no rompe nada hasta que se edite la regla.
    await admin.from('social_accounts').insert({ brand_id: brandId, network: 'tiktok', external_id: randomUUID(), display_name: '@tt' })
    const bump = await admin.from('comment_rules').update({ next_reply: 5, sent_count: 1 }).eq('id', rule!.id)
    expect(bump.error).toBeNull()
  })

  it('el equipo no toca contadores; quien no es del equipo no ve reglas', async () => {
    const { brandId } = await brandWith()
    const { data: rule } = await member.from('comment_rules').insert({ brand_id: brandId, name: 'x', keywords: ['info'], replies: ['Hola'] }).select('id').single()
    const counters = await member.from('comment_rules').update({ sent_count: 99 }).eq('id', rule!.id)
    expect(counters.error).not.toBeNull()
    const { data } = await outsider.from('comment_rules').select('id').eq('id', rule!.id)
    expect(data ?? []).toHaveLength(0)
  })

  it('move_comment_rule intercambia con la vecina', async () => {
    const { brandId } = await brandWith()
    const ids: string[] = []
    for (const name of ['a', 'b', 'c']) ids.push((await member.from('comment_rules').insert({ brand_id: brandId, name, keywords: [name + 'x'], replies: ['Hola'] }).select('id').single()).data!.id)
    expect((await member.rpc('move_comment_rule', { p_rule_id: ids[2]!, p_up: true })).error).toBeNull()
    const { data } = await member.from('comment_rules').select('name').eq('brand_id', brandId).order('position')
    expect(data!.map((r) => r.name)).toEqual(['a', 'c', 'b'])
    await member.rpc('move_comment_rule', { p_rule_id: ids[0]!, p_up: true }) // ya es la primera: no pasa nada
    expect((await member.from('comment_rules').select('name').eq('brand_id', brandId).order('position')).data!.map((r) => r.name)).toEqual(['a', 'c', 'b'])
  })

  it('palabras que bloquean se guardan normalizadas', async () => {
    const { brandId } = await brandWith()
    await member.from('brands').update({ auto_reply_block_words: ['Estafa', 'ESTAFA', 'Mal Servicio!'] }).eq('id', brandId)
    const { data } = await admin.from('brands').select('auto_reply_block_words').eq('id', brandId).single()
    expect(data!.auto_reply_block_words).toEqual(['estafa', 'mal servicio'])
  })
})

async function rule(brandId: string, over: Partial<Database['public']['Tables']['comment_rules']['Insert']> = {}) {
  const { data, error } = await admin.from('comment_rules').insert({ brand_id: brandId, name: 'r', keywords: ['precio'], replies: ['Te escribimos por DM'], enabled: true, ...over }).select('id').single()
  if (error) throw error
  return data!.id
}
async function comment(accountId: string, brandId: string, over: Record<string, unknown> = {}) {
  const row = { social_account_id: accountId, brand_id: brandId, external_comment_id: randomUUID(), external_post_id: 'p1', author_name: 'ana', text: '¿Precio?', commented_at: new Date().toISOString(), ...over }
  const { data, error } = await admin.from('post_comments').insert(row).select('id, auto_state, auto_rule_id, auto_reply_text, auto_queued_at').single()
  if (error) throw error
  return { ...data!, row }
}

describe('disparador de respuesta automática', () => {
  it('encola con la variante y el nombre ya puestos', async () => {
    const { brandId, accounts } = await brandWith()
    const id = await rule(brandId, { replies: ['Hola {nombre}, te escribimos', 'Gracias {nombre}!'] })
    const a = await comment(accounts.instagram!, brandId)
    expect(a).toMatchObject({ auto_state: 'queued', auto_rule_id: id, auto_reply_text: 'Hola ana, te escribimos' })
    expect(a.auto_queued_at).not.toBeNull()
    const b = await comment(accounts.instagram!, brandId, { author_name: null })
    expect(b.auto_reply_text).toBe('Gracias !')
    const c = await comment(accounts.instagram!, brandId)
    expect(c.auto_reply_text).toBe('Hola ana, te escribimos')
  })

  it('palabra completa, sin importar acentos ni mayúsculas; frases', async () => {
    const { brandId, accounts } = await brandWith()
    await rule(brandId, { keywords: ['info', 'cuanto cuesta'] })
    expect((await comment(accounts.instagram!, brandId, { text: 'Quiero INFO!!' })).auto_state).toBe('queued')
    expect((await comment(accounts.instagram!, brandId, { text: 'más información por favor' })).auto_state).toBeNull()
    expect((await comment(accounts.instagram!, brandId, { text: '¿Cuánto   cuesta?' })).auto_state).toBe('queued')
  })

  it('no responde: marca apagada, palabra que bloquea, propios, leídos, anteriores a activar, pausada', async () => {
    const off = await brandWith(['instagram'], false)
    await rule(off.brandId)
    expect((await comment(off.accounts.instagram!, off.brandId)).auto_state).toBeNull()

    const { brandId, accounts } = await brandWith()
    await admin.from('brands').update({ auto_reply_block_words: ['estafa'] }).eq('id', brandId)
    const ruleId = await rule(brandId)
    const ig = accounts.instagram!
    expect((await comment(ig, brandId, { text: 'Precio? esto es una ESTAFA' })).auto_state).toBeNull()
    expect((await comment(ig, brandId, { is_own: true })).auto_state).toBeNull()
    expect((await comment(ig, brandId, { status: 'read' })).auto_state).toBeNull()
    expect((await comment(ig, brandId, { commented_at: new Date(Date.now() - 3600_000).toISOString() })).auto_state).toBeNull()
    await admin.from('comment_rules').update({ enabled: false }).eq('id', ruleId)
    expect((await comment(ig, brandId)).auto_state).toBeNull()
  })

  it('filtros: red, origen, publicación y largo; gana la primera por posición', async () => {
    const { brandId, accounts } = await brandWith(['instagram', 'facebook'])
    const ig = accounts.instagram!
    const fb = accounts.facebook!
    const onlyFb = await rule(brandId, { networks: ['facebook'] })
    const ads = await rule(brandId, { origin: 'anuncios' })
    const post = await rule(brandId, { post_keys: [`${ig}|p9`] })
    const short = await rule(brandId, { max_length: 10 })
    expect((await comment(fb, brandId)).auto_rule_id).toBe(onlyFb)
    await admin.from('comment_posts').insert({ social_account_id: ig, brand_id: brandId, external_post_id: 'ad1', published_at: new Date().toISOString(), is_ad: true })
    expect((await comment(ig, brandId, { external_post_id: 'ad1' })).auto_rule_id).toBe(ads)
    expect((await comment(ig, brandId, { external_post_id: 'p9' })).auto_rule_id).toBe(post)
    expect((await comment(ig, brandId, { text: 'precio?' })).auto_rule_id).toBe(short)
    expect((await comment(ig, brandId, { text: 'precio de todo por favor gracias' })).auto_state).toBeNull()
  })

  it('una relectura del mismo comentario no gasta variante ni cambia nada', async () => {
    const { brandId, accounts } = await brandWith()
    const id = await rule(brandId, { replies: ['uno', 'dos'] })
    const first = await comment(accounts.instagram!, brandId)
    const again = await admin.from('post_comments').upsert({ ...first.row, text: 'otra cosa precio' }, { onConflict: 'social_account_id,external_comment_id', ignoreDuplicates: true })
    expect(again.error).toBeNull()
    const { data } = await admin.from('comment_rules').select('next_reply').eq('id', id).single()
    expect(data!.next_reply).toBe(1)
  })

  it('la caja de prueba ignora interruptor y pausa, y dice por qué no', async () => {
    const { brandId, accounts } = await brandWith(['instagram'], false)
    const id = await rule(brandId, { enabled: false })
    await admin.from('brands').update({ auto_reply_block_words: ['estafa'] }).eq('id', brandId)
    const test = (text: string) => member.rpc('match_comment_rule', { p_brand_id: brandId, p_network: 'instagram', p_is_ad: false, p_post_key: `${accounts.instagram}|p1`, p_text: text, p_at: new Date().toISOString(), p_preview: true })
    expect((await test('precio?')).data).toEqual([{ rule_id: id, reason: 'match' }])
    expect((await test('hola')).data).toEqual([{ rule_id: null, reason: 'no_match' }])
    expect((await test('precio estafa')).data).toEqual([{ rule_id: null, reason: 'blocked:estafa' }])
  })
})

const state = async (id: string) => (await admin.from('post_comments').select('auto_state, auto_error, notified_at').eq('id', id).single()).data!

describe('claim_auto_replies y finish_auto_reply', () => {
  it('toma los más viejos, los pasa a sending y cierra cada resultado', async () => {
    const { brandId, accounts } = await brandWith()
    const ruleId = await rule(brandId)
    const a = await comment(accounts.instagram!, brandId)
    const b = await comment(accounts.instagram!, brandId)
    const { data: claimed, error } = await admin.rpc('claim_auto_replies', { p_limit: 500 })
    expect(error).toBeNull()
    const mine = (claimed ?? []).filter((c) => c.id === a.id || c.id === b.id)
    expect(mine).toHaveLength(2)
    expect(mine[0]).toMatchObject({ auto_rule_id: ruleId, auto_reply_text: 'Te escribimos por DM' })
    expect((await state(a.id)).auto_state).toBe('sending')

    await admin.rpc('finish_auto_reply', { p_comment_id: a.id, p_outcome: 'sent' })
    expect((await state(a.id)).auto_state).toBe('sent')
    expect((await state(a.id)).notified_at).not.toBeNull()
    const r = (await admin.from('comment_rules').select('sent_count, last_sent_at').eq('id', ruleId).single()).data!
    expect(r.sent_count).toBe(1)
    expect(r.last_sent_at).not.toBeNull()

    await admin.rpc('finish_auto_reply', { p_comment_id: b.id, p_outcome: 'failed', p_error: 'La red rechazó la respuesta: x' })
    expect(await state(b.id)).toMatchObject({ auto_state: 'failed', auto_error: 'La red rechazó la respuesta: x', notified_at: null })
    // Repetir el cierre no hace nada: solo se cierra lo que está en sending.
    await admin.rpc('finish_auto_reply', { p_comment_id: b.id, p_outcome: 'sent' })
    expect((await state(b.id)).auto_state).toBe('failed')
  })

  it('retry vuelve a la cola; answered cancela sin aviso; verify queda para revisar', async () => {
    const { brandId, accounts } = await brandWith()
    await rule(brandId)
    const [a, b, c] = [await comment(accounts.instagram!, brandId), await comment(accounts.instagram!, brandId), await comment(accounts.instagram!, brandId)]
    await admin.rpc('claim_auto_replies', { p_limit: 500 })
    await admin.rpc('finish_auto_reply', { p_comment_id: a.id, p_outcome: 'retry' })
    await admin.rpc('finish_auto_reply', { p_comment_id: b.id, p_outcome: 'answered', p_error: 'Ya se respondió este comentario.' })
    await admin.rpc('finish_auto_reply', { p_comment_id: c.id, p_outcome: 'verify', p_error: 'No sabemos si salió.' })
    expect((await state(a.id)).auto_state).toBe('queued')
    expect(await state(b.id)).toMatchObject({ auto_state: 'cancelled' })
    expect((await state(b.id)).notified_at).not.toBeNull()
    expect((await state(c.id)).auto_state).toBe('verify')
  })

  it('cancela si la marca se apagó, la regla se pausó o borró, o pasaron 24 h; no toma cuentas con cuota alta', async () => {
    const off = await brandWith()
    await rule(off.brandId)
    const x = await comment(off.accounts.instagram!, off.brandId)
    await admin.from('brands').update({ auto_replies_enabled: false }).eq('id', off.brandId)

    const { brandId, accounts } = await brandWith()
    const paused = await rule(brandId)
    const y = await comment(accounts.instagram!, brandId)
    await admin.from('comment_rules').update({ enabled: false }).eq('id', paused)
    const gone = await rule(brandId, { keywords: ['info'] })
    const z = await comment(accounts.instagram!, brandId, { text: 'info' })
    await admin.from('comment_rules').delete().eq('id', gone)
    const live = await rule(brandId, { keywords: ['hola'] })
    const old = await comment(accounts.instagram!, brandId, { text: 'hola' })
    await admin.from('post_comments').update({ auto_queued_at: new Date(Date.now() - 25 * 3600_000).toISOString() }).eq('id', old.id)
    expect(live).toBeTruthy()

    const quota = await brandWith()
    await rule(quota.brandId)
    const q = await comment(quota.accounts.instagram!, quota.brandId)
    await admin.from('social_accounts').update({ quota_high_until: new Date(Date.now() + 3600_000).toISOString() }).eq('id', quota.accounts.instagram!)

    const { data } = await admin.rpc('claim_auto_replies', { p_limit: 500 })
    const ids = (data ?? []).map((c) => c.id)
    for (const id of [x.id, y.id, z.id, old.id, q.id]) expect(ids).not.toContain(id)
    expect(await state(x.id)).toMatchObject({ auto_state: 'cancelled', auto_error: 'Las respuestas automáticas de la marca están apagadas.' })
    expect(await state(y.id)).toMatchObject({ auto_state: 'cancelled', auto_error: 'La regla está pausada.' })
    expect(await state(z.id)).toMatchObject({ auto_state: 'cancelled', auto_error: 'La regla se borró.' })
    expect(await state(old.id)).toMatchObject({ auto_state: 'cancelled', auto_error: 'Pasaron más de 24 horas sin poder enviarla.' })
    expect((await state(q.id)).auto_state).toBe('queued')
  })

  it('lo que se quedó en sending más de 10 minutos pasa a verify', async () => {
    const { brandId, accounts } = await brandWith()
    await rule(brandId)
    const a = await comment(accounts.instagram!, brandId)
    await admin.from('post_comments').update({ auto_state: 'sending', auto_claimed_at: new Date(Date.now() - 11 * 60_000).toISOString() }).eq('id', a.id)
    await admin.rpc('claim_auto_replies', { p_limit: 500 })
    expect(await state(a.id)).toMatchObject({ auto_state: 'verify', auto_error: 'El envío se interrumpió; revisa en la red si salió.' })
  })

  it('el equipo no puede tomar ni cerrar respuestas automáticas', async () => {
    expect((await member.rpc('claim_auto_replies', { p_limit: 1 })).error).not.toBeNull()
  })
})

describe('Telegram y Bandeja con respuestas automáticas', () => {
  it('Telegram no ve lo que va en camino, salió o espera revisión; sí lo fallido y cancelado', async () => {
    const { brandId, accounts } = await brandWith()
    await rule(brandId)
    const queued = await comment(accounts.instagram!, brandId)
    const failed = await comment(accounts.instagram!, brandId)
    await admin.from('post_comments').update({ auto_state: 'failed', auto_error: 'x' }).eq('id', failed.id)
    const plain = await comment(accounts.instagram!, brandId, { text: 'hola' })
    const { data } = await admin.from('telegram_pending_comments').select('id, auto_state').in('id', [queued.id, failed.id, plain.id])
    expect(new Map((data ?? []).map((r) => [r.id, r.auto_state]))).toEqual(new Map([[failed.id, 'failed'], [plain.id, null]]))
  })

  it('filtro "automaticas" de la Bandeja', async () => {
    const { brandId, accounts } = await brandWith()
    await rule(brandId)
    await comment(accounts.instagram!, brandId, { external_post_id: 'auto-post' })
    await comment(accounts.instagram!, brandId, { external_post_id: 'plain-post', text: 'hola' })
    const { data } = await member.rpc('inbox_matching_posts', { p_account_ids: [accounts.instagram!], p_status: 'todos', p_origin: 'automaticas', p_limit: 10 })
    expect((data ?? []).map((r) => r.external_post_id)).toEqual(['auto-post'])
  })
})
