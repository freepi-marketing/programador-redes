'use client'

import { useEffect, useRef, useState } from 'react'
import { Bookmark, Heart, Share2 } from 'lucide-react'
import { NetworkIcon } from '@/components/ui/network-icon'
import type { Network } from '@programador/publishers/rules'

export interface TopPost {
  id: string
  rank: number
  network: Network
  caption: string
  removed?: boolean
  permalink: string | null
  thumbnailUrl: string | null
  /** El número grande y su etiqueta, según el orden elegido. */
  value: string
  unit: string
  likes: string | null
  saves: string | null
  shares: string | null
}

/** Publicación como tarjeta: su miniatura al fondo y los números encima. Sin miniatura, queda el color de la marca. */
export function TopPostCard({ post }: { post: TopPost }) {
  const [failed, setFailed] = useState(false)
  const image = useRef<HTMLImageElement>(null)
  // Las miniaturas de las redes vencen; si falló antes de hidratar, onError ya no se dispara.
  useEffect(() => {
    if (image.current?.complete && image.current.naturalWidth === 0) setFailed(true)
  }, [])

  const body = (
    <>
      {post.thumbnailUrl && !failed && (
        <img ref={image} src={post.thumbnailUrl} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setFailed(true)} className="absolute inset-0 size-full object-cover transition-transform duration-300 group-hover:scale-[1.04]" />
      )}
      <span aria-hidden className="absolute inset-0 bg-gradient-to-b from-black/10 via-black/20 to-black/85" />
      <span className="absolute left-2.5 top-2.5 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">#{post.rank}</span>
      <span className="absolute right-2.5 top-2.5 grid size-6 place-items-center rounded-[8px] bg-black/55 text-white backdrop-blur-sm"><NetworkIcon network={post.network} className="size-3.5" /></span>
      <div className="relative mt-auto text-white">
        <p className="text-[22px] font-semibold leading-none tracking-[-0.02em] tabular-nums">
          {post.value}<span className="ml-1 text-[11px] font-normal text-white/75">{post.unit}</span>
        </p>
        <p className="mt-1.5 line-clamp-2 text-[12px] leading-snug text-white/90">{post.removed && <span className="mr-1 rounded-full bg-white/20 px-1.5 py-px text-[10.5px] font-medium">Eliminada</span>}{post.caption || 'Sin texto'}</p>
        <p className="mt-2 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] tabular-nums text-white/75">
          {post.likes && <span className="inline-flex items-center gap-1"><Heart className="size-3" aria-label="Me gusta" />{post.likes}</span>}
          {post.saves && <span className="inline-flex items-center gap-1"><Bookmark className="size-3" aria-label="Guardados" />{post.saves}</span>}
          {post.shares && <span className="inline-flex items-center gap-1"><Share2 className="size-3" aria-label="Compartidos" />{post.shares}</span>}
        </p>
      </div>
    </>
  )
  const className = 'group relative flex aspect-[9/14] flex-col overflow-hidden rounded-[16px] p-3'
  const style = { background: 'linear-gradient(150deg, color-mix(in srgb, var(--brand) 70%, #000), color-mix(in srgb, var(--brand) 22%, #000))' }
  return post.permalink
    ? <a href={post.permalink} target="_blank" rel="noreferrer" title="Ver publicación" className={className} style={style}>{body}</a>
    : <div className={className} style={style}>{body}</div>
}
