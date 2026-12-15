import type { Db } from '@programador/db'
import { sanitize } from '@programador/publishers'
import type { WriteTeamAsk } from '../notify/team-ask'
import { TelegramError, truncate, type Telegram } from '../notify/telegram'
import type { AdNotice } from './ad-notices'
import type { BrevoNotice } from './brevo-notices'

const MAX_PER_RUN = 20
const MAX_COMMENTS_READ = 500
const COMMENTS_BEFORE_SUMMARY = 5
const MAX_FREE_TEXT = 500
const NETWORKS: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube' }
const MILESTONES: Record<number, { title: string; cheer: string }> = {
  100: { title: '🎉 ¡Primeras 100 vistas!', cheer: 'Ya empezó a moverse.' },
  500: { title: '🙌 ¡Ya van 500 vistas!', cheer: 'Va tomando vuelo, qué bonito.' },
  1000: { title: '🔥 ¡Mil vistas!', cheer: 'Esto ya se puso bueno.' },
  5000: { title: '🚀 ¡5 mil vistas!', cheer: 'Está conectando con la gente.' },
  10000: { title: '🏆 ¡10 mil vistas!', cheer: 'Felicidades al equipo, esto se celebra.' },
  50000: { title: '🌟 ¡50 mil vistas!', cheer: 'Esto ya es otro nivel.' },
  100000: { title: '👑 ¡100 mil vistas!', cheer: 'Histórico. Vale la pena ver qué hizo funcionar esta pieza.' },
}
const TARGET_TITLE: Record<string, string> = { target_published: '🚀 ¡Ya salió!', target_failed: '⚠️ Esta publicación no salió', target_review: '🤔 No sabemos si salió, ¿lo revisas?' }
const TEAM_TZ = 'America/Mexico_City'
const LINKEDIN_WARN_DAYS = 5
const NETWORK_ICONS: Record<string, string> = { instagram: '📸', facebook: '📘', tiktok: '🎵', youtube: '▶️' }
const TEAM_ASKS = [
  '¿Nos ayudan con un like, un comentario y compartiéndolo? Nos ayuda muchísimo 🙌',
  '¿Nos echan la mano con un like y un comentario? Si además lo comparten, mejor todavía 💪',
  'Equipo, ¿nos regalan un ratito para reaccionar y compartir? Se los agradecemos un montón 🫶',
  'Vamos a darle fuerza: un like, un comentario y a compartirlo, por favor 🔥',
  '¿Nos apoyan reaccionando y compartiéndolo con su gente? Cada interacción suma mucho 🙏',
]

interface ShareLink {
  network: string
  permalink: string
}

interface Deps {
  db: Db
  telegram: Telegram
  siteUrl?: string
  /** Escribe el pedido de apoyo al equipo con IA; sin él, textos fijos. */
  writeAsk?: WriteTeamAsk
  log?: Pick<Console, 'error' | 'log'>
  /** Avisos de anuncios: un fallo aquí no detiene los demás. */
  adNotices?: () => Promise<{ alerts: AdNotice[]; summary: AdNotice | null }>
  /** Avisos de Brevo (campaña enviada, alertas de rebotes/spam y resumen diario 9:00 am). */
  brevoNotices?: () => Promise<BrevoNotice[]>
}

const lines = (...parts: (string | null | undefined | false)[]) => parts.filter((p) => p || p === '').join('\n')
const postDate = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: TEAM_TZ })
const postDateTime = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: TEAM_TZ })
const dayMonth = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', timeZone: TEAM_TZ })
const number = new Intl.NumberFormat('es-MX')
/** Solo lo que la red entrega: Facebook no da guardados y no vale la pena decirlo en cada festejo. */
const metric = (emoji: string, n: number | null, one: string, many: string) => (n === null ? null : `${emoji} ${number.format(n)} ${n === 1 ? one : many}`)

/** Mensaje limpio para reenviar. El texto sale del id del post: un reintento no lo cambia. */
function teamShareText(postId: string, brand: string, links: ShareLink[], written?: string | null): string {
  const hash = [...postId].reduce((sum, char) => sum + char.charCodeAt(0), 0)
  const ask = written || TEAM_ASKS[hash % TEAM_ASKS.length]!
  return lines(
    `🚀 ¡Ya salió lo nuevo de ${brand}!`,
    '',
    ask,
    '',
    ...links.map((l) => `${NETWORK_ICONS[l.network] ?? '🔗'} ${NETWORKS[l.network] ?? l.network}: ${l.permalink}`),
  )
}

