import { COMMENT_TEXT_LIMIT } from '@programador/publishers/rules'
import type { Tone } from '@/lib/ui/tone'

export type AutoState = 'queued' | 'sending' | 'sent' | 'failed' | 'cancelled' | 'verify'
export type RuleOrigin = 'todos' | 'organico' | 'anuncios'
export const RULE_NETWORKS = ['instagram', 'facebook', 'tiktok'] as const
export type RuleNetwork = (typeof RULE_NETWORKS)[number]
export const RULE_ORIGINS: { id: RuleOrigin; label: string }[] = [
  { id: 'todos', label: 'Todo' },
  { id: 'organico', label: 'Orgánico' },
  { id: 'anuncios', label: 'Anuncios' },
]
export const MAX_REPLIES = 5
export const MAX_DM_BUTTONS = 3
export const DM_TEXT_LIMIT = 1000
export const DM_BUTTON_TEXT_LIMIT = 640
export const DM_BUTTON_TITLE_LIMIT = 20

export type StoryTriggerType = 'story_reply' | 'story_mention'
export const STORY_TRIGGERS: { id: StoryTriggerType; label: string }[] = [
  { id: 'story_reply', label: 'Respuesta a historia' },
  { id: 'story_mention', label: 'Mención en historia' },
]

export interface DmButton {
  title: string
  url: string
}

export interface RuleValue {
  name: string
  keywords: string[]
  replies: string[]
  networks: RuleNetwork[] | null
  origin: RuleOrigin
  post_keys: string[] | null
  max_length: number | null
  dm_enabled: boolean
  dm_text: string | null
  dm_buttons: DmButton[]
}

export interface StoryRuleValue {
  name: string
  trigger_type: StoryTriggerType
  keywords: string[] | null
  dm_text: string
  dm_buttons: DmButton[]
}

/** Separa por comas y renglones. La base normaliza (minúsculas, sin acentos); aquí solo se limpia. */
export function parseWordList(raw: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of raw.split(/[,\n]/)) {
    const word = part.trim().replace(/\s+/g, ' ')
    const key = word.toLowerCase()
    if (!word || seen.has(key)) continue
    seen.add(key)
    out.push(word)
  }
  return out
}

/** El límite más corto entre las redes elegidas (o las de la marca si son todas). */
export function shortestLimit(networks: readonly string[] | null, brandNetworks: readonly string[]): number {
  const list = (networks ?? brandNetworks).filter((n): n is RuleNetwork => (RULE_NETWORKS as readonly string[]).includes(n))
  if (!list.length) return COMMENT_TEXT_LIMIT.instagram
  return Math.min(...list.map((n) => COMMENT_TEXT_LIMIT[n]))
}

export function normalizeDmButtons(raw: unknown): DmButton[] {
  if (!Array.isArray(raw)) return []
  const out: DmButton[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const title = typeof (item as Record<string, unknown>).title === 'string' ? String((item as Record<string, unknown>).title).trim() : ''
    const url = typeof (item as Record<string, unknown>).url === 'string' ? String((item as Record<string, unknown>).url).trim() : ''
    if (title || url) out.push({ title, url })
  }
  return out.slice(0, MAX_DM_BUTTONS)
}

function parseDmFields(form: FormData): { ok: true; text: string; buttons: DmButton[] } | { ok: false; error: string } {
  const text = String(form.get('dm_text') ?? '').trim()
  if (!text) return { ok: false, error: 'Escribe el texto del mensaje directo.' }
  const titles = form.getAll('dm_button_title').map((v) => String(v).trim())
  const urls = form.getAll('dm_button_url').map((v) => String(v).trim())
  const buttons: DmButton[] = []
  const count = Math.max(titles.length, urls.length)
  for (let i = 0; i < count; i++) {
    const title = titles[i] ?? ''
    const url = urls[i] ?? ''
    if (!title && !url) continue
    if (!title || title.length > DM_BUTTON_TITLE_LIMIT) {
      return { ok: false, error: `Cada botón lleva un título de 1 a ${DM_BUTTON_TITLE_LIMIT} caracteres.` }
    }
    if (!/^https?:\/\//i.test(url) || url.length > 2000) {
      return { ok: false, error: 'Cada botón debe llevar un enlace que empiece con https:// o http://.' }
    }
    buttons.push({ title, url })
  }
  if (buttons.length > MAX_DM_BUTTONS) return { ok: false, error: `Son máximo ${MAX_DM_BUTTONS} botones en el DM.` }
  const limit = buttons.length > 0 ? DM_BUTTON_TEXT_LIMIT : DM_TEXT_LIMIT
  if (text.length > limit) return { ok: false, error: `El texto del DM pasa de ${limit} caracteres.` }
  return { ok: true, text, buttons }
}

