'use client'

import { useState } from 'react'
import { ChevronLeft, ChevronRight, Film, X } from 'lucide-react'
import type { LibraryItem } from '@/lib/posts/queries'
import { cn } from '@/lib/ui/cn'
import { MediaThumb } from './media-thumb'
import type { UploadingItem } from './use-direct-upload'

/** Archivos elegidos (ordenables arrastrando o con flechas) y los que se están subiendo. */
export function MediaStrip({ media, previewUrl, uploads, onRemove, onMove, onReorder, onDismissUpload }: {
  media: LibraryItem[]
  previewUrl: (m: LibraryItem) => string | null
  uploads: UploadingItem[]
  onRemove: (id: string) => void
  onMove: (id: string, delta: number) => void
  onReorder: (dragged: string, target: string) => void
  onDismissUpload: (key: string) => void
}) {
  const [dragging, setDragging] = useState<string | null>(null)
  if (!media.length && !uploads.length) return null
  const iconButton = 'grid size-6 place-items-center rounded-badge'

  return (
    <ol className="flex flex-wrap gap-2">
      {media.map((m, i) => {
        const url = previewUrl(m)
        return (
          <li
            key={m.id}
            draggable
            onDragStart={() => setDragging(m.id)}
            onDragEnd={() => setDragging(null)}
            onDragOver={(e) => dragging && dragging !== m.id && e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              if (dragging) onReorder(dragging, m.id)
              setDragging(null)
            }}
            className={cn('w-24 cursor-grab overflow-hidden rounded-chip border border-line bg-bg active:cursor-grabbing', dragging === m.id && 'opacity-40')}
          >
            <div className="relative aspect-[3/4] bg-line">
              {m.failed ? (
                <span className="absolute inset-0 grid place-items-center p-1 text-center text-meta text-danger-text">No se pudo procesar; quítalo</span>
              ) : url ? (
                <MediaThumb url={url} kind={m.kind} className="absolute inset-0 size-full object-cover" />
              ) : null}
              {m.purged && <span className="absolute inset-x-0 bottom-0 bg-scrim px-1 py-0.5 text-center text-badge text-white">Archivado · súbelo de nuevo</span>}
              {!m.ready && !m.failed && !m.purged && (
                <span className="absolute inset-x-0 bottom-0 space-y-1 bg-scrim px-1.5 pb-1.5 pt-1 text-center text-badge text-white" role="status">
                  Procesando…
                  {/* El servidor no da porcentaje: la barra solo dice que sigue trabajando. */}
                  <span className="relative block h-1 overflow-hidden rounded-full bg-white/20" aria-hidden>
                    <span className="absolute inset-y-0 left-0 w-1/3 rounded-full bg-pink motion-safe:animate-[indeterminate_1.2s_ease-in-out_infinite]" />
                  </span>
                </span>
              )}
              {m.kind === 'video' && <Film className="absolute left-1 top-1 size-4 text-white drop-shadow" aria-label="Video" />}
              <span className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-scrim font-mono text-badge text-white">{i + 1}</span>
            </div>
            <div className="flex items-center justify-between px-0.5">
              <button type="button" onClick={() => onMove(m.id, -1)} aria-label="Mover antes" className={cn(iconButton, 'text-fg-2 hover:bg-line')}><ChevronLeft className="size-3.5" aria-hidden /></button>
              <button type="button" onClick={() => onRemove(m.id)} aria-label="Quitar" className={cn(iconButton, 'text-danger-text hover:bg-danger-soft')}><X className="size-3.5" aria-hidden /></button>
              <button type="button" onClick={() => onMove(m.id, 1)} aria-label="Mover después" className={cn(iconButton, 'text-fg-2 hover:bg-line')}><ChevronRight className="size-3.5" aria-hidden /></button>
            </div>
          </li>
        )
      })}
      {uploads.map((u) => (
        <li key={u.key} className="w-24 overflow-hidden rounded-chip border border-line bg-bg">
          <div className="relative aspect-[3/4] bg-line">
            <MediaThumb url={u.localUrl} kind={u.kind} className="absolute inset-0 size-full object-cover opacity-50" />
            {u.error ? (
              <span className="absolute inset-0 grid place-items-center bg-danger-soft p-1 text-center text-meta text-danger-text">{u.error}</span>
            ) : (
              <div className="absolute inset-x-2 bottom-2 h-1 overflow-hidden rounded-full bg-scrim" role="progressbar" aria-valuenow={u.progress} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full bg-pink transition-all" style={{ width: `${u.progress}%` }} />
              </div>
            )}
          </div>
          <p className="truncate px-1 py-1 text-meta text-muted">
            {u.error ? <button type="button" onClick={() => onDismissUpload(u.key)} className="text-danger-text underline">Quitar</button> : `Subiendo ${u.progress}%`}
          </p>
        </li>
      ))}
    </ol>
  )
}
