import type { Db } from '@programador/db'
import type { Storage } from '@programador/storage'

export async function purgeExpiredOauthSessions(db: Db): Promise<void> {
  const { data, error } = await db.rpc('purge_expired_oauth_sessions')
  if (error) throw error
  if (data) console.log(`[housekeeping] ${data} sesiones OAuth vencidas eliminadas`)
}

/** Subidas que nadie terminó en `olderThanHours`: se cancelan en R2 (o se borra el objeto) y se elimina la fila. */
export async function abortAbandonedUploads(db: Db, storage: Storage, olderThanHours = 24): Promise<void> {
  const cutoff = new Date(Date.now() - olderThanHours * 3600_000).toISOString()
  const { data, error } = await db
    .from('media_assets')
    .select('id, storage_path, upload_id')
    .is('uploaded_at', null)
    .lt('created_at', cutoff)
    .limit(20)
  if (error) throw error
  for (const asset of data ?? []) {
    if (asset.upload_id) await storage.abortMultipart(asset.storage_path, asset.upload_id).catch(() => undefined)
    await storage.remove(asset.storage_path).catch(() => undefined)
    await db.from('media_assets').delete().eq('id', asset.id)
    console.log(`[housekeeping] subida abandonada eliminada ${asset.id}`)
  }
}
