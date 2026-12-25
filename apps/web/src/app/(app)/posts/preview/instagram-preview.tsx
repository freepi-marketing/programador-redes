'use client'

import { useState } from 'react'
import { Bookmark, ChevronLeft, ChevronRight, Heart, MessageCircle, Send } from 'lucide-react'
import type { Format } from '@programador/publishers/rules'
import { feedAspect, IG_CAPTION, truncateCaption, type PreviewMedia } from '@/lib/posts/preview'
import { cn } from '@/lib/ui/cn'
import { Avatar, MediaFill, Phone, VerticalFrame } from './parts'

export function InstagramPreview({ name, avatarUrl, caption, media, format }: {
  name: string
  avatarUrl: string | null
  caption: string
  media: PreviewMedia[]
  format: Format
}) {
  const [index, setIndex] = useState(0)
  const i = Math.min(index, Math.max(media.length - 1, 0))
  const handle = name.replace(/^@/, '')

  if (format === 'story') return <VerticalFrame name={name} avatarUrl={avatarUrl} item={media[0]} items={media} isStory />
  if (format === 'reel') return <VerticalFrame name={name} avatarUrl={avatarUrl} item={media[0]} caption={caption} />

  const cut = truncateCaption(caption, IG_CAPTION)
  return (
    <Phone>
      <div className="flex items-center gap-2 px-3 py-2 text-[12px] font-semibold text-neutral-900">
        <Avatar url={avatarUrl} name={name} />
        {handle}
      </div>
      {/* Instagram recorta todo el carrusel a la proporción del primer elemento. */}
      <div className="relative bg-neutral-100" style={{ aspectRatio: feedAspect(media[0]?.width ?? 0, media[0]?.height ?? 0) }}>
        <MediaFill item={media[i]} />
        {media.length > 1 && (
          <>
            <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] text-white">{i + 1}/{media.length}</span>
            {i > 0 && (
              <button type="button" aria-label="Anterior" onClick={() => setIndex(i - 1)} className="absolute left-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-neutral-900">
                <ChevronLeft className="size-4" aria-hidden />
              </button>
            )}
            {i < media.length - 1 && (
              <button type="button" aria-label="Siguiente" onClick={() => setIndex(i + 1)} className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-neutral-900">
                <ChevronRight className="size-4" aria-hidden />
              </button>
            )}
          </>
        )}
      </div>
      <div className="flex items-center gap-3 px-3 py-2 text-neutral-900">
        <Heart className="size-5" aria-hidden />
        <MessageCircle className="size-5" aria-hidden />
        <Send className="size-5" aria-hidden />
        <div className="flex flex-1 justify-center gap-1">
          {media.length > 1 && media.map((m, n) => <span key={m.id} className={cn('size-1.5 rounded-full', n === i ? 'bg-blue' : 'bg-neutral-300')} />)}
        </div>
        <Bookmark className="size-5" aria-hidden />
      </div>
      {caption.trim() && (
        <p className="whitespace-pre-line px-3 pb-3 text-[12px] leading-snug text-neutral-900">
          <span className="font-semibold">{handle}</span> {cut.text}
          {cut.truncated && <span className="text-neutral-500">… más</span>}
        </p>
      )}
    </Phone>
  )
}
