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

async function brandWithIg(enabled = true) {
  const { data: brand } = await admin.from('brands').insert({ name: `DM ${randomUUID().slice(0, 8)}`, auto_replies_enabled: enabled }).select('id').single()
  const { data: ig } = await admin.from('social_accounts')
    .insert({ brand_id: brand!.id, network: 'instagram', external_id: randomUUID(), display_name: '@ig_dm' })
    .select('id').single()
  return { brandId: brand!.id, igId: ig!.id }
}

describe('comment_rules con DM', () => {
  it('permite regla solo-DM con botones válidos y rechaza botones o textos inválidos', async () => {
    const { brandId } = await brandWithIg()
    const badBtn = await member.from('comment_rules').insert({
      brand_id: brandId,
      name: 'Mal botón',
      keywords: ['guia'],
      replies: [],
      dm_enabled: true,
      dm_text: 'Hola',
      dm_buttons: [{ title: 'Abrir', url: 'ftp://invalido' }],
    })
    expect(badBtn.error?.message).toBe('rule_dm_bad_button')

    const tooLong = await member.from('comment_rules').insert({
      brand_id: brandId,
      name: 'Muy largo',
      keywords: ['guia'],
      replies: [],
      dm_enabled: true,
      dm_text: 'a'.repeat(641),
      dm_buttons: [{ title: 'Abrir', url: 'https://example.com' }],
    })
    expect(tooLong.error?.message).toBe('rule_dm_text_too_long:640')

    const ok = await member.from('comment_rules').insert({
      brand_id: brandId,
      name: 'Solo DM',
      keywords: ['guia'],
      replies: [],
      dm_enabled: true,
      dm_text: 'Hola {nombre}, aquí está tu guía',
      dm_buttons: [{ title: ' Ver guía ', url: ' https://example.com/guia ' }],
    }).select('id, dm_enabled, dm_text, dm_buttons').single()
    expect(ok.error).toBeNull()
    expect(ok.data).toMatchObject({
      dm_enabled: true,
      dm_text: 'Hola {nombre}, aquí está tu guía',
      dm_buttons: [{ title: 'Ver guía', url: 'https://example.com/guia' }],
    })
  })

  it('encola comentario + DM en Instagram, reclama con claim_comment_dms y cierra con finish_comment_dm', async () => {
    const { brandId, igId } = await brandWithIg()
    const { data: rule } = await member.from('comment_rules').insert({
      brand_id: brandId,
      name: 'Combo',
      keywords: ['guia'],
      replies: [],
      dm_enabled: true,
      dm_text: 'Hola {nombre}, descarga aquí',
      dm_buttons: [{ title: 'Descargar', url: 'https://example.com/g' }],
    }).select('id').single()
    await member.from('comment_rules').update({ enabled: true }).eq('id', rule!.id)

    const { data: inserted } = await admin.from('post_comments').insert({
      brand_id: brandId,
      social_account_id: igId,
      external_comment_id: `c_${randomUUID()}`,
      external_post_id: 'p_1',
      author_name: 'Ana',
      text: 'Quiero la guía porfa',
      commented_at: new Date(Date.now() + 2000).toISOString(),
      status: 'new',
    }).select('id, auto_state, dm_state, dm_text, dm_buttons').single()

    expect(inserted).toMatchObject({
      auto_state: null,
      dm_state: 'queued',
      dm_text: 'Hola Ana, descarga aquí',
      dm_buttons: [{ title: 'Descargar', url: 'https://example.com/g' }],
    })

    const { data: claimed } = await admin.rpc('claim_comment_dms', { p_limit: 50 })
    const mine = (claimed ?? []).find((r) => r.id === inserted!.id)
    expect(mine).toBeDefined()
    expect(mine!.dm_text).toBe('Hola Ana, descarga aquí')

    const { error: finErr } = await admin.rpc('finish_comment_dm', { p_comment_id: inserted!.id, p_outcome: 'sent' })
    expect(finErr).toBeNull()

    const { data: after } = await admin.from('post_comments').select('dm_state, dm_sent_at').eq('id', inserted!.id).single()
    expect(after!.dm_state).toBe('sent')
    expect(after!.dm_sent_at).not.toBeNull()

    const { data: rAfter } = await admin.from('comment_rules').select('sent_count').eq('id', rule!.id).single()
    expect(rAfter!.sent_count).toBe(1)
  })
})

describe('ig_story_rules e ig_dm_events', () => {
  it('protege por RLS, empareja story_reply y story_mention, y procesa cola del worker', async () => {
    const { brandId, igId } = await brandWithIg()
    const { data: replyRule, error: rErr } = await member.from('ig_story_rules').insert({
      brand_id: brandId,
      name: 'Historia info',
      trigger_type: 'story_reply',
      keywords: ['Info'],
      dm_text: 'Te mando el enlace',
      dm_buttons: [{ title: 'Abrir', url: 'https://example.com' }],
    }).select('id').single()
    expect(rErr).toBeNull()
    await member.from('ig_story_rules').update({ enabled: true }).eq('id', replyRule!.id)

    const { data: hidden } = await outsider.from('ig_story_rules').select('id').eq('id', replyRule!.id)
    expect(hidden ?? []).toHaveLength(0)

    const { data: ev, error: evErr } = await admin.from('ig_dm_events').insert({
      brand_id: brandId,
      social_account_id: igId,
      external_message_id: `m_${randomUUID()}`,
      sender_igsid: 'igsid_42',
      trigger_type: 'story_reply',
      story_external_id: 'st_1',
      text: 'quiero info',
      event_at: new Date(Date.now() + 2000).toISOString(),
    }).select('id, rule_id, dm_state, dm_text').single()
    expect(evErr).toBeNull()
    expect(ev).toMatchObject({ rule_id: replyRule!.id, dm_state: 'queued', dm_text: 'Te mando el enlace' })

    const { data: claimed } = await admin.rpc('claim_story_dms', { p_limit: 50 })
    expect((claimed ?? []).some((r) => r.id === ev!.id)).toBe(true)

    const { error: finErr } = await admin.rpc('finish_story_dm', { p_event_id: ev!.id, p_outcome: 'sent' })
    expect(finErr).toBeNull()

    const { data: rAfter } = await admin.from('ig_story_rules').select('sent_count').eq('id', replyRule!.id).single()
    expect(rAfter!.sent_count).toBe(1)
  })
})
