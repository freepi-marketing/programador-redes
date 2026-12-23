import { randomUUID } from 'node:crypto'
import type { Db } from '@programador/db'
import type { Storage } from '@programador/storage'
import { MAX_UPLOAD_BYTES, safeFileName, validateUploadRequest, type MediaKind } from './rules'

// Sin 'server-only' a propósito: así se prueba con vitest. Solo la importa la ruta del MCP.

/** Vigencia de la URL firmada PUT para subir directo desde máquina local (15 minutos). */
export const DIRECT_UPLOAD_TTL_SEC = 900

export type StartDirectUploadResult =
  | { ok: true; assetId: string; name: string; kind: MediaKind; mime: string; uploadUrl: string; expiresInSec: number }
  | { ok: false; error: string }

export type CompleteDirectUploadResult =
  | { ok: true; assetId: string; name: string; kind: MediaKind; sizeBytes: number }
  | { ok: false; error: string }

export interface DirectUploadDeps {
  storage: Pick<Storage, 'presignPut' | 'head' | 'remove'>
  /** Cliente con service role: la marca o el asset ya se revisaron con RLS del usuario. */
  service: Db
}

export async function startDirectUpload(
  deps: DirectUploadDeps,
  input: { brandId: string; filename: string; mime: string; sizeBytes: number },
): Promise<StartDirectUploadResult> {
  const check = validateUploadRequest(input.mime, input.sizeBytes)
  if (!check.ok) return { ok: false, error: check.error }

  const id = randomUUID()
  const name = safeFileName(input.filename)
  const key = `${input.brandId}/${id}/${name}`

  const { error } = await deps.service.from('media_assets').insert({
    id,
    brand_id: input.brandId,
    storage_path: key,
    kind: check.kind,
    mime: input.mime,
    size_bytes: input.sizeBytes,
    upload_id: null,
  })
  if (error) return { ok: false, error: 'No se pudo registrar el archivo.' }

  try {
    const uploadUrl = await deps.storage.presignPut(key, input.mime, input.sizeBytes, DIRECT_UPLOAD_TTL_SEC)
    return { ok: true, assetId: id, name, kind: check.kind, mime: input.mime, uploadUrl, expiresInSec: DIRECT_UPLOAD_TTL_SEC }
  } catch {
    await deps.service.from('media_assets').delete().eq('id', id)
    return { ok: false, error: 'No se pudo generar el enlace de subida.' }
  }
}

export async function completeDirectUpload(
  deps: DirectUploadDeps,
  asset: { id: string; storagePath: string; kind: MediaKind },
): Promise<CompleteDirectUploadResult> {
  const head = await deps.storage.head(asset.storagePath)
  if (!head) {
    return {
      ok: false,
      error: 'Todavía no llega el archivo al almacenamiento. Sube el archivo con HTTP PUT a upload_url y vuelve a llamar complete_media_upload.',
    }
  }

  if (head.size <= 0) {
    await deps.storage.remove(asset.storagePath).catch(() => undefined)
    await deps.service.from('media_assets').delete().eq('id', asset.id)
    return { ok: false, error: 'El archivo subido está vacío.' }
  }

  if (head.size > MAX_UPLOAD_BYTES) {
    await deps.storage.remove(asset.storagePath).catch(() => undefined)
    await deps.service.from('media_assets').delete().eq('id', asset.id)
    return { ok: false, error: 'El archivo pesa más de 1 GB.' }
  }

  const { error } = await deps.service
    .from('media_assets')
    .update({ uploaded_at: new Date().toISOString(), size_bytes: head.size })
    .eq('id', asset.id)
    .is('uploaded_at', null)
  if (error) return { ok: false, error: 'No se pudo confirmar la subida.' }

  const name = asset.storagePath.split('/').pop() || 'archivo'
  return { ok: true, assetId: asset.id, name, kind: asset.kind, sizeBytes: head.size }
}
