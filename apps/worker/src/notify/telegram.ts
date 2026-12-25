import { sanitize } from '@programador/publishers'

const MAX_TEXT = 4096
const MAX_CAPTION = 1024
// Telegram: 1 por segundo en un chat y 20 por minuto en un grupo. 3.1 s cumple los dos.
const PACE_MS = 3100
const TIMEOUT_MS = 10_000
const MEDIA_TIMEOUT_MS = 30_000
const AMBIGUOUS_PAUSE_MS = 15 * 60_000
const MAX_WAIT_S = 60
const MAX_RATE_RETRIES = 2

/** retry: no salió, se puede reintentar. ambiguous: no se sabe. bad_message: Telegram rechaza este mensaje. */
export type TelegramFailure = 'retry' | 'ambiguous' | 'bad_message'

export class TelegramError extends Error {
  constructor(message: string, readonly kind: TelegramFailure) {
    super(message)
    this.name = 'TelegramError'
  }
}

export interface TelegramMediaInput {
  kind: 'image' | 'video'
  url: string
  caption: string
}

export interface Telegram {
  send(text: string): Promise<void>
  sendMedia?(input: TelegramMediaInput): Promise<void>
  paused(): boolean
}

export interface TelegramOptions {
  token: string
  chatId: string
  fetch?: typeof globalThis.fetch
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  log?: Pick<Console, 'error'>
}

interface ApiReply {
  description?: unknown
  parameters?: { retry_after?: unknown; migrate_to_chat_id?: unknown }
}

/** Corta por caracteres completos: un emoji partido hace que Telegram rechace el mensaje. */
export function truncate(text: string, max: number): string {
  const chars = [...text]
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('')}…`
}

export function createTelegram({ token, chatId, fetch = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now, log = console }: TelegramOptions): Telegram {
  // La URL lleva el token: todo mensaje de error pasa por aquí y nunca se adjunta el error original.
  const clean = (message: string) => sanitize(message, token)
  let chat = chatId
  let lastSent = Number.NEGATIVE_INFINITY
  let pausedUntil = 0

  async function callApi(method: string, payload: Record<string, unknown>, timeoutMs: number): Promise<Response> {
    const wait = lastSent + PACE_MS - now()
    if (wait > 0) await sleep(wait)
    lastSent = now()
    try {
      return await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, ...payload }),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'error de red'
      if ((err as { name?: unknown } | null)?.name === 'TimeoutError') {
        pausedUntil = now() + AMBIGUOUS_PAUSE_MS
        throw new TelegramError('Telegram no respondió a tiempo', 'ambiguous')
      }
      throw new TelegramError(clean(`Sin conexión con Telegram: ${message}`), 'retry')
    }
  }

  async function deliver(method: string, payload: Record<string, unknown>, timeoutMs: number): Promise<void> {
    let rateRetries = 0
    for (;;) {
      const res = await callApi(method, payload, timeoutMs)
      if (res.ok) return
      const reply = (await res.json().catch(() => ({}))) as ApiReply
      const description = clean(typeof reply.description === 'string' ? reply.description : `HTTP ${res.status}`)
      const migrated = reply.parameters?.migrate_to_chat_id
      if (typeof migrated === 'number') {
        chat = String(migrated)
        log.error(`[telegram] el grupo pasó a supergrupo: actualiza TELEGRAM_CHAT_ID a ${chat}`)
        continue
      }
      if (res.status === 429) {
        const after = typeof reply.parameters?.retry_after === 'number' ? reply.parameters.retry_after : 5
        pausedUntil = now() + after * 1000
        if (after > MAX_WAIT_S || rateRetries >= MAX_RATE_RETRIES) throw new TelegramError(`Telegram pidió esperar ${after} s`, 'retry')
        rateRetries++
        await sleep(after * 1000)
        continue
      }
      // Un 400 que no habla del chat es culpa de este mensaje: reintentarlo taparía la cola.
      const badMessage = res.status === 400 && !/chat/i.test(description)
      throw new TelegramError(`Telegram respondió ${res.status}: ${description}`, badMessage ? 'bad_message' : 'retry')
    }
  }

  return {
    paused: () => now() < pausedUntil,
    async send(raw) {
      await deliver('sendMessage', { text: truncate(raw, MAX_TEXT), link_preview_options: { is_disabled: true } }, TIMEOUT_MS)
    },
    async sendMedia({ kind, url, caption }) {
      const method = kind === 'video' ? 'sendVideo' : 'sendPhoto'
      const mediaField = kind === 'video' ? 'video' : 'photo'
      await deliver(method, { [mediaField]: url, caption: truncate(caption, MAX_CAPTION) }, MEDIA_TIMEOUT_MS)
    },
  }
}
