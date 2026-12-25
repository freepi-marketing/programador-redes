'use server'

import { markRemovedManual, purgePost, requestRemoval, restorePost, trashPosts, type RemovalResult } from '@/lib/posts/trash'
import { revalidatePath } from 'next/cache'
import { MAX_COLLABORATORS, readCollaborators, readCover, readStoryAssist, readTikTokOptions, type Format, type ReelCover, type Issue, type StoryAssist, type TikTokOptions } from '@programador/publishers/rules'
import { dbErrorMessage } from '@/lib/posts/errors'
import { normalizeOverride } from '@/lib/posts/validate'
import { checkScheduleReady } from '@/lib/posts/operations'
import { loadBrand, loadPost, postNeedsApproval, type BrandLite } from '@/lib/posts/queries'
import { isEditable, NEEDS_APPROVAL_NOW, schedulesOnMove } from '@/lib/posts/status'
import { getMyRole } from '@/lib/auth/server-role'
import { brandLocalToUtc, dayKeyInTz, publishNowLocal, timeInTz } from '@/lib/time'
import type { Json } from '@programador/db'
import { createClient } from '@/lib/supabase/server'

export interface SaveInput {
  brandId: string
  postId: string | null
  caption: string
  scheduledLocal: string | null
  campaignId: string | null
  mediaIds: string[]
  targets: { accountId: string; format: Format; captionOverride: string }[]
  /** Opciones de TikTok; se guardan en todos los destinos y solo TikTok las usa. */
  tiktok?: TikTokOptions
  /** Colaboradores de Instagram; se guardan en todos los destinos y solo Instagram los usa. */
  collaborators?: string[]
  /** Portada del reel de Instagram. */
  cover?: ReelCover | null
  /** Historia asistida por Telegram (para agregar stickers nativos desde la app). */
  storyAssist?: StoryAssist | null
}

export type ActionResult =
  | { ok: true; postId: string }
  | { ok: false; error: string; postId?: string; issues?: Record<string, Issue[]> }

function refresh(postId?: string) {
  revalidatePath('/calendar')
  revalidatePath('/pendientes')
  if (postId) revalidatePath(`/posts/${postId}`)
}

/** Lo que debe cumplir una publicación para programarse; null si está bien. */
async function checkSchedule(input: SaveInput, brand: BrandLite): Promise<ActionResult | null> {
  const scheduledAt = input.scheduledLocal ? brandLocalToUtc(input.scheduledLocal, brand.timezone) : null
  if (!scheduledAt) return { ok: false, error: 'Elige fecha y hora.' }
  if (new Date(scheduledAt).getTime() <= Date.now()) return { ok: false, error: 'La fecha y hora ya pasaron.' }
  const supabase = await createClient()
  const ready = await checkScheduleReady(supabase, {
    brandId: brand.id,
    caption: input.caption,
    mediaIds: input.mediaIds,
    targets: input.targets.map((t) => ({ accountId: t.accountId, format: t.format, captionOverride: t.captionOverride })),
    cover: input.cover,
  })
  return ready.ok ? null : { ok: false, error: ready.error, issues: ready.issues }
}

