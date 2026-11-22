import type { Db, Json } from '@programador/db'
import { DEFAULT_TIKTOK_OPTIONS, FORMATS_BY_NETWORK, type Format, type Issue, type Network } from '@programador/publishers/rules'
import { dbErrorMessage } from './errors'
import { suggestFormat } from './formats'
import { accountNetworks, mediaMetaWith, type MediaMeta } from './data'
import { normalizeOverride, validatePost } from './validate'

export interface DraftTargetInput {
  accountId: string
  format?: Format
  captionOverride?: string
  /** Opciones guardadas del destino (TikTok, colaboradores, portada); al editar se conservan. */
  options?: Record<string, unknown>
}

export interface DraftInput {
  brandId: string
  caption: string
  mediaIds: string[]
  targets: DraftTargetInput[]
}

export interface CheckedTarget {
  accountId: string
  network: Network
  format: Format
  captionOverride: string
  options: Record<string, unknown>
}

export type CheckedDraft =
  | { ok: true; targets: CheckedTarget[]; media: MediaMeta[]; issues: Record<string, Issue[]> }
  | { ok: false; error: string }

/** Lo mismo que revisa el panel antes de programar, sin guardar nada. Los avisos no impiden guardar un borrador. */
export async function checkDraft(db: Db, input: DraftInput): Promise<CheckedDraft> {
  const [networks, media] = await Promise.all([accountNetworks(db, input.brandId), mediaMetaWith(db, input.brandId, input.mediaIds)])
  if (input.targets.some((t) => !networks.has(t.accountId))) return { ok: false, error: 'Alguna cuenta no es de esta marca.' }
  if (new Set(input.targets.map((t) => t.accountId)).size !== input.targets.length) return { ok: false, error: 'Una cuenta está repetida.' }
  if (media.length !== input.mediaIds.length) return { ok: false, error: 'Algún archivo ya no existe en la biblioteca de la marca.' }
  const targets: CheckedTarget[] = []
  for (const t of input.targets) {
    const network = networks.get(t.accountId)!
    const format = t.format ?? suggestFormat(network, media)
    if (!FORMATS_BY_NETWORK[network].includes(format)) return { ok: false, error: `${network} no acepta el formato ${format}.` }
    targets.push({ accountId: t.accountId, network, format, captionOverride: normalizeOverride(t.captionOverride ?? ''), options: t.options ?? {} })
  }
  const issues = validatePost({ caption: input.caption, media, targets })
  return { ok: true, targets, media, issues }
}

export interface ClaudeDraftInput {
  brandId: string
  postId: string | null
  caption: string
  title: string | null
  scheduledAt: string | null
  mediaIds: string[]
  /** null: no tocar la campaña; '': quitarla. */
  campaignId: string | null
}

export type SaveResult = { ok: true; postId: string; note: string | null } | { ok: false; error: string }

/** Guarda el borrador como de Claude. La campaña se liga aparte (igual que en el panel). */
export async function saveClaudeDraft(db: Db, input: ClaudeDraftInput, targets: CheckedTarget[]): Promise<SaveResult> {
  const { data: postId, error } = await db.rpc('save_claude_draft', {
    p_brand_id: input.brandId,
    p_base_caption: input.caption,
    p_targets: targets.map((t) => ({
      social_account_id: t.accountId,
      format: t.format,
      caption_override: t.captionOverride,
      options: (Object.keys(t.options).length ? t.options : { tiktok: { ...DEFAULT_TIKTOK_OPTIONS } }) as Json,
      media_ids: input.mediaIds,
    })) as Json,
    p_scheduled_at: input.scheduledAt ?? undefined,
    p_post_id: input.postId ?? undefined,
    p_title: input.title ?? undefined,
  })
  if (error || !postId) return { ok: false, error: dbErrorMessage(error) }
  if (input.campaignId !== null) {
    const { error: campaignError } = await db.rpc('set_post_campaign', { p_post_id: postId, p_campaign_id: input.campaignId || undefined })
    if (campaignError) return { ok: true, postId, note: 'Se guardó, pero no se pudo ligar a la campaña.' }
  }
  return { ok: true, postId, note: null }
}
