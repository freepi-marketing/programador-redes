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

export interface RuleValue {
  name: string
  keywords: string[]
  replies: string[]
  networks: RuleNetwork[] | null
  origin: RuleOrigin
  post_keys: string[] | null
  max_length: number | null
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

export function ruleInput(form: FormData): { ok: true; value: RuleValue } | { ok: false; error: string } {
  const name = String(form.get('name') ?? '').trim()
  if (!name) return { ok: false, error: 'Ponle nombre a la regla.' }
  if (name.length > 80) return { ok: false, error: 'El nombre es de máximo 80 caracteres.' }
  const keywords = parseWordList(String(form.get('keywords') ?? ''))
  if (!keywords.length) return { ok: false, error: 'Agrega al menos una palabra clave.' }
  if (keywords.length > 30) return { ok: false, error: 'Son máximo 30 palabras clave.' }
  const replies = form.getAll('reply').map((r) => String(r).trim()).filter(Boolean)
  if (!replies.length) return { ok: false, error: 'Escribe al menos una respuesta.' }
  if (replies.length > MAX_REPLIES) return { ok: false, error: `Son máximo ${MAX_REPLIES} respuestas.` }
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
    },
  }
}

export function ruleErrorMessage(message: string | undefined): string {
  const tooLong = message?.match(/^rule_reply_too_long:(\d+)$/)
  if (tooLong) return `Una respuesta pasa de ${tooLong[1]} caracteres, el límite de la red más corta de esta regla.`
  if (message === 'rule_no_keywords') return 'Las palabras clave deben tener letras o números.'
  if (message === 'rule_no_replies') return 'Escribe al menos una respuesta.'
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

export function testResultText({ reason, ruleName, ruleEnabled, brandEnabled }: { reason: string; ruleName: string | null; ruleEnabled: boolean; brandEnabled: boolean }): string {
  if (reason === 'match') {
    const why = [!ruleEnabled && 'la regla está pausada', !brandEnabled && 'las respuestas automáticas de la marca están apagadas'].filter(Boolean)
    return `Respondería la regla "${ruleName ?? ''}"${why.length ? ` (hoy no sale: ${why.join(' y ')})` : ''}.`
  }
  if (reason.startsWith('blocked:')) return `No se responde: trae "${reason.slice(8)}", una palabra que bloquea.`
  return 'Ninguna regla aplica: llegaría a la Bandeja como siempre.'
}