/** Guarda la publicación; con intent 'schedule' además valida con las reglas de cada red y la programa. */
export async function savePost(rawInput: SaveInput, intent: 'draft' | 'schedule'): Promise<ActionResult> {
  // Lo que se valida es exactamente lo que se guarda: un texto propio en blanco usa el texto base (como en el worker).
  const input = { ...rawInput, targets: rawInput.targets.map((t) => ({ ...t, captionOverride: normalizeOverride(t.captionOverride) })) }
  const supabase = await createClient()
  const brand = await loadBrand(input.brandId)
  if (!brand) return { ok: false, error: 'Marca no encontrada.' }
  const scheduledAt = input.scheduledLocal ? brandLocalToUtc(input.scheduledLocal, brand.timezone) : null
  // Lo que llega del navegador se normaliza; se copia a un objeto literal porque la interfaz no encaja en el tipo Json.
  const tiktok = { ...readTikTokOptions({ tiktok: rawInput.tiktok }) }
  const collaborators = readCollaborators({ instagram: { collaborators: rawInput.collaborators } })
  const cover = readCover({ instagram: { cover: rawInput.cover } })
  const storyAssist = readStoryAssist({ storyAssist: rawInput.storyAssist })
  const instagram = { ...(collaborators.length ? { collaborators } : {}), ...(cover ? { cover } : {}) }
  if (collaborators.length > MAX_COLLABORATORS) return { ok: false, error: `Instagram permite máximo ${MAX_COLLABORATORS} colaboradores.`, postId: input.postId ?? undefined }
  if (storyAssist?.linkUrl && !/^https?:\/\//i.test(storyAssist.linkUrl)) {
    return { ok: false, error: 'El enlace para el sticker debe empezar con https:// o http://.', postId: input.postId ?? undefined }
  }

  if (intent === 'schedule') {
    const problem = await checkSchedule(input, brand)
    if (problem) return problem
  }

  // Si estaba programada, primero se desprograma (la base no deja editar lo programado).
  let unscheduled = false
  if (input.postId) {
    const existing = await loadPost(input.postId)
    if (existing && existing.targets.some((t) => t.status === 'scheduled' || t.status === 'pending_approval')) {
      const { error } = await supabase.rpc('unschedule_post', { p_post_id: input.postId })
      if (error) return { ok: false, error: dbErrorMessage(error), postId: input.postId }
      unscheduled = true
    }
  }

  const { data: postId, error } = await supabase.rpc('save_post_draft', {
    p_brand_id: brand.id,
    p_base_caption: input.caption,
    p_targets: input.targets.map((t) => ({
      social_account_id: t.accountId,
      format: t.format,
      caption_override: t.captionOverride,
      // Se guardan en todos los destinos; cada red lee solo las suyas.
      options: {
        tiktok,
        ...(Object.keys(instagram).length ? { instagram } : {}),
        ...(t.format === 'story' && storyAssist ? { storyAssist: { ...storyAssist } } : {}),
      },
      media_ids: input.mediaIds,
    })),
    p_scheduled_at: scheduledAt ?? undefined,
    p_post_id: input.postId ?? undefined,
  })
  if (error || !postId) {
    if (unscheduled) refresh(input.postId ?? undefined)
    const prefix = unscheduled ? 'No se guardaron los cambios y la publicación quedó desprogramada: ' : ''
    return { ok: false, error: prefix + dbErrorMessage(error), postId: input.postId ?? undefined }
  }

  // La campaña no forma parte del contenido: se liga aparte y, si falla, no impide programar
  // (si no, una publicación desprogramada arriba se quedaría así sin avisar).
  const { error: campaignError } = await supabase.rpc('set_post_campaign', { p_post_id: postId, p_campaign_id: input.campaignId ?? undefined })
  const campaignNote = campaignError ? ' Además, no se pudo ligar a la campaña.' : ''

  if (intent === 'schedule') {
    const { error: scheduleError } = await supabase.rpc('schedule_post', { p_post_id: postId })
    if (scheduleError) {
      refresh(postId)
      return { ok: false, error: `Se guardó como borrador, pero no se programó: ${dbErrorMessage(scheduleError)}${campaignNote}`, postId }
    }
  }
  refresh(postId)
  if (campaignError) {
    return { ok: false, error: `${intent === 'schedule' ? 'Se programó' : 'Se guardó'}, pero no se pudo ligar a la campaña.`, postId }
  }
  return { ok: true, postId }
}

/** Programa la publicación para salir en la siguiente vuelta del worker, con las mismas validaciones. */
export async function publishNow(input: SaveInput): Promise<ActionResult> {
  const role = await getMyRole()
  if (role !== 'admin') return { ok: false, error: 'Solo un administrador puede publicar directo; envíala a aprobación.', postId: input.postId ?? undefined }
  const brand = await loadBrand(input.brandId)
  if (!brand) return { ok: false, error: 'Marca no encontrada.' }
  if (input.postId && await postNeedsApproval(input.postId)) return { ok: false, error: NEEDS_APPROVAL_NOW, postId: input.postId }
  return savePost({ ...input, scheduledLocal: publishNowLocal(new Date(), brand.timezone) }, 'schedule')
}

