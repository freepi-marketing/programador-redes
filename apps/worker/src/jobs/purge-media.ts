import type { Db } from '@programador/db'
import type { Storage } from '@programador/storage'

/**
 * Archivos publicados hace `days` días sin usos pendientes: se borra de R2 el original (y la copia para publicar)
 * y se marca `purged_at`. La miniatura se queda para el historial. Si un borrado falla, se reintenta otro día.
 */
export async function purgePublishedMedia(db: Db, storage: Storage, days = 30): Promise<void> {
  const { data, error } = await db.rpc('purgeable_media', { p_days: days, p_limit: 50 })
  if (error) throw error
  for (const asset of data ?? []) {
    try {
      const keys = new Set([asset.storage_path, asset.publish_path].filter((k): k is string => Boolean(k)))
      for (const key of keys) await storage.remove(key)
    } catch (err) {
      console.error(`[purge-media] no se pudo borrar ${asset.id}`, err)
      continue
    }
    const { error: markError } = await db.from('media_assets').update({ purged_at: new Date().toISOString() }).eq('id', asset.id)
    if (markError) throw markError
    console.log(`[purge-media] archivado ${asset.id}`)
  }
}
