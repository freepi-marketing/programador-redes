import type { Db } from '@programador/db'
import { probe, thumbnail } from '../media/ffprobe'
import { describeProbeError } from '../media/errors'
import { thumbnailPathFor } from '../media/paths'

/** Mide los medios recién subidos y genera su miniatura. Un archivo ilegible queda con probe_error y no se reintenta. */
export async function probePendingMedia(db: Db, limit = 5): Promise<void> {
  const { data: assets, error } = await db
    .from('media_assets')
    .select('id, kind, storage_path')
    .not('uploaded_at', 'is', null)
    .is('probed_at', null)
    .is('probe_error', null)
    .order('created_at')
    .limit(limit)
  if (error) throw error

  for (const asset of assets ?? []) {
    try {
      const { data: signed, error: signError } = await db.storage.from('media').createSignedUrl(asset.storage_path, 600)
      if (signError) throw signError
      const meta = await probe(signed.signedUrl)
      const thumb = await thumbnail(signed.signedUrl, asset.kind)
      const thumbPath = thumbnailPathFor(asset.id)
      const { error: uploadError } = await db.storage.from('media').upload(thumbPath, thumb, { contentType: 'image/jpeg', upsert: true })
      if (uploadError) throw uploadError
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
      await db.from('media_assets').update({ probe_error: message }).eq('id', asset.id)
      console.error(`[probe-media] ${asset.id} ${message}`)
    }
  }
}
