'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { putPart } from '@/lib/media/multipart'
import { completeLogoUpload, startLogoUpload } from './actions'

export function LogoUploader({ brandId, logoUrl }: { brandId: string; logoUrl: string | null }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function upload(file: File) {
    start(async () => {
      setError(null)
      const started = await startLogoUpload(brandId, file.type, file.size)
      if ('error' in started) return setError(started.error)
      try {
        const etag = await putPart(started.url, file)
        const done = await completeLogoUpload(brandId, started.key, started.uploadId, etag)
        if ('error' in done) setError(done.error)
        router.refresh()
      } catch {
        setError('Falló la subida del logo.')
      }
    })
  }

  return (
    <div className="flex items-center gap-3">
      {logoUrl ? <img src={logoUrl} alt="Logo" className="h-12 w-12 rounded-full border object-cover" /> : <span className="h-12 w-12 rounded-full border bg-gray-100" />}
      <label className="cursor-pointer text-sm underline">
        {pending ? 'Subiendo…' : logoUrl ? 'Cambiar logo' : 'Subir logo'}
        <input type="file" accept="image/jpeg,image/png" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      </label>
      {error && <span className="text-sm text-red-600">{error}</span>}
    </div>
  )
}
