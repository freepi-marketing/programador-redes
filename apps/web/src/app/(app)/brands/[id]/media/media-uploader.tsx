'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import * as tus from 'tus-js-client'
import { createClient } from '@/lib/supabase/client'
import { createMediaAsset, markMediaUploaded } from './actions'

type Item = { name: string; progress: number; error?: string; done?: boolean }

function uploadWithTus(file: File, objectName: string, getAccessToken: () => Promise<string | undefined>, onProgress: (pct: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const upload = new tus.Upload(file, {
      endpoint: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/upload/resumable`,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: { 'x-upsert': 'false' },
      // Token fresco en cada petición: subidas largas sobreviven a la expiración del JWT (1 h)
      onBeforeRequest: async (req) => {
        const token = await getAccessToken()
        if (token) req.setHeader('authorization', `Bearer ${token}`)
      },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      // Solo se reanuda una subida del mismo objeto (mismo intento/asset), no por nombre/tamaño del archivo
      fingerprint: async () => `supabase-media:${objectName}`,
      chunkSize: 6 * 1024 * 1024, // Supabase exige trozos de 6 MB
      metadata: { bucketName: 'media', objectName, contentType: file.type, cacheControl: '3600' },
      onError: reject,
      onProgress: (sent, total) => onProgress(Math.round((sent / total) * 100)),
      onSuccess: () => resolve(),
    })
    upload.findPreviousUploads().then((previous) => {
      if (previous.length) upload.resumeFromPreviousUpload(previous[0])
      upload.start()
    })
  })
}

export function MediaUploader({ brandId }: { brandId: string }) {
  const router = useRouter()
  const [items, setItems] = useState<Item[]>([])

  const update = (index: number, patch: Partial<Item>) =>
    setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)))

  async function handleFiles(files: FileList) {
    const supabase = createClient()
    const getAccessToken = async () => (await supabase.auth.getSession()).data.session?.access_token
    if (!(await getAccessToken())) return
    const start = items.length
    setItems((prev) => [...prev, ...Array.from(files, (f) => ({ name: f.name, progress: 0 }))])

    await Promise.all(
      Array.from(files, async (file, offset) => {
        const index = start + offset
        const created = await createMediaAsset({ brandId, filename: file.name, mime: file.type, size: file.size })
        if ('error' in created) return update(index, { error: created.error })
        try {
          await uploadWithTus(file, created.objectName, getAccessToken, (progress) => update(index, { progress }))
        } catch {
          return update(index, { error: 'Falló la subida. Intenta de nuevo.' })
        }
        const marked = await markMediaUploaded(created.assetId)
        update(index, 'error' in marked ? { error: marked.error } : { done: true, progress: 100 })
      }),
    )
    router.refresh()
  }

  return (
    <div className="space-y-2">
      <label className="flex cursor-pointer items-center justify-center rounded-lg border-2 border-dashed p-6 text-sm text-gray-600 hover:bg-gray-50">
        <input
          type="file" multiple accept="image/jpeg,image/png,video/mp4,video/quicktime" className="hidden"
          onChange={(e) => e.target.files && handleFiles(e.target.files)}
        />
        Subir fotos o videos (JPG, PNG, MP4, MOV · hasta 1 GB)
      </label>
      {items.map((item, i) => (
        <div key={i} className="flex items-center gap-3 text-sm">
          <span className="w-56 truncate">{item.name}</span>
          {item.error ? (
            <span className="text-red-600">{item.error}</span>
          ) : (
            <>
              <progress value={item.progress} max={100} className="flex-1" />
              <span className="w-24 text-right">{item.done ? 'Listo' : `${item.progress}%`}</span>
            </>
          )}
        </div>
      ))}
    </div>
  )
}
