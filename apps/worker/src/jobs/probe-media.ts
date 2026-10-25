import type { Db } from '@programador/db'
import type { Storage } from '@programador/storage'
import { describeProbeError, isContentError } from '../media/errors'
import { assertKindMatches, assertMimeMatches, probe, thumbnail, toJpeg } from '../media/ffprobe'
import { derivedJpegPathFor, thumbnailPathFor } from '../media/paths'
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
      assertMimeMatches(asset.mime, meta.codec)
      let publish = { path: asset.storage_path, mime: asset.mime, size: asset.size_bytes }
      if (asset.mime === 'image/png') {
        const jpeg = await toJpeg(url)
        const path = derivedJpegPathFor(asset.id)
        await storage.put(path, jpeg, 'image/jpeg')
        publish = { path, mime: 'image/jpeg', size: jpeg.length }
      }
      const thumbPath = thumbnailPathFor(asset.id)
      await storage.put(thumbPath, await thumbnail(url, asset.kind), 'image/jpeg')
      const { error: updateError } = await db
        .from('media_assets')
        .update({
          width: meta.width,
          height: meta.height,
          duration_sec: asset.kind === 'video' ? meta.durationSec : null,
          thumbnail_path: thumbPath,
          video_codec: asset.kind === 'video' ? meta.codec : null,
          publish_path: publish.path,
          publish_mime: publish.mime,
          publish_size_bytes: publish.size,
          probed_at: new Date().toISOString(),
        })
        .eq('id', asset.id)
      if (updateError) throw updateError
      console.log(`[probe-media] ${asset.id} ${meta.width}x${meta.height}`)
    } catch (err) {
      const message = describeProbeError(err)
      const attempts = asset.probe_attempts
      const giveUp = isContentError(err) || attempts >= MAX_PROBE_ATTEMPTS
      await db
        .from('media_assets')
        .update(
          giveUp
            ? { probe_error: message }
            : { next_probe_at: new Date(Date.now() + probeRetryDelaySec(attempts) * 1000).toISOString() },
        )
        .eq('id', asset.id)
      console.error(`[probe-media] ${asset.id} intento ${attempts}${giveUp ? ' (definitivo)' : ''}: ${message}`)
    }
  }
}