export type SeparateResult =
  | { ok: true; postIds: string[] }
  | { ok: false; error: string; savedMediaIds: string[]; issues?: Record<string, Issue[]> }

const MAX_SEPARATE = 35

/**
 * Crea una publicación por archivo. Primero revisa todas, para no dejar la tanda a medias por un aviso de validación.
 * Si algo falla después, informa qué archivos ya quedaron guardados para que un reintento no los duplique.
 */
export async function saveSeparatePosts(rawInputs: SaveInput[], intent: 'draft' | 'schedule'): Promise<SeparateResult> {
  if (rawInputs.length === 0 || rawInputs.length > MAX_SEPARATE) return { ok: false, error: `Se pueden crear hasta ${MAX_SEPARATE} publicaciones a la vez.`, savedMediaIds: [] }
  const inputs = rawInputs.map((i) => ({ ...i, postId: null, targets: i.targets.map((t) => ({ ...t, captionOverride: normalizeOverride(t.captionOverride) })) }))
  if (intent === 'schedule') {
    for (const input of inputs) {
      const brand = await loadBrand(input.brandId)
      if (!brand) return { ok: false, error: 'Marca no encontrada.', savedMediaIds: [] }
      const problem = await checkSchedule(input, brand)
      if (problem && !problem.ok) return { ok: false, error: problem.error, savedMediaIds: [], issues: problem.issues }
    }
  }
  const postIds: string[] = []
  const savedMediaIds: string[] = []
  for (const input of inputs) {
    const result = await savePost(input, intent)
    if (result.ok) {
      postIds.push(result.postId)
      savedMediaIds.push(...input.mediaIds)
      continue
    }
    // Con postId, ese archivo sí quedó guardado (como borrador) aunque no se programara.
    if (result.postId) savedMediaIds.push(...input.mediaIds)
    const done = savedMediaIds.length ? ` Ya quedaron ${savedMediaIds.length} de ${inputs.length} en el calendario; los demás siguen aquí.` : ''
    return { ok: false, error: `${result.error}${done}`, savedMediaIds, issues: result.issues }
  }
  return { ok: true, postIds }
}

async function simpleRpc(name: 'unschedule_post' | 'approve_post', postId: string): Promise<ActionResult> {
  const supabase = await createClient()
  const { error } = await supabase.rpc(name, { p_post_id: postId })
  refresh(postId)
  return error ? { ok: false, error: dbErrorMessage(error), postId } : { ok: true, postId }
}

export async function unschedulePost(postId: string) {
  return simpleRpc('unschedule_post', postId)
}

export async function approvePost(postId: string) {
  return simpleRpc('approve_post', postId)
}

export async function retryTarget(postId: string, targetId: string): Promise<ActionResult> {
  const supabase = await createClient()
  const { error } = await supabase.rpc('retry_target', { p_target_id: targetId })
  refresh(postId)
  return error ? { ok: false, error: dbErrorMessage(error), postId } : { ok: true, postId }
}

export async function resolveReview(postId: string, targetId: string, published: boolean, permalink: string): Promise<ActionResult> {
  const supabase = await createClient()
  const { error } = await supabase.rpc('resolve_review', {
    p_target_id: targetId,
    p_published: published,
    p_permalink: permalink.trim() || undefined,
  })
  refresh(postId)
  return error ? { ok: false, error: dbErrorMessage(error), postId } : { ok: true, postId }
}

export async function trashPost(postId: string): Promise<ActionResult> {
  const { failed } = await trashPosts(await createClient(), [postId])
  refresh(postId)
  revalidatePath('/papelera')
  return failed.length ? { ok: false, error: failed[0].error, postId } : { ok: true, postId }
}

/** Selección múltiple: las que se pueden se van; las demás regresan con su motivo. */
export async function trashMany(postIds: string[]) {
  const outcome = await trashPosts(await createClient(), [...new Set(postIds)].slice(0, 100))
  refresh()
  revalidatePath('/papelera')
  return outcome
}

export async function restoreFromTrash(postId: string): Promise<ActionResult> {
  const r = await restorePost(await createClient(), postId)
  refresh(postId)
  revalidatePath('/papelera')
  return r.ok ? { ok: true, postId } : { ok: false, error: r.error, postId }
}

