import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@programador/db'
import { GraphError, ZernioError } from '@programador/publishers'
import { replyToComment, type ReplySender } from '../src/reply'

const now = new Date('2026-11-01T15:00:00Z')
type Row = Record<string, unknown>

function fakeDb(over: { comment?: Row; account?: Row; secret?: string | null; claimed?: boolean; saveError?: boolean } = {}) {
  const comment: Row = { id: 'c', social_account_id: 'acc', brand_id: 'brand', external_comment_id: 'ext-c', external_post_id: 'post', parent_external_id: null, is_own: false, status: 'new', reply_claimed_at: null, auto_state: null, ...over.comment }
  const account: Row = { id: 'acc', network: 'facebook', external_id: 'page', display_name: 'Marca', status: 'active', access_token_secret_id: 'sec', meta: {}, ...over.account }
  const inserted: Row[] = []
  const log: string[] = []
  const claimFilters: string[] = []
  const db = {
    from(table: string) {
      const filters: [string, unknown][] = []
      let change: Row | null = null
      const q = {
        select: () => q,
        eq(c: string, v: unknown) { filters.push([c, v]); return q },
        or(v: string) { claimFilters.push(v); return q },
        update(v: Row) { change = v; return q },
        upsert: async (row: Row, opts: Row) => {
          log.push('own')
          if (over.saveError) return { error: { message: 'x' } }
          inserted.push({ ...row, opts })
          return { error: null }
        },
        maybeSingle: async () => ({ data: table === 'post_comments' ? comment : account, error: null }),
        then(resolve: (r: unknown) => void) {
          if (table === 'social_accounts' && change) { if (filters.every(([c, v]) => account[c] === v)) Object.assign(account, change); return resolve({ data: [], error: null }) }
          if (change && 'reply_claimed_at' in change && change.reply_claimed_at !== null) {
            log.push('claim')
            if (over.claimed) return resolve({ data: [], error: null })
            Object.assign(comment, change)
            return resolve({ data: [{ id: 'c', status: comment.status, auto_state: comment.auto_state }], error: null })
          }
          log.push(change && 'status' in change ? 'answered' : 'release')
          if (over.saveError && change && 'status' in change) return resolve({ data: null, error: { message: 'x' } })
          Object.assign(comment, change)
          resolve({ data: [{ id: 'c' }], error: null })
        },
      }
      return q
    },
    rpc: async () => ({ data: over.secret === undefined ? 'TOKEN' : over.secret, error: null }),
  }
  return { db: db as unknown as Db, comment, account, inserted, log, claimFilters }
}

const send = (impl: ReplySender = vi.fn(async () => ({ externalId: 'nuevo' }))) => vi.fn(impl)
const reply = (fake: ReturnType<typeof fakeDb>, s: ReplySender, text = '  Gracias  ', allowAgain = false) => replyToComment({ service: fake.db, send: s, now }, { commentId: 'c', text, userId: 'user', allowAgain })

