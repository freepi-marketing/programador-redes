import { readStoryAssist, STORY_STICKER_LABEL, type Network, type PublishResult, type TargetInput } from '@programador/publishers'
import { TelegramError, type Telegram } from '../notify/telegram'

const TELEGRAM_URL_MEDIA_MAX = 20 * 1024 * 1024

const NETWORK_LABEL: Partial<Record<Network, string>> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
}

export interface StoryAssistDeliveryContext {
  telegram: Telegram | null
  siteUrl: string
  brandName: string
  accountName: string
  network: Network
  postId: string
}

/**
 * Envía una Story marcada como "Asistida por Telegram" al chat del equipo con su archivo,
 * tipo de sticker, enlace para copiar y nota. Devuelve null si la story no es asistida.
 */
export async function deliverStoryAssist(ctx: StoryAssistDeliveryContext, input: TargetInput): Promise<PublishResult | null> {
  if (input.format !== 'story') return null
  const assist = readStoryAssist(input.options)
  if (!assist) return null

  if (!ctx.telegram) {
    return { kind: 'error', category: 'content', message: 'El bot de Telegram no está configurado para enviar historias asistidas.' }
  }
  if (ctx.telegram.paused()) {
    return { kind: 'error', category: 'transient', message: 'Telegram en pausa temporal; se reintentará.' }
  }

  const net = NETWORK_LABEL[ctx.network] ?? ctx.network
  const lines = [
    '📲 Historia asistida lista para subir',
    `${ctx.brandName} · ${net} (${ctx.accountName})`,
    `Sticker: ${STORY_STICKER_LABEL[assist.sticker]}`,
  ]
  if (assist.linkUrl) lines.push('', '🔗 Link para copiar:', assist.linkUrl)
  if (assist.note) lines.push('', `📝 Nota: ${assist.note}`)
  if (ctx.siteUrl) lines.push('', `Ver en Planner: ${ctx.siteUrl.replace(/\/$/, '')}/posts/${ctx.postId}`)
  const caption = lines.join('\n')

  const media = input.media[0]
  try {
    if (media && ctx.telegram.sendMedia && media.sizeBytes <= TELEGRAM_URL_MEDIA_MAX) {
      try {
        await ctx.telegram.sendMedia({ kind: media.kind, url: media.url, caption })
        return { kind: 'done', externalId: null, permalink: null }
      } catch (err) {
        // Si Telegram rechaza descargar la URL (p. ej. archivo grande o formato), caemos al mensaje con link directo.
        if (!(err instanceof TelegramError && err.kind === 'bad_message')) throw err
      }
    }
    const fallback = media
      ? `${caption}\n\n📥 Descargar archivo (válido 24 h):\n${media.url}`
      : caption
    await ctx.telegram.send(fallback)
    return { kind: 'done', externalId: null, permalink: null }
  } catch (err) {
    if (err instanceof TelegramError && err.kind === 'bad_message') {
      return { kind: 'error', category: 'content', message: err.message }
    }
    return { kind: 'error', category: 'transient', message: err instanceof Error ? err.message : 'Error enviando historia a Telegram.' }
  }
}
