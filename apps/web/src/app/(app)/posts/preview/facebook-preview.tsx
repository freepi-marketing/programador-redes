import { Globe } from 'lucide-react'
import type { Format } from '@programador/publishers/rules'
import { FB_CAPTION, feedAspect, truncateCaption, type PreviewMedia } from '@/lib/posts/preview'
import { Avatar, MediaFill, VerticalFrame } from './parts'

export function FacebookPreview({ name, avatarUrl, caption, media, format }: {
  name: string
  avatarUrl: string | null
  caption: string
  media: PreviewMedia[]
  format: Format
}) {
  if (format === 'story') return <VerticalFrame name={name} avatarUrl={avatarUrl} item={media[0]} items={media} isStory />
  if (format === 'reel') return <VerticalFrame name={name} avatarUrl={avatarUrl} item={media[0]} caption={caption} />

  const cut = truncateCaption(caption, FB_CAPTION)
  const shown = media.slice(0, 4)
  const extra = media.length - shown.length
  return (
    <div className="mx-auto w-full max-w-[360px] overflow-hidden rounded-chip border border-neutral-200 bg-white text-neutral-900 shadow-pop">
      <div className="flex items-center gap-2 p-3">
        <Avatar url={avatarUrl} name={name} />
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold">{name}</p>
          <p className="flex items-center gap-1 text-[11px] text-neutral-500">Ahora · <Globe className="size-3" aria-hidden /></p>
        </div>
      </div>
      {caption.trim() && (
        <p className="whitespace-pre-line px-3 pb-2 text-[13px] leading-snug">
          {cut.text}
          {cut.truncated && <span className="font-semibold text-neutral-500">… Ver más</span>}
        </p>
      )}
      {media.length === 1 && (
        <div className="relative bg-neutral-100" style={{ aspectRatio: feedAspect(media[0].width, media[0].height) }}>
          <MediaFill item={media[0]} />
        </div>
      )}
      {media.length > 1 && (
        <div className="grid grid-cols-2 gap-0.5">
          {shown.map((m, n) => (
            <div key={m.id} className="relative aspect-square bg-neutral-100">
              <MediaFill item={m} />
              {n === shown.length - 1 && extra > 0 && (
                <span className="absolute inset-0 grid place-items-center bg-black/50 text-xl font-semibold text-white">+{extra}</span>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="flex justify-around border-t border-neutral-200 px-3 py-2 text-[12px] text-neutral-500">
        <span>Me gusta</span>
        <span>Comentar</span>
        <span>Compartir</span>
      </div>
    </div>
  )
}