describe('replyToComment', () => {
  it('envía con el token del servidor, guarda la respuesta y marca el comentario', async () => {
    const fake = fakeDb()
    const s = send()
    expect(await reply(fake, s)).toEqual({ ok: true })
    expect(s).toHaveBeenCalledWith(expect.objectContaining({ network: 'facebook', token: 'TOKEN', targetId: 'ext-c', postId: 'post', text: 'Gracias', accountExternalId: 'page', meta: {} }))
    expect(fake.inserted[0]).toMatchObject({ social_account_id: 'acc', brand_id: 'brand', external_comment_id: 'nuevo', external_post_id: 'post', parent_external_id: 'ext-c', author_name: 'Marca', text: 'Gracias', is_own: true, status: 'read', notified_at: now.toISOString(), replied_by: 'user' })
    expect(fake.comment).toMatchObject({ status: 'answered', replied_by: 'user', replied_at: now.toISOString(), reply_claimed_at: null })
    expect(fake.log).toEqual(['claim', 'own', 'answered'])
  })

  it('ya respondido: no sale una segunda respuesta pública y libera la reserva', async () => {
    const fake = fakeDb({ comment: { status: 'answered' } })
    const s = send()
    expect(await reply(fake, s)).toMatchObject({ ok: false, alreadyAnswered: true, error: expect.stringMatching(/Ya se respondió/) })
    expect(s).not.toHaveBeenCalled()
    expect(fake.comment.reply_claimed_at).toBeNull()
  })

  it('ya respondido, con la confirmación explícita: sí sale', async () => {
    const fake = fakeDb({ comment: { status: 'answered' } })
    const s = send()
    expect(await reply(fake, s, 'Otra', true)).toEqual({ ok: true })
    expect(s).toHaveBeenCalledTimes(1)
  })

  it('en Instagram responder a una respuesta va al comentario principal', async () => {
    const fake = fakeDb({ comment: { parent_external_id: 'raiz' }, account: { network: 'instagram' } })
    const s = send()
    await reply(fake, s)
    expect(s.mock.calls[0]![0].targetId).toBe('raiz')
    expect(fake.inserted[0]).toMatchObject({ parent_external_id: 'raiz' })
  })

  it('en Facebook responde al comentario elegido', async () => {
    const fake = fakeDb({ comment: { parent_external_id: 'raiz' } })
    const s = send()
    await reply(fake, s)
    expect(s.mock.calls[0]![0].targetId).toBe('ext-c')
  })

  it('el mismo texto al mismo comentario lleva la misma llave de idempotencia', async () => {
    const s = send()
    await reply(fakeDb(), s, 'Hola')
    await reply(fakeDb(), s, 'Hola')
    await reply(fakeDb(), s, 'Otro')
    const keys = s.mock.calls.map(([a]) => a.idempotencyKey)
    expect(keys[0]).toBe(keys[1])
    expect(keys[2]).not.toBe(keys[0])
  })

  it.each([
    ['vacío', '   ', {}],
    ['más largo que TikTok', 'x'.repeat(151), { account: { network: 'tiktok' } }],
  ])('rechaza texto %s sin enviar ni reservar', async (_n, text, over) => {
    const fake = fakeDb(over as never)
    const s = send()
    expect((await reply(fake, s, text as string)).ok).toBe(false)
    expect(s).not.toHaveBeenCalled()
    expect(fake.log).toEqual([])
  })

  it('no responde a un comentario propio ni con la cuenta pausada', async () => {
    const s = send()
    expect((await reply(fakeDb({ comment: { is_own: true } }), s)).ok).toBe(false)
    expect((await reply(fakeDb({ account: { status: 'needs_reconnect' } }), s)).ok).toBe(false)
    expect((await reply(fakeDb({ secret: null }), s)).ok).toBe(false)
    expect(s).not.toHaveBeenCalled()
  })

  it('si otro envío está en curso, no sale doble', async () => {
    const fake = fakeDb({ claimed: true })
    const s = send()
    const result = await reply(fake, s)
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/enviando/) })
    expect(s).not.toHaveBeenCalled()
    expect(fake.claimFilters[0]).toBe('reply_claimed_at.is.null,reply_claimed_at.lt.2026-11-01T14:58:00.000Z')
  })

  it.each([
    ['timeout', Object.assign(new Error('t'), { name: 'TimeoutError' })],
    ['5xx de Meta', new GraphError('caído', 500)],
    ['código 1 de Meta', new GraphError('x', 400, 1)],
    ['5xx de Zernio', new ZernioError('x', 502, null)],
  ])('resultado ambiguo (%s): pide revisar y conserva la reserva', async (_n, err) => {
    const fake = fakeDb()
    const result = await reply(fake, send(async () => { throw err }))
    expect(result).toMatchObject({ ok: false, verify: true })
    expect(fake.comment.reply_claimed_at).toBe(now.toISOString())
    expect(fake.comment.status).toBe('new')
    expect(fake.inserted).toEqual([])
  })

  it('rechazo claro: libera para reintentar y no marca nada', async () => {
    const fake = fakeDb()
    const result = await reply(fake, send(async () => { throw new GraphError('Comment hidden', 400, 100) }))
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('Comment hidden') })
    expect(result).not.toHaveProperty('verify', true)
    expect(fake.comment).toMatchObject({ reply_claimed_at: null, status: 'new' })
  })

  it('el error no filtra el token', async () => {
    const result = await reply(fakeDb(), send(async () => { throw new GraphError('mal access_token=TOKEN y TOKEN', 400, 100) }))
    expect(JSON.stringify(result)).not.toContain('TOKEN')
  })

  it('token rechazado: pide reconectar con el guard del secreto', async () => {
    const fake = fakeDb()
    const result = await reply(fake, send(async () => { throw new GraphError('x', 400, 190) }))
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/[Rr]econecta/) })
    expect(fake.account.status).toBe('needs_reconnect')
  })

  it('token rechazado, pero ya reconectada: no se pausa', async () => {
    const fake = fakeDb()
    await reply(fake, send(async () => { fake.account.access_token_secret_id = 'otro'; throw new GraphError('x', 400, 190) }))
    expect(fake.account.status).toBe('active')
  })

  it('límite de Meta: pide esperar y libera', async () => {
    const fake = fakeDb()
    const result = await reply(fake, send(async () => { throw new GraphError('x', 400, 4) }))
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/esperar/) })
    expect(fake.comment.reply_claimed_at).toBeNull()
  })

  it('falta de permiso: lo dice sin pausar la cuenta', async () => {
    const fake = fakeDb()
    const result = await reply(fake, send(async () => { throw new GraphError('x', 403, 200) }))
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/permiso/) })
    expect(fake.account.status).toBe('active')
  })

  it('Zernio sin bandeja: aviso claro', async () => {
    const result = await reply(fakeDb({ account: { network: 'tiktok' } }), send(async () => { throw new ZernioError('x', 403, null) }))
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/Zernio/) })
  })

  it('salió pero no se pudo guardar: lo dice y no invita a reenviar', async () => {
    const result = await reply(fakeDb({ saveError: true }), send())
    expect(result).toMatchObject({ ok: true, warning: expect.stringMatching(/sincronización/) })
  })

  it('salió sin id: marca respondido y avisa', async () => {
    const fake = fakeDb()
    const result = await reply(fake, send(async () => ({ externalId: null })))
    expect(result).toMatchObject({ ok: true, warning: expect.stringMatching(/sincronización/) })
    expect(fake.inserted).toEqual([])
    expect(fake.comment.status).toBe('answered')
  })
})

