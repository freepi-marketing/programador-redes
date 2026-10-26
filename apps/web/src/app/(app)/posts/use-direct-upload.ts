'use client'

import { useState } from 'react'
import { putPart, uploadParts } from '@/lib/media/multipart'
import type { LibraryItem } from '@/lib/posts/queries'
import { abortMediaUpload, completeMediaUpload, startMediaUpload } from '../brands/[id]/media/actions'

export const UPLOAD_ACCEPT = 'image/jpeg,image/png,video/mp4,video/quicktime'

export interface UploadingItem {
  key: string
  name: string
  kind: 'image' | 'video'
  localUrl: string
  progress: number
  error?: string
}

/**
 * Sube archivos a la biblioteca de la marca desde el editor (mismas acciones que la biblioteca).
 * Al terminar entrega el archivo como "procesándose" y su copia local para la vista previa.
 */
export function useDirectUpload(brandId: string, onUploaded: (item: LibraryItem, localUrl: string) => void) {
  const [uploads, setUploads] = useState<UploadingItem[]>([])
  const patch = (key: string, change: Partial<UploadingItem>) =>
    setUploads((prev) => prev.map((u) => (u.key === key ? { ...u, ...change } : u)))

  async function uploadOne(file: File) {
    const key = crypto.randomUUID()
    const localUrl = URL.createObjectURL(file)
    const kind = file.type.startsWith('video/') ? 'video' : 'image'
    setUploads((prev) => [...prev, { key, name: file.name, kind, localUrl, progress: 0 }])
    // Un fallo de red en cualquier paso debe terminar en error visible: si no, `busy` queda en true y bloquea guardar.
    let started: Awaited<ReturnType<typeof startMediaUpload>>
    try {
      started = await startMediaUpload({ brandId, filename: file.name, mime: file.type, size: file.size })
    } catch {
      return patch(key, { error: 'Falló la subida. Intenta de nuevo.' })
    }
    if ('error' in started) return patch(key, { error: started.error })
    const assetId = started.assetId
    try {
      const parts = await uploadParts(file, started.parts, started.partSize, {
        put: putPart,
        onProgress: (bytes) => patch(key, { progress: file.size ? Math.round((bytes / file.size) * 100) : 100 }),
      })
      const done = await completeMediaUpload(started.assetId, parts)
      if ('error' in done) return patch(key, { error: done.error })
      setUploads((prev) => prev.filter((u) => u.key !== key))
      onUploaded(
        { id: started.assetId, name: file.name, thumbUrl: null, ready: false, failed: false, kind, mime: file.type, width: 0, height: 0, durationSec: null, sizeBytes: file.size, videoCodec: null },
        localUrl,
      )
    } catch {
      patch(key, { error: 'Falló la subida. Intenta de nuevo.' })
      await abortMediaUpload(assetId).catch(() => {})
    }
  }

  return {
    uploads,
    busy: uploads.some((u) => !u.error),
    upload: (files: FileList | File[]) => Promise.all(Array.from(files).map(uploadOne)),
    dismiss: (key: string) => setUploads((prev) => prev.filter((u) => u.key !== key)),
  }
}
