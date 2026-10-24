import type { Db } from '@programador/db'
import type { Storage } from '@programador/storage'
import { describeProbeError, isContentError } from '../media/errors'
import { assertKindMatches, probe, thumbnail } from '../media/ffprobe'
import { thumbnailPathFor } from '../media/paths'
import { MAX_PROBE_ATTEMPTS, probeRetryDelaySec } from '../media/retry'

/**
 * Mide los medios recién subidos y genera su miniatura.
 * Un archivo ilegible queda con probe_error de inmediato; los errores temporales (red, R2, base) se reintentan con espera creciente.
 */
export async function probePendingMedia({ db, storage }: { db: Db; storage: Storage }, limit = 3): Promise<void> {
  const { data: assets, error } = await db.rpc('claim_media_to_probe', { p_limit: limit })
  if (error) throw error

  for (const asset of assets ?? []) {
    try {
      const url = await storage.presignGet(asset.storage_path, 600)
      const meta = await probe(url)
      assertKindMatches(asset.kind, meta)
      const thumbPath = thumbnailPathFor(asset.id)
      await storage.put(thumbPath, await thumbnail(url, asset.kind), 'image/jpeg')
      const { error: updateError } = await db
        .from('media_assets')
        .update({
          width: meta.width,
          height: meta.height,
          duration_sec: asset.kind === 'video' ? meta.durationSec : null,
          thumbnail_path: thumbPath,
          probed_at: new Date().toISOString(),
        })
        .eq('id', asset.id)
      if (updateError) throw updateError
      console.log(`[probe-media] ${asset.id} ${meta.width}x${meta.height}`)
    } catch (err) {
      const message = describeProbeError(err)
      const attempts = asset.probe_attempts + 1
      const giveUp = isContentError(err) || attempts >= MAX_PROBE_ATTEMPTS
      await db
        .from('media_assets')
        .update(
          giveUp
            ? { probe_attempts: attempts, probe_error: message }
            : { probe_attempts: attempts, next_probe_at: new Date(Date.now() + probeRetryDelaySec(attempts) * 1000).toISOString() },
        )
        .eq('id', asset.id)
      console.error(`[probe-media] ${asset.id} intento ${attempts}${giveUp ? ' (definitivo)' : ''}: ${message}`)
    }
  }
}