describe('replyToComment y las respuestas automáticas', () => {
  it('a mano no se responde lo que una regla tiene en cola o enviando', async () => {
    for (const auto_state of ['queued', 'sending']) {
      const fake = fakeDb({ comment: { auto_state } })
      const s = send()
      expect(await reply(fake, s)).toEqual({ ok: false, error: 'Una regla automática lo está respondiendo.' })
      expect(s).not.toHaveBeenCalled()
      expect(fake.log).toEqual(['claim', 'release'])
    }
  })

  it('el worker envía con userId null y deja la respuesta propia marcada con la regla', async () => {
    const fake = fakeDb({ comment: { auto_state: 'sending' } })
    const s = send()
    const result = await replyToComment({ service: fake.db, send: s, now }, { commentId: 'c', text: 'Te escribimos', userId: null, auto: { ruleId: 'regla' } })
    expect(result).toEqual({ ok: true })
    expect(fake.inserted[0]).toMatchObject({ is_own: true, replied_by: null, auto_rule_id: 'regla' })
    expect(fake.comment).toMatchObject({ status: 'answered', replied_by: null })
  })

  it('el worker no envía si ya no está en sending', async () => {
    const fake = fakeDb({ comment: { auto_state: 'cancelled' } })
    const s = send()
    const result = await replyToComment({ service: fake.db, send: s, now }, { commentId: 'c', text: 'x', userId: null, auto: { ruleId: 'regla' } })
    expect(result.ok).toBe(false)
    expect(s).not.toHaveBeenCalled()
  })

  it('marca para reintentar: límite de Meta, Zernio 429 y otro envío en curso', async () => {
    const rate = await reply(fakeDb(), send(async () => { throw new GraphError('limit', 400, 4) }))
    expect(rate).toMatchObject({ ok: false, retry: true })
    const zernio = await reply(fakeDb({ account: { network: 'tiktok' } }), send(async () => { throw new ZernioError('x', 429, null) }))
    expect(zernio).toMatchObject({ ok: false, retry: true })
    const busy = await reply(fakeDb({ claimed: true }), send())
    expect(busy).toMatchObject({ ok: false, retry: true })
  })
})
