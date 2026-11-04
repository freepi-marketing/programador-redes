'use client'

import { useEffect, useRef, useState } from 'react'
import { ImageUp, X } from 'lucide-react'
import type { ReelCover } from '@programador/publishers/rules'
import { NetworkIcon } from '@/components/ui/network-icon'
import type { LibraryItem } from '@/lib/posts/queries'
import { cn } from '@/lib/ui/cn'
import { videoUrl } from './media-actions'
import { UPLOAD_ACCEPT, useDirectUpload } from './use-direct-upload'

type Mode = 'auto' | 'frame' | 'image'
const MODES: { value: Mode; label: string }[] = [
  { value: 'auto', label: 'Automática' },
  { value: 'frame', label: 'Cuadro del video' },
  { value: 'image', label: 'Imagen' },
]
const seconds = (ms: number) => `${(ms / 1000).toLocaleString('es-MX', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`
const isVertical = (m: LibraryItem) => m.width > 0 && Math.abs(m.width / m.height - 9 / 16) < 0.02

/** Portada del reel de Instagram: la de Instagram, un cuadro del video o una imagen de la biblioteca. */
export function CoverField({ brandId, video, localVideoUrl, images, value, onChange, onUploaded, previewUrl }: {
  brandId: string
  video: LibraryItem
  /** Copia local si el video se acaba de subir: no hay que pedir la URL firmada. */
  localVideoUrl?: string
  images: LibraryItem[]
  value: ReelCover | null
  onChange: (next: ReelCover | null) => void
  onUploaded: (item: LibraryItem, localUrl: string) => void
  previewUrl: (m: LibraryItem) => string | null
}) {
  const mode: Mode = value?.kind ?? 'auto'
  const [src, setSrc] = useState<string | null>(localVideoUrl ?? null)
  const ref = useRef<HTMLVideoElement>(null)
  const durationMs = Math.max(0, Math.floor((video.durationSec ?? 0) * 1000) - 100)
  const offsetMs = value?.kind === 'frame' ? Math.min(value.offsetMs, durationMs) : 0
  const { uploads, upload } = useDirectUpload(brandId, (item, localUrl) => {
    onUploaded(item, localUrl)
    onChange({ kind: 'image', mediaId: item.id })
  })

  useEffect(() => {
    if (mode !== 'frame' || src) return
    // Sin URL el video no se ve, pero el segundo elegido se guarda igual.
    videoUrl(brandId, video.id).then(setSrc).catch(() => undefined)
  }, [mode, src, brandId, video.id])

  useEffect(() => {
    if (ref.current && mode === 'frame') ref.current.currentTime = offsetMs / 1000
  }, [offsetMs, mode, src])

  const chosen = value?.kind === 'image' ? images.find((m) => m.id === value.mediaId) : undefined
  const choices = images.filter((m) => !m.failed)
  const uploading = uploads.find((u) => !u.error)

  return (
    <section className="space-y-3 rounded-row border border-line bg-bg p-3" aria-label="Portada del reel">
      <h3 className="eyebrow flex items-center gap-1.5"><NetworkIcon network="instagram" className="size-3.5" />Portada del reel</h3>
      <div className="inline-flex flex-wrap rounded-ctrl border border-line bg-surface p-0.5" role="radiogroup" aria-label="Tipo de portada">
        {MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            role="radio"
            aria-checked={mode === m.value}
            onClick={() => onChange(m.value === 'auto' ? null : m.value === 'frame' ? { kind: 'frame', offsetMs } : chosen ? value : choices[0] ? { kind: 'image', mediaId: choices[0].id } : null)}
            className={cn('rounded-[6px] px-3 py-1 text-control', mode === m.value ? 'bg-line text-fg' : 'text-fg-2 hover:text-fg')}
          >
            {m.label}
          </button>
        ))}
      </div>

      {mode === 'auto' && <p className="text-meta text-muted">Instagram elige la portada.</p>}

      {mode === 'frame' && (
        <div className="flex flex-wrap items-start gap-3">
          <div className="grid aspect-[9/16] w-28 shrink-0 place-items-center overflow-hidden rounded-chip bg-line">
            {src ? <video ref={ref} src={src} muted playsInline preload="auto" className="size-full object-cover" aria-label="Cuadro elegido" /> : <span className="p-2 text-center text-meta text-muted">Cargando video…</span>}
          </div>
          <div className="min-w-48 flex-1 space-y-1.5">
            <input
              type="range"
              min={0}
              max={durationMs}
              step={100}
              value={offsetMs}
              onChange={(e) => onChange({ kind: 'frame', offsetMs: Number(e.target.value) })}
              aria-label="Segundo del video para la portada"
              className="w-full accent-pink"
            />
            <p className="font-mono text-meta text-muted">{seconds(offsetMs)} de {seconds(durationMs)}</p>
          </div>
        </div>
      )}

      {mode === 'image' && (
        <div className="space-y-2">
          <ul className="flex max-h-48 flex-wrap gap-2 overflow-y-auto">
            <li>
              <label className="grid aspect-[9/16] w-20 cursor-pointer place-items-center rounded-chip border-2 border-dashed border-line-strong text-center text-meta text-fg-2 hover:border-pink">
                <input type="file" accept={UPLOAD_ACCEPT.split(',').filter((t) => t.startsWith('image/')).join(',')} className="sr-only" onChange={(e) => { if (e.target.files?.length) upload(e.target.files); e.target.value = '' }} />
                <span className="flex flex-col items-center gap-1"><ImageUp className="size-4 text-pink" aria-hidden />{uploading ? `${Math.round(uploading.progress * 100)}%` : 'Subir'}</span>
              </label>
            </li>
            {choices.map((m) => {
              const url = previewUrl(m)
              const on = value?.kind === 'image' && value.mediaId === m.id
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    title={m.name}
                    onClick={() => onChange({ kind: 'image', mediaId: m.id })}
                    className={cn('relative grid aspect-[9/16] w-20 place-items-center overflow-hidden rounded-chip bg-line', on && 'ring-2 ring-pink')}
                  >
                    {url ? <img src={url} alt="" className="absolute inset-0 size-full object-cover" /> : <span className="p-1 text-meta text-muted">{m.ready ? m.name : 'Procesando…'}</span>}
                  </button>
                </li>
              )
            })}
          </ul>
          {value?.kind === 'image' && !chosen && <p className="flex items-center gap-1 text-meta text-muted"><X className="size-3" aria-hidden />Esa imagen ya no está en la biblioteca; elige otra.</p>}
          {chosen && !isVertical(chosen) && chosen.ready && <p className="text-meta text-active-text">La portada se ve mejor vertical 9:16; Instagram la recorta.</p>}
          {chosen && !chosen.ready && <p className="text-meta text-muted">La imagen se está procesando; se puede programar en cuanto termine.</p>}
        </div>
      )}
    </section>
  )
}