export async function purgeFromTrash(postId: string): Promise<ActionResult> {
  const r = await purgePost(await createClient(), postId)
  revalidatePath('/papelera')
  return r.ok ? { ok: true, postId } : { ok: false, error: r.error, postId }
}

export async function removeFromNetwork(postId: string, targetId: string): Promise<RemovalResult> {
  const r = await requestRemoval(await createClient(), targetId)
  refresh(postId)
  return r
}

export async function markRemoved(postId: string, targetId: string): Promise<ActionResult> {
  const r = await markRemovedManual(await createClient(), targetId)
  refresh(postId)
  revalidatePath('/papelera')
  return r.ok ? { ok: true, postId } : { ok: false, error: r.error, postId }
}

/** Mueve la publicación a otro día conservando la hora local de la marca (arrastrar en el calendario). */
export async function reschedulePost(postId: string, newDayKey: string): Promise<ActionResult> {
  const bundle = await loadPost(postId)
  if (!bundle?.post.scheduled_at) return { ok: false, error: 'La publicación no tiene fecha.' }
  if (!isEditable(bundle.targets)) return { ok: false, error: 'Ya está saliendo o salió; no se puede mover.', postId }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(newDayKey)) return { ok: false, error: 'Día inválido.', postId }
  if (dayKeyInTz(bundle.post.scheduled_at, bundle.brand.timezone) === newDayKey) return { ok: true, postId }
  const local = `${newDayKey}T${timeInTz(bundle.post.scheduled_at, bundle.brand.timezone)}`
  const scheduledAt = brandLocalToUtc(local, bundle.brand.timezone)
  if (new Date(scheduledAt).getTime() <= Date.now()) return { ok: false, error: 'No se puede mover a una fecha que ya pasó.', postId }

  const supabase = await createClient()
  // Mover es reprogramar: lo vencido o fallido también queda programado en la nueva fecha.
  const wasScheduled = schedulesOnMove(bundle.targets)
  if (wasScheduled) {
    const { error } = await supabase.rpc('unschedule_post', { p_post_id: postId })
    if (error) return { ok: false, error: dbErrorMessage(error), postId }
  }
  const { error: updateError } = await supabase.from('posts').update({ scheduled_at: scheduledAt }).eq('id', postId)
  if (updateError) {
    refresh(postId)
    const prefix = wasScheduled ? 'No se movió y la publicación quedó desprogramada: ' : ''
    return { ok: false, error: prefix + dbErrorMessage(updateError), postId }
  }
  if (wasScheduled) {
    const { error } = await supabase.rpc('schedule_post', { p_post_id: postId })
    if (error) {
      refresh(postId)
      return { ok: false, error: `Se movió, pero quedó como borrador: ${dbErrorMessage(error)}`, postId }
    }
  }
  refresh(postId)
  return { ok: true, postId }
}

/** Crea un borrador nuevo con el mismo texto, redes y archivos (si siguen disponibles en R2). */
export async function duplicatePost(postId: string): Promise<ActionResult> {
  const bundle = await loadPost(postId)
  if (!bundle) return { ok: false, error: 'Publicación no encontrada.' }
  const supabase = await createClient()
  let usableMediaIds = bundle.mediaIds
  if (usableMediaIds.length) {
    const { data: assets } = await supabase.from('media_assets').select('id').in('id', usableMediaIds).is('purged_at', null)
    const alive = new Set((assets ?? []).map((a) => a.id))
    usableMediaIds = usableMediaIds.filter((id) => alive.has(id))
  }
  const { data: newId, error } = await supabase.rpc('save_post_draft', {
    p_brand_id: bundle.post.brand_id,
    p_base_caption: bundle.post.base_caption,
    p_targets: bundle.targets.map((t) => ({
      social_account_id: t.social_account_id,
      format: t.format,
      caption_override: t.caption_override,
      options: (t.options ?? {}) as Json,
      media_ids: usableMediaIds,
    })),
  })
  if (error || !newId) return { ok: false, error: dbErrorMessage(error) }
  refresh(newId)
  return { ok: true, postId: newId }
}
