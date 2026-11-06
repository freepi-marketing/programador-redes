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

/** Story o reel: 9:16 a pantalla completa con el nombre encima. */
export function VerticalFrame({ name, avatarUrl, item, caption }: { name: string; avatarUrl: string | null; item: PreviewMedia | undefined; caption?: string }) {
  return (
    <Phone>
      <div className="relative aspect-[9/16] bg-neutral-900">
        <MediaFill item={item} />
        <div className="absolute inset-x-0 top-0 flex items-center gap-2 bg-gradient-to-b from-black/60 to-transparent p-3 text-[12px] font-semibold text-white">
          <Avatar url={avatarUrl} name={name} />
          {name.replace(/^@/, '')}
        </div>
        {caption?.trim() && <p className="absolute inset-x-3 bottom-3 line-clamp-2 text-[12px] text-white drop-shadow">{caption}</p>}
      </div>
    </Phone>
  )
}
