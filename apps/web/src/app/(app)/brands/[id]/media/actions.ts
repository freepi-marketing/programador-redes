'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { safeFileName, validateUploadRequest } from '@/lib/media/rules'
import { createClient } from '@/lib/supabase/server'

export type CreateMediaResult = { assetId: string; objectName: string } | { error: string }

export async function createMediaAsset(input: { brandId: string; filename: string; mime: string; size: number }): Promise<CreateMediaResult> {
  const check = validateUploadRequest(input.mime, input.size)
  if (!check.ok) return { error: check.error }
  const supabase = await createClient()
  const id = randomUUID()
  const objectName = `${input.brandId}/${id}/${safeFileName(input.filename)}`
  const { error } = await supabase.from('media_assets').insert({
    id,
    brand_id: input.brandId,
    storage_path: objectName,
    kind: check.kind,
    mime: input.mime,
    size_bytes: input.size,
  })
  if (error) return { error: 'No se pudo registrar el archivo.' }
  return { assetId: id, objectName }
}

export async function markMediaUploaded(assetId: string): Promise<{ ok: true } | { error: string }> {
  const supabase = await createClient()
  const { data: asset } = await supabase.from('media_assets').select('brand_id, storage_path').eq('id', assetId).maybeSingle()
  if (!asset) return { error: 'Archivo no encontrado.' }

  const parts = asset.storage_path.split('/')
  const name = parts.pop()!
  const { data: files } = await supabase.storage.from('media').list(parts.join('/'), { search: name })
  if (!files?.some((f) => f.name === name)) return { error: 'El archivo no terminó de subir.' }

  const { error } = await supabase.from('media_assets').update({ uploaded_at: new Date().toISOString() }).eq('id', assetId)
  if (error) return { error: 'No se pudo confirmar la subida.' }
  revalidatePath(`/brands/${asset.brand_id}/media`)
  return { ok: true }
}