/** Envía los avisos pendientes. Nunca lanza por Telegram: el peor caso es que salgan después. */
export async function notifyTelegram({ db, telegram, siteUrl, log = console, adNotices, brevoNotices, writeAsk }: Deps): Promise<void> {
  if (telegram.paused()) return
  const { data: first, error: prepareError } = await db.rpc('telegram_prepare')
  if (prepareError) throw prepareError
  if (first) {
    log.log('[telegram] activado: lo que ya existía queda como avisado')
    return
  }

  const panel = (path: string) => (siteUrl ? `${siteUrl.replace(/\/+$/, '')}${path}` : null)
  const who = (r: { brand: string | null; network: string | null; account?: string | null }) =>
    `${r.brand} en ${NETWORKS[r.network ?? ''] ?? r.network}${r.account ? ` (${r.account})` : ''}`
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
      await deliver('needs_reconnect', [r.entity!], 0, lines('🔌 Hay que reconectar esta cuenta', who(r), panel('/brands')))
    }
  }

  // LinkedIn no renueva el permiso: 5 días antes se avisa para reconectar. La llave cambia con cada vencimiento.
  if (open()) {
    const soon = new Date(Date.now() + LINKEDIN_WARN_DAYS * 86_400_000).toISOString()
    const { data, error } = await db.from('social_accounts').select('id, display_name, token_expires_at, brands(name)').eq('network', 'linkedin').eq('status', 'active').lt('token_expires_at', soon)
    if (error) throw error
    for (const a of data ?? []) {
      if (!open()) break
      const expires = new Date(a.token_expires_at!)
      const brand = (Array.isArray(a.brands) ? a.brands[0] : a.brands)?.name ?? ''
      await deliver('token_expiring', [a.id], Math.floor(expires.getTime() / 86_400_000), lines(
        '🔑 Un perfil de LinkedIn necesita reconectarse pronto',
        `${brand} en LinkedIn (${a.display_name})`,
        `El permiso vence el ${postDate.format(expires)}. Hasta reconectarlo, lo programado para este perfil queda en pausa.`,
        panel('/brands'),
      ))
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
        who(t),
        problem && t.last_error && `Motivo: ${truncate(sanitize(t.last_error), MAX_FREE_TEXT)}`,
        problem ? panel(`/posts/${t.post_id}`) : t.permalink,
      ))
    }
  }

  // Publicaciones enviadas a aprobación (últimas 24 h; un solo mensaje por publicación con todas sus redes).
  if (open()) {
    const since = new Date(Date.now() - 86_400_000).toISOString()
    const { data, error } = await db
      .from('post_targets')
      .select('post_id, social_accounts(network, display_name), posts!inner(id, base_caption, scheduled_at, updated_at, deleted_at, brands(name))')
      .eq('status', 'pending_approval')
      .is('posts.deleted_at', null)
      .gte('posts.updated_at', since)
      .limit(100)
    if (error) throw error
    const byPost = new Map<string, { brand: string; scheduledAt: string | null; caption: string; nets: string[] }>()
    for (const row of data ?? []) {
      const post = Array.isArray(row.posts) ? row.posts[0] : row.posts
      if (!post) continue
      const brandObj = Array.isArray(post.brands) ? post.brands[0] : post.brands
      const acc = Array.isArray(row.social_accounts) ? row.social_accounts[0] : row.social_accounts
      const netLabel = acc ? `${NETWORKS[acc.network] ?? acc.network}${acc.display_name ? ` (${acc.display_name})` : ''}` : null
      const entry = byPost.get(row.post_id) ?? {
        brand: brandObj?.name ?? 'Marca',
        scheduledAt: post.scheduled_at,
        caption: post.base_caption ?? '',
        nets: [] as string[],
      }
      if (netLabel && !entry.nets.includes(netLabel)) entry.nets.push(netLabel)
      byPost.set(row.post_id, entry)
    }
    for (const [postId, item] of byPost) {
      if (!open()) break
      const when = item.scheduledAt ? `Programada: ${postDateTime.format(new Date(item.scheduledAt))}` : null
      const snippet = item.caption.trim() ? truncate(item.caption.trim(), 200) : null
      await deliver('pending_approval', [postId], 0, lines(
        '📝 Nueva publicación por aprobar',
        `${item.brand}${item.nets.length ? ` · ${item.nets.join(', ')}` : ''}`,
        when,
        snippet,
        panel(`/posts/${postId}`),
      ))
    }
  }

  if (open()) {
    const { data, error } = await db.from('telegram_pending_team_shares').select('*').order('entity').limit(budget)
    if (error) throw error
    for (const s of data ?? []) {
      if (!open()) break
      const links = s.links as unknown as ShareLink[]
      // Con IA el pedido varía según la publicación; si no responde, sale uno de los textos fijos.
      const written = writeAsk ? await writeAsk({ brand: s.brand!, networks: links.map((l) => NETWORKS[l.network] ?? l.network), caption: s.caption ?? '' }) : null
      await deliver('team_share', [s.entity!], 0, teamShareText(s.entity!, s.brand!, links, written))
    }
  }

  // Alertas antes que el resumen; los dos antes que hitos y comentarios.
  if (open() && adNotices) {
    try {
      const { alerts, summary } = await adNotices()
      for (const notice of summary ? [...alerts, summary] : alerts) {
        if (!open()) break
        await deliver(notice.kind, [notice.entity], notice.threshold, notice.text)
      }
    } catch (err) {
      log.error('[telegram] avisos de anuncios:', sanitize(err instanceof Error ? err.message : (err as { message?: string } | null)?.message ?? 'error desconocido'))
    }
  }

  // Alertas de Brevo y resumen diario 9:00 am CDMX (un fallo aquí no detiene el resto).
  if (open() && brevoNotices) {
    try {
      const list = await brevoNotices()
      for (const notice of list) {
        if (!open()) break
        await deliver(notice.kind, [notice.entity], notice.threshold, notice.text)
      }
    } catch (err) {
      log.error('[telegram] avisos de Brevo:', sanitize(err instanceof Error ? err.message : (err as { message?: string } | null)?.message ?? 'error desconocido'))
    }
  }

  if (open()) {
    const { data, error } = await db.from('telegram_pending_milestones').select('*').order('published_at', { ascending: false }).limit(budget)
    if (error) throw error
    for (const m of data ?? []) {
      if (!open()) break
      const milestone = MILESTONES[m.threshold!]
      await deliver('milestone', [m.entity!], m.threshold!, lines(
        milestone?.title ?? `🎉 ¡${number.format(m.threshold!)} vistas!`,
        milestone?.cheer,
        '',
        who(m),
        m.published_at && `📅 Publicada el ${postDate.format(new Date(m.published_at))}`,
        [metric('👀', m.views, 'vista', 'vistas'), metric('🔖', m.saves, 'guardado', 'guardados'), metric('🔁', m.shares, 'compartido', 'compartidos')].filter(Boolean).join(' · '),
        m.permalink,
      ))
    }
  }

  // Repuntes: publicaciones de más de 30 días que volvieron a ganar vistas.
  if (open()) {
    const { error: baselineError } = await db.rpc('telegram_resurgence_baselines')
    if (baselineError) throw baselineError
    const { data, error } = await db.from('telegram_pending_resurgences').select('*').order('gained', { ascending: false }).limit(budget)
    if (error) throw error
    for (const r of data ?? []) {
      if (!open()) break
      const days = Math.floor((Date.now() - Date.parse(r.published_at!)) / 86_400_000)
      const sent = await deliver('resurgence', [r.entity!], r.threshold!, lines(
        `📈 Una publicación de hace ${days} días está repuntando`,
        `Ganó ${number.format(r.gained!)} ${r.gained === 1 ? 'vista' : 'vistas'} desde el ${dayMonth.format(new Date(r.since!))}: pasó de ${number.format(r.threshold!)} a ${number.format(r.views!)}.`,
        '',
        who(r),
        `📅 Publicada el ${postDate.format(new Date(r.published_at!))}`,
        r.permalink,
      ))
      if (!sent) continue
      // La marca sube: el siguiente aviso pide otro salto desde aquí.
      const { error: raiseError } = await db.from('post_view_baselines').update({ views: r.views!, set_at: new Date().toISOString() }).eq('entity', r.entity!)
      if (raiseError) log.error('[telegram] no se pudo subir la marca del repunte:', raiseError.message)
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
      const onAds = group.filter((g) => g.ad_name).length
      const text = lines(`💬 ¡${group.length} comentarios nuevos!`, who(c), onAds > 0 && (onAds === group.length ? '📣 En anuncios' : `📣 ${onAds} en anuncios`), panel('/bandeja'))
      if (await deliver('comment', group.map((g) => g.entity!), 0, text)) await markNotified(group.map((g) => g.id!))
      continue
    }
    for (const c of group) {
      if (!open()) break
      const text = lines(`💬 ${c.author_name || 'Alguien'} comentó`, who({ brand: c.brand, network: c.network }), c.ad_name && `📣 En anuncio: ${truncate(c.ad_name, 120)}`, c.auto_state === 'failed' && '⚠️ La respuesta automática falló; respóndelo desde la Bandeja.', truncate(c.text || '(sin texto)', MAX_FREE_TEXT), panel('/bandeja'))
      if (await deliver('comment', [c.entity!], 0, text)) await markNotified([c.id!])
    }
  }
}
