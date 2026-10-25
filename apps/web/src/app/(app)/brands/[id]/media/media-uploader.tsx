'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Upload } from 'lucide-react'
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
      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-row border-2 border-dashed border-line-strong bg-surface p-6 text-center text-body text-fg-2 hover:border-pink">
        <input
          type="file" multiple accept="image/jpeg,image/png,video/mp4,video/quicktime" className="hidden"
          onChange={(e) => e.target.files && handleFiles(e.target.files)}
        />
        <Upload className="size-5 text-pink" aria-hidden />
        <span>Subir fotos o videos</span>
        <span className="text-meta text-muted">JPG, PNG, MP4 o MOV · hasta 1 GB</span>
      </label>
      {items.map((item, i) => (
        <div key={i} className="flex items-center gap-3 rounded-ctrl border border-line bg-surface px-3 py-2 text-body">
          <span className="w-56 truncate text-fg">{item.name}</span>
          {item.error ? (
            <span className="text-danger-text">{item.error}</span>
          ) : (
            <>
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={item.progress} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full bg-pink transition-all" style={{ width: `${item.progress}%` }} />
              </div>
              <span className="w-16 text-right font-mono text-meta text-muted">{item.done ? 'Listo' : `${item.progress}%`}</span>
            </>
          )}
        </div>
      ))}
    </div>
  )
}
