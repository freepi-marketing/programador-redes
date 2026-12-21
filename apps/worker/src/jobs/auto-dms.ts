import { readSecret, type Db, type Json } from '@programador/db'
import {
  GraphError,
  isAmbiguousMetaError,
  isMetaRateLimit,
  isMetaTokenError,
  sanitize,
  sendInstagramDm,
  type DmButton,
  type GraphClient,
  type IgDmRecipient,
  type SentDm,
} from '@programador/publishers'
import { isInstagramLogin } from '../publish/route-instagram'

export type DmOutcome = 'sent' | 'retry' | 'failed' | 'verify'

const INTERRUPTED = 'El envío del DM se interrumpió; revisa en Instagram si salió.'
/** Backoff progresivo ante límite de Meta: 3 min → 8 min → 15 min (se reinicia al primer envío exitoso). */
export const RATE_LIMIT_BACKOFF_MS = [3 * 60_000, 8 * 60_000, 15 * 60_000] as const
/** Goteo parejo por cuenta (22–28 s) para evitar ráfagas que disparan el rate limit de Meta. */
export const AUTO_DM_MIN_GAP_MS = 22_000
export const AUTO_DM_MAX_GAP_MS = 28_000
const lastAutoDmAt = new Map<string, number>()
const rateLimitStreak = new Map<string, number>()

export function resetAutoDmPacingForTests(): void {
  lastAutoDmAt.clear()
  rateLimitStreak.clear()
}

function nextRateLimitPauseMs(socialAccountId: string): number {
  const streak = rateLimitStreak.get(socialAccountId) ?? 0
  rateLimitStreak.set(socialAccountId, streak + 1)
  return RATE_LIMIT_BACKOFF_MS[Math.min(streak, RATE_LIMIT_BACKOFF_MS.length - 1)]!
}

async function waitAccountGap(
  socialAccountId: string,
  opts: { minGapMs: number; maxGapMs: number; sleep: (ms: number) => Promise<void>; now: () => number; random: () => number },
): Promise<void> {
  if (opts.minGapMs <= 0 && opts.maxGapMs <= 0) return
  const prev = lastAutoDmAt.get(socialAccountId) ?? 0
  if (prev <= 0) return
  const gap = Math.round(opts.minGapMs + opts.random() * Math.max(0, opts.maxGapMs - opts.minGapMs))
  const elapsed = opts.now() - prev
  if (elapsed < gap) await opts.sleep(gap - elapsed)
}

const isMetaPermission = (err: unknown) => err instanceof GraphError && err.code !== undefined && (err.code === 10 || (err.code >= 200 && err.code < 300))

export type DmSender = (opts: {
  accountExternalId: string
  meta: Json
  recipient: IgDmRecipient
  text: string
  buttons: readonly DmButton[]
  token: string
}) => Promise<SentDm>

export function createDmSender({ graph, instagramGraph }: { graph: GraphClient; instagramGraph: GraphClient }): DmSender {
  return ({ accountExternalId, meta, recipient, text, buttons, token }) => {
    const metaObj = meta && typeof meta === 'object' && !Array.isArray(meta) ? (meta as Record<string, unknown>) : {}
    return sendInstagramDm(isInstagramLogin(metaObj) ? instagramGraph : graph, { accountExternalId, recipient, text, buttons, token })
  }
}

function parseButtons(raw: Json | null | undefined): DmButton[] {
  if (!Array.isArray(raw)) return []
  const out: DmButton[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const title = typeof (item as Record<string, unknown>).title === 'string' ? String((item as Record<string, unknown>).title).trim() : ''
    const url = typeof (item as Record<string, unknown>).url === 'string' ? String((item as Record<string, unknown>).url).trim() : ''
    if (title && url) out.push({ title, url })
  }
  return out.slice(0, 3)
}

async function deliverDm({
  db,
  send,
  socialAccountId,
  recipient,
  text,
  buttons,
  readToken = readSecret,
  log = console,
}: {
  db: Db
  send: DmSender
  socialAccountId: string
  recipient: IgDmRecipient
  text: string | null
  buttons: Json | null
  readToken?: (db: Db, secretId: string) => Promise<string | null>
  log?: Pick<Console, 'error'>
}): Promise<{ outcome: DmOutcome; error?: string; rateLimited?: boolean }> {
  const cleanText = text?.trim() ?? ''
  if (!cleanText) return { outcome: 'failed', error: 'La regla no tenía texto para enviar por DM.' }

  const { data: account } = await db
    .from('social_accounts')
    .select('id, network, external_id, status, access_token_secret_id, meta')
    .eq('id', socialAccountId)
    .maybeSingle()
  if (!account) return { outcome: 'failed', error: 'Cuenta no encontrada.' }
  if (account.network !== 'instagram') return { outcome: 'failed', error: 'Esta red no admite DMs automáticos todavía.' }
  if (account.status !== 'active' || !account.access_token_secret_id) return { outcome: 'failed', error: 'Reconecta la cuenta desde su marca para enviar DMs.' }

  const secretId = account.access_token_secret_id
  const token = await readToken(db, secretId)
  if (!token) return { outcome: 'failed', error: 'Reconecta la cuenta desde su marca para enviar DMs.' }

  try {
    await send({
      accountExternalId: account.external_id,
      meta: account.meta,
      recipient,
      text: cleanText,
      buttons: parseButtons(buttons),
      token,
    })
    rateLimitStreak.delete(account.id)
    return { outcome: 'sent' }
  } catch (err) {
    if (isAmbiguousMetaError(err)) return { outcome: 'verify', error: INTERRUPTED }
    if (isMetaTokenError(err)) {
      await db.from('social_accounts').update({ status: 'needs_reconnect' }).eq('id', account.id).eq('access_token_secret_id', secretId)
      return { outcome: 'failed', error: 'Meta rechazó el token. Reconecta la cuenta desde su marca.' }
    }
    if (isMetaRateLimit(err)) {
      const pauseMs = nextRateLimitPauseMs(account.id)
      const until = new Date(Date.now() + pauseMs).toISOString()
      const code = err instanceof GraphError ? err.code : undefined
      const subcode = err instanceof GraphError ? err.subcode : undefined
      const status = err instanceof GraphError ? err.status : undefined
      log.error(`[auto-dms] rate limit Meta (account=${account.id}, code=${code}, subcode=${subcode}, status=${status}) -> pausa ${Math.round(pauseMs / 60_000)} min`)
      await db.from('social_accounts').update({ quota_high_until: until }).eq('id', account.id)
      return { outcome: 'retry', rateLimited: true, error: 'Meta pidió esperar por exceso de llamadas.' }
    }
    if (isMetaPermission(err)) return { outcome: 'failed', error: 'Meta no dio permiso para enviar DMs en esta cuenta. Reconéctala aceptando permisos de mensajería.' }
    const detail = err instanceof GraphError ? err.userMessage ?? err.message : err instanceof Error ? err.message : 'error desconocido'
    return { outcome: 'failed', error: `Instagram rechazó el DM: ${sanitize(detail, token)}` }
  }
}

