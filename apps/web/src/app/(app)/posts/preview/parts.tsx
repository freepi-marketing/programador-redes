'use client'

import { useState } from 'react'
import { ChevronLeft, ChevronRight, Eye, EyeOff } from 'lucide-react'
import { FallbackImg } from '@/components/ui/fallback-img'
import type { PreviewMedia } from '@/lib/posts/preview'

/** Marco de teléfono blanco: las redes se ven en claro aunque el panel esté en oscuro. */
export function Phone({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-[300px] overflow-hidden rounded-[28px] border-[6px] border-neutral-900 bg-white shadow-pop">{children}</div>
}

export function Avatar({ url, name }: { url: string | null; name: string }) {
  const initial = (
    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-gradient-to-tr from-yellow to-pink text-[11px] font-bold text-white">
      {name.replace(/^@/, '').slice(0, 1).toUpperCase()}
    </span>
  )
  return <FallbackImg src={url} className="size-7 shrink-0 rounded-full object-cover" fallback={initial} />
}

/** Llena a su contenedor (que debe ser relative). */
export function MediaFill({ item }: { item: PreviewMedia | undefined }) {
  if (!item?.url) {
    return <span className="absolute inset-0 grid place-items-center text-[11px] text-neutral-400">{item ? 'Procesando…' : 'Sin archivos'}</span>
  }
  if (item.playable) return <video src={item.url} className="absolute inset-0 size-full object-cover" muted playsInline loop autoPlay />
  return <img src={item.url} alt="" className="absolute inset-0 size-full object-cover" />
}

/** Story o reel: 9:16 a pantalla completa con navegación de secuencia y zonas seguras opcionales. */
export function VerticalFrame({ name, avatarUrl, item, items, caption, isStory = false }: {
  name: string
  avatarUrl: string | null
  item: PreviewMedia | undefined
  items?: PreviewMedia[]
  caption?: string
  isStory?: boolean
}) {
  const slides = items && items.length > 0 ? items : item ? [item] : []
  const [index, setIndex] = useState(0)
  const [safeZones, setSafeZones] = useState(isStory)
  const i = Math.min(index, Math.max(slides.length - 1, 0))
  const current = slides[i]

  return (
    <div className="space-y-2">
      <Phone>
        <div className="relative aspect-[9/16] bg-neutral-900">
          <MediaFill item={current} />

          {/* Barras de progreso estilo Story cuando hay secuencia */}
          {isStory && slides.length > 0 && (
            <div className="absolute inset-x-2.5 top-2 z-20 flex gap-1" aria-hidden>
              {slides.map((s, n) => (
                <span key={s.id} className="h-[2.5px] flex-1 overflow-hidden rounded-full bg-white/35">
                  <span className={n <= i ? 'block h-full w-full bg-white' : 'block h-full w-0'} />
                </span>
              ))}
            </div>
          )}

          <div className={`absolute inset-x-0 ${isStory ? 'top-3.5' : 'top-0'} z-20 flex items-center gap-2 bg-gradient-to-b from-black/60 to-transparent px-3 pb-4 pt-2 text-[12px] font-semibold text-white`}>
            <Avatar url={avatarUrl} name={name} />
            <span className="truncate">{name.replace(/^@/, '')}</span>
            {isStory && slides.length > 1 && (
              <span className="ml-auto rounded-full bg-black/50 px-1.5 py-0.5 font-mono text-[10px] font-normal text-white/90">
                {i + 1}/{slides.length}
              </span>
            )}
          </div>

          {/* Overlay de zonas seguras 9:16 (14% arriba, 20% abajo, 5% laterales) */}
          {isStory && safeZones && (
            <div aria-hidden className="pointer-events-none absolute inset-0 z-10">
              <div className="absolute inset-x-0 top-0 flex h-[14%] items-end justify-center border-b border-dashed border-pink/80 bg-pink/15 pb-1">
                <span className="rounded bg-black/65 px-1.5 py-0.5 text-[9px] font-medium text-white">Perfil y barra</span>
              </div>
              <div className="absolute inset-x-0 bottom-0 flex h-[20%] items-start justify-center border-t border-dashed border-pink/80 bg-pink/15 pt-1">
                <span className="rounded bg-black/65 px-1.5 py-0.5 text-[9px] font-medium text-white">Respuesta y botones</span>
              </div>
              <div className="absolute bottom-[20%] left-0 top-[14%] w-[5%] border-r border-dashed border-pink/45 bg-pink/5" />
              <div className="absolute bottom-[20%] right-0 top-[14%] w-[5%] border-l border-dashed border-pink/45 bg-pink/5" />
            </div>
          )}

          {/* Navegación entre slides en secuencias de stories */}
          {isStory && slides.length > 1 && (
            <>
              {i > 0 && (
                <button
                  type="button"
                  aria-label="Slide anterior"
                  onClick={() => setIndex(i - 1)}
                  className="absolute left-2 top-1/2 z-20 grid size-7 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white hover:bg-black/75"
                >
                  <ChevronLeft className="size-4" aria-hidden />
                </button>
              )}
              {i < slides.length - 1 && (
                <button
                  type="button"
                  aria-label="Siguiente slide"
                  onClick={() => setIndex(i + 1)}
                  className="absolute right-2 top-1/2 z-20 grid size-7 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white hover:bg-black/75"
                >
                  <ChevronRight className="size-4" aria-hidden />
                </button>
              )}
            </>
          )}

          {caption?.trim() && <p className="absolute inset-x-3 bottom-3 z-20 line-clamp-2 text-[12px] text-white drop-shadow">{caption}</p>}
        </div>
      </Phone>

      {isStory && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setSafeZones((v) => !v)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-[11px] font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
          >
            {safeZones ? <EyeOff className="size-3.5 text-primary-text" aria-hidden /> : <Eye className="size-3.5" aria-hidden />}
            {safeZones ? 'Ocultar zonas seguras' : 'Mostrar zonas seguras'}
          </button>
        </div>
      )}
    </div>
  )
}
