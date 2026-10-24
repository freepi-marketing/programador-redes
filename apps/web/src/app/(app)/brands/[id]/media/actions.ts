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
