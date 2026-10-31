import { describe, expect, it, vi } from 'vitest'
import { createTelegram, TelegramError } from './telegram'

const TOKEN = '123:SECRETO'
const ok = () => new Response(JSON.stringify({ ok: true, result: {} }))
const fail = (status: number, description: string, parameters?: object) => new Response(JSON.stringify({ ok: false, error_code: status, description, parameters }), { status })

function setup(responses: (Response | Error)[]) {
  let clock = 1_000_000
  const sleeps: number[] = []
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => {
    const next = responses.shift() ?? ok()
    if (next instanceof Error) throw next
    return next
  })
  const log = { error: vi.fn() }
  const telegram = createTelegram({
    token: TOKEN,
    chatId: '-100',
    fetch: fetch as unknown as typeof globalThis.fetch,
    sleep: async (ms) => { sleeps.push(ms); clock += ms },
    now: () => clock,
    log,
  })
  return { telegram, fetch, sleeps, log, advance: (ms: number) => { clock += ms } }
}
const failure = (p: Promise<unknown>) => p.then(() => { throw new Error('debió fallar') }, (e: TelegramError) => e)

describe('telegram', () => {
  it('manda texto plano al chat, sin parse_mode y sin vista previa', async () => {
    const { telegram, fetch } = setup([])
    await telegram.send('<b>hola</b>')
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`)
    expect(JSON.parse(init.body as string)).toEqual({ chat_id: '-100', text: '<b>hola</b>', link_preview_options: { is_disabled: true } })
  })

  it('recorta al máximo de Telegram sin partir un emoji', async () => {
    const { telegram, fetch } = setup([])
    await telegram.send('😀'.repeat(5000))
    const { text } = JSON.parse(fetch.mock.calls[0]![1].body as string)
    expect([...text].length).toBeLessThanOrEqual(4096)
    expect(text.endsWith('😀…')).toBe(true)
  })

  it('deja 3.1 s entre mensajes, también entre corridas', async () => {
    const { telegram, sleeps, advance } = setup([])
    await telegram.send('a')
    await telegram.send('b')
    expect(sleeps).toEqual([3100])
    advance(1000)
    await telegram.send('c')
    expect(sleeps).toEqual([3100, 2100])
    advance(10_000)
    await telegram.send('d')
    expect(sleeps).toHaveLength(2)
  })

  it('429 corto: espera retry_after y reintenta', async () => {
    const { telegram, fetch, sleeps } = setup([fail(429, 'Too Many', { retry_after: 7 })])
    await telegram.send('a')
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(sleeps).toContain(7000)
  })

  it('429 largo: no espera, se pausa y dice reintentar', async () => {
    const { telegram, fetch, advance } = setup([fail(429, 'Too Many', { retry_after: 600 })])
    expect((await failure(telegram.send('a'))).kind).toBe('retry')
    expect(telegram.paused()).toBe(true)
    advance(601_000)
    expect(telegram.paused()).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('429 repetido: se rinde tras 2 reintentos', async () => {
    const r = () => fail(429, 'Too Many', { retry_after: 1 })
    const { telegram, fetch } = setup([r(), r(), r()])
    expect((await failure(telegram.send('a'))).kind).toBe('retry')
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('tiempo agotado es ambiguo y pausa 15 minutos', async () => {
    const { telegram, advance } = setup([new DOMException('timeout', 'TimeoutError')])
    expect((await failure(telegram.send('a'))).kind).toBe('ambiguous')
    expect(telegram.paused()).toBe(true)
    advance(15 * 60_000 + 1)
    expect(telegram.paused()).toBe(false)
  })

  it.each([
    ['sin conexión', new TypeError('fetch failed'), 'retry'],
    ['500', fail(502, 'Bad Gateway'), 'retry'],
    ['token malo', fail(401, 'Unauthorized'), 'retry'],
    ['sacaron al bot', fail(403, 'Forbidden: bot was kicked'), 'retry'],
    ['chat inválido', fail(400, 'Bad Request: chat not found'), 'retry'],
    ['mensaje inválido', fail(400, 'Bad Request: message is too long'), 'bad_message'],
  ])('%s', async (_name, response, kind) => {
    const { telegram } = setup([response])
    expect((await failure(telegram.send('a'))).kind).toBe(kind)
  })

  it('el grupo pasó a supergrupo: sigue con el id nuevo y lo registra', async () => {
    const { telegram, fetch, log } = setup([fail(400, 'Bad Request: group chat was upgraded to a supergroup chat', { migrate_to_chat_id: -100999 })])
    await telegram.send('a')
    await telegram.send('b')
    expect(JSON.parse(fetch.mock.calls[1]![1].body as string).chat_id).toBe('-100999')
    expect(JSON.parse(fetch.mock.calls[2]![1].body as string).chat_id).toBe('-100999')
    expect(log.error.mock.calls[0]![0]).toContain('-100999')
  })

  it('el token nunca sale en los errores', async () => {
    const cases = [new TypeError(`fetch failed for https://api.telegram.org/bot${TOKEN}/sendMessage`), fail(400, `Bad Request: ${TOKEN}`), fail(502, `https://x/bot${TOKEN}`)]
    for (const response of cases) {
      const { telegram } = setup([response])
      const err = await failure(telegram.send('a'))
      expect(err.message).not.toContain(TOKEN)
      expect(err.cause).toBeUndefined()
    }
  })
})
