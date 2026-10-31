import type { Db } from '@programador/db'
import { sanitize } from '@programador/publishers'
import { TelegramError, truncate, type Telegram } from '../notify/telegram'

const MAX_PER_RUN = 20
const MAX_COMMENTS_READ = 500
const COMMENTS_BEFORE_SUMMARY = 5
const MAX_FREE_TEXT = 500
const NETWORKS: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube' }
const MILESTONES: Record<number, string> = { 100: '100', 500: '500', 1000: '1 mil', 5000: '5 mil', 10000: '10 mil', 50000: '50 mil', 100000: '100 mil' }
const TARGET_TITLE: Record<string, string> = { target_published: 'Publicado', target_failed: 'Falló la publicación', target_review: 'Revisar: no se sabe si salió' }

interface Deps {
  db: Db
  telegram: Telegram
  siteUrl?: string
  log?: Pick<Console, 'error' | 'log'>
}

const lines = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join('\n')
const count = (n: number | null) => (n === null ? 'sin dato' : String(n))

/** Envía los avisos pendientes. Nunca lanza por Telegram: el peor caso es que salgan después. */
export async function notifyTelegram({ db, telegram, siteUrl, log = console }: Deps): Promise<void> {
  if (telegram.paused()) return
  const { data: first, error: prepareError } = await db.rpc('telegram_prepare')
  if (prepareError) throw prepareError
  if (first) {
    log.log('[telegram] activado: lo que ya existía queda como avisado')
    return
  }

  const panel = (path: string) => (siteUrl ? `${siteUrl.replace(/\/+$/, '')}${path}` : null)
  const who = (r: { brand: string | null; network: string | null }) => [`Marca: ${r.brand}`, `Red: ${NETWORKS[r.network ?? ''] ?? r.network}`]
  let budget = MAX_PER_RUN
  let stopped = false
  const open = () => budget > 0 && !stopped

  /** La llave va antes del envío: un corte pierde este mensaje y nunca lo repite. Devuelve si se consumió. */
  async function deliver(kind: string, entities: string[], threshold: number, text: string): Promise<boolean> {
    const rows = entities.map((entity) => ({ kind, entity, threshold }))
    const { data: claimed, error } = await db.from('notifications_sent').upsert(rows, { onConflict: 'kind,entity,threshold', ignoreDuplicates: true }).select('entity')
    if (error) throw error
    if (!claimed?.length) return true
    budget--
    try {
      await telegram.send(text)
      return true
    } catch (err) {
      const failure = err instanceof TelegramError ? err : new TelegramError('Fallo inesperado al enviar', 'retry')
      log.error(`[telegram] ${failure.message}`)
      if (failure.kind === 'bad_message') return true
      stopped = true
      if (failure.kind === 'retry') {
        budget++
        const { error: releaseError } = await db.from('notifications_sent').delete().eq('kind', kind).eq('threshold', threshold).in('entity', claimed.map((c) => c.entity))
        if (releaseError) log.error('[telegram] no se pudo liberar el aviso:', releaseError.message)
        return false
      }
      return true
    }
  }

  // Lo urgente primero: si hay más de 20, lo que queda fuera es lo menos importante.
  if (open()) {
    const { data, error } = await db.from('telegram_pending_reconnects').select('*').order('entity').limit(budget)
    if (error) throw error
    for (const r of data ?? []) {
      if (!open()) break
      await deliver('needs_reconnect', [r.entity!], 0, lines('Reconecta esta cuenta', ...who(r), `Cuenta: ${r.account}`, panel('/brands')))
    }
  }

  if (open()) {
    const { data, error } = await db.from('telegram_pending_targets').select('*').order('kind').order('entity').limit(budget)
    if (error) throw error
    const urgent = [...(data ?? [])].sort((a, b) => Number(a.kind === 'target_published') - Number(b.kind === 'target_published'))
    for (const t of urgent) {
      if (!open()) break
      const problem = t.kind !== 'target_published'
      await deliver(t.kind!, [t.entity!], 0, lines(
        TARGET_TITLE[t.kind!],
        ...who(t),
        `Cuenta: ${t.account}`,
        problem && t.last_error && `Error: ${truncate(sanitize(t.last_error), MAX_FREE_TEXT)}`,
        problem ? panel(`/posts/${t.post_id}`) : t.permalink,
      ))
    }
  }

  if (open()) {
    const { data, error } = await db.from('telegram_pending_milestones').select('*').order('published_at', { ascending: false }).limit(budget)
    if (error) throw error
    for (const m of data ?? []) {
      if (!open()) break
      await deliver('milestone', [m.entity!], m.threshold!, lines(
        `${MILESTONES[m.threshold!] ?? m.threshold} vistas`,
        ...who(m),
        `Vistas: ${count(m.views)} · Guardados: ${count(m.saves)} · Compartidos: ${count(m.shares)}`,
        m.permalink,
      ))
    }
  }

  if (!open()) return
  const { data: comments, error: commentsError } = await db.from('telegram_pending_comments').select('*').order('commented_at').limit(MAX_COMMENTS_READ)
  if (commentsError) throw commentsError
  const groups = new Map<string, NonNullable<typeof comments>>()
  for (const c of comments ?? []) {
    const key = `${c.network}:${c.external_id}`
    groups.set(key, [...(groups.get(key) ?? []), c])
  }
  const markNotified = async (ids: string[]) => {
    const { error } = await db.from('post_comments').update({ notified_at: new Date().toISOString() }).in('id', ids)
    if (error) log.error('[telegram] no se pudo marcar el comentario:', error.message)
  }
  for (const group of groups.values()) {
    if (!open()) break
    if (group.length > COMMENTS_BEFORE_SUMMARY) {
      const c = group[0]!
      const text = lines(`${group.length} comentarios nuevos`, ...who(c), `Cuenta: ${c.account}`, panel('/bandeja'))
      if (await deliver('comment', group.map((g) => g.entity!), 0, text)) await markNotified(group.map((g) => g.id!))
      continue
    }
    for (const c of group) {
      if (!open()) break
      const text = lines('Comentario nuevo', ...who(c), `De: ${c.author_name || 'Sin nombre'}`, truncate(c.text || '(sin texto)', MAX_FREE_TEXT), panel('/bandeja'))
      if (await deliver('comment', [c.entity!], 0, text)) await markNotified([c.id!])
    }
  }
}
