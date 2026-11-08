'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { PART_SIZE, partCount } from '@programador/storage/parts'
import type { UploadedPart } from '@/lib/media/multipart'
import { MAX_UPLOAD_BYTES, safeFileName, validateUploadRequest } from '@/lib/media/rules'
import { mediaStorage } from '@/lib/storage'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'

export type StartUploadResult =
  | { assetId: string; partSize: number; parts: { partNumber: number; url: string }[] }
  | { error: string }

export async function startMediaUpload(input: { brandId: string; filename: string; mime: string; size: number }): Promise<StartUploadResult> {
  const check = validateUploadRequest(input.mime, input.size)
  if (!check.ok) return { error: check.error }

  // RLS: solo el equipo ve marcas; si no la ve, no puede subir a ella.
  const supabase = await createClient()
  const { data: brand } = await supabase.from('brands').select('id').eq('id', input.brandId).maybeSingle()
  if (!brand) return { error: 'Marca no encontrada.' }

  const storage = mediaStorage()
  const id = randomUUID()
  const key = `${brand.id}/${id}/${safeFileName(input.filename)}`
  const uploadId = await storage.startMultipart(key, input.mime)
  const { error } = await createService().from('media_assets').insert({
    id,
    brand_id: brand.id,
    storage_path: key,
    kind: check.kind,
    mime: input.mime,
    size_bytes: input.size,
    upload_id: uploadId,
  })
  if (error) {
    await storage.abortMultipart(key, uploadId).catch(() => undefined)
    return { error: 'No se pudo registrar el archivo.' }
  }
  return { assetId: id, partSize: PART_SIZE, parts: await storage.presignParts(key, uploadId, partCount(input.size)) }
}

/** Asset visible para el usuario (RLS) cuya subida no ha terminado. */
async function pendingAsset(assetId: string) {
  const supabase = await createClient()
  const { data } = await supabase
    .from('media_assets')
    .select('id, brand_id, storage_path, upload_id, size_bytes')
    .eq('id', assetId)
    .is('uploaded_at', null)
    .maybeSingle()
  return data
}

export async function completeMediaUpload(assetId: string, parts: UploadedPart[]): Promise<{ ok: true } | { error: string }> {
  const asset = await pendingAsset(assetId)
  if (!asset?.upload_id) return { error: 'Archivo no encontrado.' }
  const numbers = parts.map((p) => p.partNumber).sort((a, b) => a - b)
  if (numbers.length !== partCount(asset.size_bytes) || numbers.some((n, i) => n !== i + 1)) {
    return { error: 'Faltan partes del archivo. Intenta de nuevo.' }
  }
  const storage = mediaStorage()
  try {
    await storage.completeMultipart(asset.storage_path, asset.upload_id, parts)
  } catch {
    return { error: 'No se pudo cerrar la subida. Intenta de nuevo.' }
  }

  // El tamaño declarado por el navegador no cuenta: se usa el real del objeto.
  const head = await storage.head(asset.storage_path)
  if (!head) return { error: 'El archivo no terminó de subir.' }
  const service = createService()
  if (head.size > MAX_UPLOAD_BYTES) {
    await storage.remove(asset.storage_path).catch(() => undefined)
    await service.from('media_assets').delete().eq('id', assetId)
    return { error: 'El archivo pesa más de 1 GB.' }
  }
  const { error } = await service
    .from('media_assets')
    .update({ uploaded_at: new Date().toISOString(), upload_id: null, size_bytes: head.size })
    .eq('id', assetId)
  if (error) return { error: 'No se pudo confirmar la subida.' }
  revalidatePath(`/brands/${asset.brand_id}/media`)
  return { ok: true }
}

export async function abortMediaUpload(assetId: string): Promise<void> {
  const asset = await pendingAsset(assetId)
  if (!asset) return
  const storage = mediaStorage()
  if (asset.upload_id) await storage.abortMultipart(asset.storage_path, asset.upload_id).catch(() => undefined)
  // Por si la subida ya se había completado.
  await storage.remove(asset.storage_path).catch(() => undefined)
  await createService().from('media_assets').delete().eq('id', assetId)
}

/**
 * Borra un archivo de la biblioteca. Solo si ninguna publicación lo usa (ni como portada de un reel):
 * lo publicado ya vive en cada red, pero su historial en el planner sigue apuntando al archivo.
 */
export async function deleteMediaAsset(assetId: string): Promise<{ ok: true } | { error: string }> {
  const supabase = await createClient()
  // RLS: si no la ve, no es de su equipo.
  const { data: asset } = await supabase
    .from('media_assets')
    .select('id, brand_id, storage_path, thumbnail_path, publish_path')
    .eq('id', assetId)
    .maybeSingle()
  if (!asset) return { error: 'Archivo no encontrado.' }
  const service = createService()
  const [{ count: used }, { count: asCover }] = await Promise.all([
    service.from('post_target_media').select('post_target_id', { count: 'exact', head: true }).eq('media_asset_id', assetId),
    service.from('post_targets').select('id', { count: 'exact', head: true }).eq('options->instagram->cover->>mediaId', assetId),
  ])
  if (used === null || asCover === null) return { error: 'No se pudo revisar si el archivo está en uso. Intenta de nuevo.' }
  if (used > 0 || asCover > 0) return { error: 'Este archivo está en una publicación. Quítalo de ella (o bórrala) para poder borrarlo.' }

  const { error } = await service.from('media_assets').delete().eq('id', assetId)
  if (error) return { error: 'No se pudo borrar el archivo.' }
  // Los objetos se quitan después: si esto falla, solo queda basura en R2, no un archivo roto en la biblioteca.
  const storage = mediaStorage()
  await Promise.all(
    [asset.storage_path, asset.thumbnail_path, asset.publish_path]
      .filter((k): k is string => Boolean(k))
      .map((k) => storage.remove(k).catch(() => undefined)),
  )
  revalidatePath(`/brands/${asset.brand_id}/media`)
  return { ok: true }
}