export function ruleInput(form: FormData): { ok: true; value: RuleValue } | { ok: false; error: string } {
  const name = String(form.get('name') ?? '').trim()
  if (!name) return { ok: false, error: 'Ponle nombre a la regla.' }
  if (name.length > 80) return { ok: false, error: 'El nombre es de máximo 80 caracteres.' }
  const keywords = parseWordList(String(form.get('keywords') ?? ''))
  if (!keywords.length) return { ok: false, error: 'Agrega al menos una palabra clave.' }
  if (keywords.length > 30) return { ok: false, error: 'Son máximo 30 palabras clave.' }
  const dmEnabled = form.get('dm_enabled') === 'on' || form.get('dm_enabled') === 'true'
  const replies = form.getAll('reply').map((r) => String(r).trim()).filter(Boolean)
  if (!dmEnabled && !replies.length) return { ok: false, error: 'Escribe al menos una respuesta.' }
  if (replies.length > MAX_REPLIES) return { ok: false, error: `Son máximo ${MAX_REPLIES} respuestas.` }
  let dmText: string | null = null
  let dmButtons: DmButton[] = []
  if (dmEnabled) {
    const dm = parseDmFields(form)
    if (!dm.ok) return dm
    dmText = dm.text
    dmButtons = dm.buttons
  }
  const networks = form.getAll('network').map(String).filter((n): n is RuleNetwork => (RULE_NETWORKS as readonly string[]).includes(n))
  const originRaw = String(form.get('origin') ?? 'todos')
  const origin: RuleOrigin = originRaw === 'organico' || originRaw === 'anuncios' ? originRaw : 'todos'
  const postKeys = form.getAll('post_key').map(String).filter((k) => k.includes('|'))
  const maxRaw = String(form.get('max_length') ?? '').trim()
  const maxLength = maxRaw ? Number.parseInt(maxRaw, 10) : null
  if (maxLength !== null && (!Number.isFinite(maxLength) || maxLength < 1 || maxLength > 8000)) return { ok: false, error: 'El largo máximo va de 1 a 8000.' }
  return {
    ok: true,
    value: {
      name, keywords, replies,
      networks: networks.length ? networks : null,
      origin,
      post_keys: postKeys.length ? postKeys.slice(0, 50) : null,
      max_length: maxLength,
      dm_enabled: dmEnabled,
      dm_text: dmText,
      dm_buttons: dmButtons,
    },
  }
}

export function storyRuleInput(form: FormData): { ok: true; value: StoryRuleValue } | { ok: false; error: string } {
  const name = String(form.get('name') ?? '').trim()
  if (!name) return { ok: false, error: 'Ponle nombre a la regla.' }
  if (name.length > 80) return { ok: false, error: 'El nombre es de máximo 80 caracteres.' }
  const rawTrigger = String(form.get('trigger_type') ?? 'story_reply')
  const trigger_type: StoryTriggerType = rawTrigger === 'story_mention' ? 'story_mention' : 'story_reply'
  const rawKeywords = trigger_type === 'story_reply' ? parseWordList(String(form.get('keywords') ?? '')) : []
  if (rawKeywords.length > 30) return { ok: false, error: 'Son máximo 30 palabras clave.' }
  const dm = parseDmFields(form)
  if (!dm.ok) return dm
  return {
    ok: true,
    value: {
      name,
      trigger_type,
      keywords: rawKeywords.length ? rawKeywords : null,
      dm_text: dm.text,
      dm_buttons: dm.buttons,
    },
  }
}

export function ruleErrorMessage(message: string | undefined): string {
  const tooLong = message?.match(/^rule_reply_too_long:(\d+)$/)
  if (tooLong) return `Una respuesta pasa de ${tooLong[1]} caracteres, el límite de la red más corta de esta regla.`
  const dmTooLong = message?.match(/^rule_dm_text_too_long:(\d+)$/)
  if (dmTooLong) return `El texto del DM pasa de ${dmTooLong[1]} caracteres.`
  if (message === 'rule_no_keywords') return 'Las palabras clave deben tener letras o números.'
  if (message === 'rule_no_replies') return 'Escribe al menos una respuesta.'
  if (message === 'rule_dm_no_text') return 'Escribe el texto del mensaje directo.'
  if (message === 'rule_dm_bad_button' || message === 'rule_dm_bad_buttons') return 'Revisa los botones del DM (máximo 3, título hasta 20 caracteres y enlace https://).'
  return 'No se pudo guardar la regla.'
}

export function autoStateLabel({ state, ruleName, error }: { state: AutoState | null; ruleName: string | null; error: string | null }): { tone: Tone; text: string } | null {
  switch (state) {
    case 'sent': return { tone: 'success', text: `Respondido · automático${ruleName ? ` (${ruleName})` : ''}` }
    case 'queued':
    case 'sending': return { tone: 'info', text: 'Respuesta automática en camino' }
    case 'failed': return { tone: 'danger', text: `La respuesta automática falló${error ? `: ${error}` : ''}` }
    case 'verify': return { tone: 'active', text: 'Revisa en la red si salió la respuesta automática' }
    case 'cancelled': return { tone: 'neutral', text: `Respuesta automática cancelada${error ? `: ${error}` : ''}` }
    default: return null
  }
}

export function dmStateLabel({ state, error }: { state: AutoState | null | undefined; error: string | null | undefined }): { tone: Tone; text: string } | null {
  switch (state) {
    case 'sent': return { tone: 'success', text: 'DM enviado' }
    case 'queued':
    case 'sending': return { tone: 'info', text: 'DM en camino' }
    case 'failed': return { tone: 'danger', text: `El DM falló${error ? `: ${error}` : ''}` }
    case 'verify': return { tone: 'active', text: 'Revisa en Instagram si salió el DM' }
    case 'cancelled': return { tone: 'neutral', text: `DM cancelado${error ? `: ${error}` : ''}` }
    default: return null
  }
}

export function testResultText({ reason, ruleName, ruleEnabled, brandEnabled }: { reason: string; ruleName: string | null; ruleEnabled: boolean; brandEnabled: boolean }): string {
  if (reason === 'match') {
    const why = [!ruleEnabled && 'la regla está pausada', !brandEnabled && 'las respuestas automáticas de la marca están apagadas'].filter(Boolean)
    return `Respondería la regla "${ruleName ?? ''}"${why.length ? ` (hoy no sale: ${why.join(' y ')})` : ''}.`
  }
  if (reason.startsWith('blocked:')) return `No se responde: trae "${reason.slice(8)}", una palabra que bloquea.`
  return 'Ninguna regla aplica: llegaría a la Bandeja como siempre.'
}
