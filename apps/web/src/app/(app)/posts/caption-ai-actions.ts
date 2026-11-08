'use server'

import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'
import { createNotionClient } from '@/lib/notion/client'
import { notionToken } from '@/lib/notion/config'
import { buildBrief, cleanOptions, SYSTEM_PROMPT, type CaptionMode } from '@/lib/posts/caption-ai'
import { loadMediaByIds } from '@/lib/posts/queries'
import { createClient } from '@/lib/supabase/server'

export interface SuggestInput {
  brandId: string
  postId: string | null
  mode: CaptionMode
  topic: string
  caption: string
  mediaIds: string[]
  contentType: string
  networks: string[]
}

export type SuggestResult = { ok: true; options: string[] } | { ok: false; error: string }

const MAX_IMAGES = 4
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const
type ImageType = (typeof IMAGE_TYPES)[number]
const Output = z.object({ options: z.array(z.string()) })

/** Miniaturas como base64: si una no se puede leer, se sigue sin ella. */
async function images(brandId: string, mediaIds: string[]): Promise<Anthropic.ImageBlockParam[]> {
  const media = await loadMediaByIds(brandId, mediaIds.slice(0, MAX_IMAGES)).catch(() => [])
  const blocks = await Promise.all(
    media.filter((m) => m.thumbUrl).map(async (m) => {
      try {
        const res = await fetch(m.thumbUrl!, { signal: AbortSignal.timeout(10_000) })
        const type = (res.headers.get('content-type') ?? '').split(';')[0] as ImageType
        if (!res.ok || !IMAGE_TYPES.includes(type)) return null
        const data = Buffer.from(await res.arrayBuffer()).toString('base64')
        return { type: 'image', source: { type: 'base64', media_type: type, data } } satisfies Anthropic.ImageBlockParam
      } catch {
        return null
      }
    }),
  )
  return blocks.filter((b) => b !== null)
}

/** Texto de la pieza de Notion ligada; vacío si no hay o si Notion falla. */
async function notionText(postId: string | null): Promise<{ title: string | null; text: string }> {
  if (!postId) return { title: null, text: '' }
  const supabase = await createClient()
  const { data: post } = await supabase.from('posts').select('title, notion_page_id').eq('id', postId).maybeSingle()
  const token = notionToken()
  if (!post?.notion_page_id || !token) return { title: post?.title ?? null, text: '' }
  const text = await createNotionClient({ token }).pageText(post.notion_page_id).catch(() => '')
  return { title: post.title, text }
}

/** Tres opciones de caption con la voz de la marca. Nunca toca la publicación. */
export async function suggestCaption(input: SuggestInput): Promise<SuggestResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return { ok: false, error: 'Falta configurar la llave de Claude en el servidor.' }
  if (input.mode === 'improve' && !input.caption.trim()) return { ok: false, error: 'Escribe algo primero para poder mejorarlo.' }

  // RLS: si no la ve, no es de su equipo.
  const supabase = await createClient()
  const { data: brand } = await supabase.from('brands').select('name, voice_guide').eq('id', input.brandId).maybeSingle()
  if (!brand) return { ok: false, error: 'Marca no encontrada.' }

  const [pictures, notion] = await Promise.all([images(input.brandId, input.mediaIds), notionText(input.postId)])
  const brief = buildBrief({
    brand: brand.name,
    voiceGuide: brand.voice_guide,
    mode: input.mode,
    contentType: input.contentType,
    networks: input.networks,
    topic: input.topic,
    caption: input.caption,
    notionTitle: notion.title,
    notionText: notion.text,
  })
  const guide = brand.voice_guide.trim()
    ? `Guía de voz de ${brand.name}:\n"""\n${brand.voice_guide.trim()}\n"""`
    : `${brand.name} todavía no tiene guía de voz: escribe en español de México, cercano y claro.`

  try {
    const client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 0 })
    const response = await client.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 8000,
      system: [{ type: 'text', text: SYSTEM_PROMPT }, { type: 'text', text: guide }],
      messages: [{
        role: 'user',
        content: [
          ...pictures,
          { type: 'text', text: pictures.length ? `${brief}\n\nArriba van las imágenes de la publicación (en un video, su primer cuadro).` : brief },
        ],
      }],
      output_config: { format: zodOutputFormat(Output) },
    })
    if (response.stop_reason === 'refusal') return { ok: false, error: 'Claude no quiso escribir sobre este tema. Prueba describiéndolo de otra forma.' }
    const options = cleanOptions(response.parsed_output?.options)
    if (!options.length) return { ok: false, error: 'No llegaron sugerencias. Intenta de nuevo.' }
    return { ok: true, options }
  } catch (err) {
    if (err instanceof Anthropic.APIConnectionTimeoutError) return { ok: false, error: 'Claude tardó demasiado. Intenta de nuevo.' }
    if (err instanceof Anthropic.APIError) {
      console.error(`[caption-ai] Claude respondió ${err.status ?? 'sin estado'}: ${err.message.slice(0, 200)}`)
      return { ok: false, error: err.status === 429 || err.status === 529 ? 'Claude está saturado. Intenta en un minuto.' : 'No se pudo generar. Intenta de nuevo.' }
    }
    console.error('[caption-ai] no se pudo generar:', (err as Error).message)
    return { ok: false, error: 'No se pudo generar. Intenta de nuevo.' }
  }
}
