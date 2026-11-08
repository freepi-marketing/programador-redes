'use client'

import { useState } from 'react'
import type { Format, Network } from '@programador/publishers/rules'
import { NetworkIcon } from '@/components/ui/network-icon'
import type { PreviewMedia } from '@/lib/posts/preview'
import { cn } from '@/lib/ui/cn'
import { FacebookPreview } from './facebook-preview'
import { InstagramPreview } from './instagram-preview'

export interface PreviewTarget {
  accountId: string
  network: Network
  name: string
  avatarUrl: string | null
  format: Format
  caption: string
}

export function PreviewPanel({ targets, media }: { targets: PreviewTarget[]; media: PreviewMedia[] }) {
  const [active, setActive] = useState<string | null>(null)
  const current = targets.find((t) => t.accountId === active) ?? targets[0]

  if (!current) {
    return (
      <div className="grid min-h-60 place-items-center rounded-row border border-dashed border-line-strong p-6 text-center text-body text-muted">
        Elige una cuenta para ver cómo se verá la publicación.
      </div>
    )
  }

  const props = { name: current.name, avatarUrl: current.avatarUrl, caption: current.caption, media, format: current.format }
  return (
    <div className="space-y-3">
      {targets.length > 1 && (
        <div className="flex flex-wrap justify-center gap-1.5" role="tablist" aria-label="Vista previa por cuenta">
          {targets.map((t) => (
            <button
              key={t.accountId}
              type="button"
              role="tab"
              aria-selected={t.accountId === current.accountId}
              onClick={() => setActive(t.accountId)}
              className={cn('inline-flex items-center gap-1.5 rounded-badge px-2.5 py-1 text-control', t.accountId === current.accountId ? 'bg-primary-soft text-primary-text' : 'text-fg-2 hover:bg-line/50')}
            >
              <NetworkIcon network={t.network} className="size-3.5" />
              <span className="max-w-28 truncate">{t.name}</span>
            </button>
          ))}
        </div>
      )}
      {targets.length === 1 && (current.network === 'tiktok' || current.network === 'linkedin') && (
        <p className="flex items-center justify-center gap-1.5 text-control text-fg-2">
          <NetworkIcon network={current.network} className="size-3.5" />
          <span className="max-w-40 truncate">{current.name}</span>
        </p>
      )}
      {current.network === 'instagram' && <InstagramPreview key={current.accountId} {...props} />}
      {current.network === 'facebook' && <FacebookPreview {...props} />}
      {/* TikTok aún no tiene vista propia: video y fotos se aproximan con el marco vertical del Reel de Instagram. */}
      {current.network === 'tiktok' && <InstagramPreview key={current.accountId} {...props} format="reel" />}
      {/* LinkedIn tampoco tiene vista propia: su feed (texto arriba, archivo abajo) se parece al de Facebook. */}
      {current.network === 'linkedin' && <FacebookPreview {...props} />}
      <p className="text-center text-meta text-muted">Vista aproximada: la red puede ajustar el recorte.</p>
    </div>
  )
}
