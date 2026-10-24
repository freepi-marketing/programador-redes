'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { putPart, uploadParts } from '@/lib/media/multipart'
import { abortMediaUpload, completeMediaUpload, startMediaUpload } from './actions'

type Item = { name: string; progress: number; error?: string; done?: boolean }

export function MediaUploader({ brandId }: { brandId: string }) {
  const router = useRouter()
  const [items, setItems] = useState<Item[]>([])

  const update = (index: number, patch: Partial<Item>) =>
    setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)))

  async function uploadOne(file: File, index: number) {
    const started = await startMediaUpload({ brandId, filename: file.name, mime: file.type, size: file.size })
    if ('error' in started) return update(index, { error: started.error })
    try {
      const parts = await uploadParts(file, started.parts, started.partSize, {
        put: putPart,
        onProgress: (bytes) => update(index, { progress: Math.round((bytes / file.size) * 100) }),
      })
      const done = await completeMediaUpload(started.assetId, parts)
      update(index, 'error' in done ? { error: done.error } : { done: true, progress: 100 })
    } catch {
      await abortMediaUpload(started.assetId)
      update(index, { error: 'Falló la subida. Intenta de nuevo.' })
    }
  }

  async function handleFiles(files: FileList) {
    const start = items.length
    const list = Array.from(files)
    setItems((prev) => [...prev, ...list.map((f) => ({ name: f.name, progress: 0 }))])
    await Promise.all(list.map((file, offset) => uploadOne(file, start + offset)))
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