/** Envía DMs privados encolados desde comentarios de Instagram. Nunca registra textos ni tokens. */
export async function sendCommentDms({
  db,
  send,
  limit = 3,
  log = console,
  readToken = readSecret,
  minGapMs = AUTO_DM_MIN_GAP_MS,
  maxGapMs = AUTO_DM_MAX_GAP_MS,
  sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
  now = Date.now,
  random = Math.random,
}: {
  db: Db
  send: DmSender
  limit?: number
  log?: Pick<Console, 'error'>
  readToken?: (db: Db, secretId: string) => Promise<string | null>
  minGapMs?: number
  maxGapMs?: number
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  random?: () => number
}): Promise<number> {
  const { data, error } = await db.rpc('claim_comment_dms', { p_limit: limit })
  if (error) throw error
  let sent = 0
  const pausedAccounts = new Set<string>()
  for (const row of data ?? []) {
    let res: { outcome: DmOutcome; error?: string; rateLimited?: boolean }
    if (pausedAccounts.has(row.social_account_id)) {
      res = { outcome: 'retry' }
    } else {
      await waitAccountGap(row.social_account_id, { minGapMs, maxGapMs, sleep, now, random })
      try {
        res = await deliverDm({
          db,
          send,
          socialAccountId: row.social_account_id,
          recipient: { comment_id: row.external_comment_id },
          text: row.dm_text,
          buttons: row.dm_buttons,
          readToken,
          log,
        })
        lastAutoDmAt.set(row.social_account_id, now())
        if (res.rateLimited) pausedAccounts.add(row.social_account_id)
      } catch (err) {
        log.error('[auto-dms] error inesperado en comentario', row.id, err instanceof Error ? err.name : 'desconocido')
        res = { outcome: 'verify', error: INTERRUPTED }
      }
    }
    const { error: finishError } = await db.rpc('finish_comment_dm', {
      p_comment_id: row.id,
      p_outcome: res.outcome,
      p_error: res.outcome === 'sent' ? undefined : res.error,
    })
    if (finishError) log.error('[auto-dms] no se pudo cerrar comentario', row.id, finishError.message)
    if (res.outcome === 'sent') sent++
  }
  return sent
}

/** Envía DMs encolados desde respuestas o menciones en Historias de Instagram. */
export async function sendStoryDms({
  db,
  send,
  limit = 3,
  log = console,
  readToken = readSecret,
  minGapMs = AUTO_DM_MIN_GAP_MS,
  maxGapMs = AUTO_DM_MAX_GAP_MS,
  sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
  now = Date.now,
  random = Math.random,
}: {
  db: Db
  send: DmSender
  limit?: number
  log?: Pick<Console, 'error'>
  readToken?: (db: Db, secretId: string) => Promise<string | null>
  minGapMs?: number
  maxGapMs?: number
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  random?: () => number
}): Promise<number> {
  const { data, error } = await db.rpc('claim_story_dms', { p_limit: limit })
  if (error) throw error
  let sent = 0
  const pausedAccounts = new Set<string>()
  for (const row of data ?? []) {
    let res: { outcome: DmOutcome; error?: string; rateLimited?: boolean }
    if (pausedAccounts.has(row.social_account_id)) {
      res = { outcome: 'retry' }
    } else {
      await waitAccountGap(row.social_account_id, { minGapMs, maxGapMs, sleep, now, random })
      try {
        res = await deliverDm({
          db,
          send,
          socialAccountId: row.social_account_id,
          recipient: { id: row.sender_igsid },
          text: row.dm_text,
          buttons: row.dm_buttons,
          readToken,
          log,
        })
        lastAutoDmAt.set(row.social_account_id, now())
        if (res.rateLimited) pausedAccounts.add(row.social_account_id)
      } catch (err) {
        log.error('[auto-dms] error inesperado en historia', row.id, err instanceof Error ? err.name : 'desconocido')
        res = { outcome: 'verify', error: INTERRUPTED }
      }
    }
    const { error: finishError } = await db.rpc('finish_story_dm', {
      p_event_id: row.id,
      p_outcome: res.outcome,
      p_error: res.outcome === 'sent' ? undefined : res.error,
    })
    if (finishError) log.error('[auto-dms] no se pudo cerrar historia', row.id, finishError.message)
    if (res.outcome === 'sent') sent++
  }
  return sent
}
