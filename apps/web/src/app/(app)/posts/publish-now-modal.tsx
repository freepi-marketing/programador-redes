'use client'

import { useEffect } from 'react'
import { Rocket, X } from 'lucide-react'
import type { Format, Network } from '@programador/publishers/rules'
import { Badge, BrandDot, Button, Wordmark } from '@/components/ui'
import { NetworkIcon } from '@/components/ui/network-icon'
import { FORMAT_LABEL } from '@/lib/posts/formats'

export interface PublishNowTarget {
  accountId: string
  network: Network
  displayName: string
  format: Format
}

function previewCaption(raw: string): string {
  const clean = raw.replace(/\s+/g, ' ').trim()
  if (!clean) return '(sin texto)'
  const chars = [...clean]
  return chars.length > 140 ? `${chars.slice(0, 140).join('').trimEnd()}…` : clean
}

export function PublishNowModal({
  brand,
  targets,
  caption,
  mediaCount,
  pending,
  onConfirm,
  onClose,
}: {
  brand: { name: string; color: string }
  targets: PublishNowTarget[]
  caption: string
  mediaCount: number
  pending: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.repeat && !pending) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, pending])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Confirmar publicación ahora"
        className="relative w-full max-w-md overflow-hidden rounded-[22px] border border-line bg-surface shadow-modal animate-[sheet-in_0.2s_ease-out]"
        style={{
          backgroundImage: `radial-gradient(80% 55% at 50% 0%, color-mix(in srgb, ${brand.color} 18%, transparent), transparent 72%)`,
        }}
      >
        <button
          type="button"
          onClick={onClose}
          disabled={pending}
          aria-label="Cerrar"
          className="absolute right-3 top-3 grid size-8 place-items-center rounded-ctrl text-fg-2 hover:bg-line/50 hover:text-fg disabled:opacity-40"
        >
          <X className="size-4" aria-hidden />
        </button>

        <div className="space-y-4 p-5">
          <div className="flex flex-col items-center text-center">
            <Wordmark />
            <h2 className="mt-1 text-section text-fg">¿Publicar ahora?</h2>
            <p className="mt-0.5 text-meta text-muted">
              Sale en un par de minutos en {targets.length === 1 ? 'esta cuenta' : `estas ${targets.length} cuentas`}.
            </p>
          </div>

          <div className="space-y-3 rounded-row border border-line bg-bg/70 p-3.5 text-body">
            <div className="flex items-center justify-between gap-2 text-meta">
              <span className="eyebrow">Marca</span>
              <span className="inline-flex items-center gap-1.5 font-medium text-fg">
                <BrandDot color={brand.color} />{brand.name}
              </span>
            </div>

            <div className="space-y-1.5 border-t border-line pt-2.5">
              <span className="eyebrow block">Cuentas ({targets.length})</span>
              <ul className="space-y-1.5">
                {targets.map((t) => (
                  <li key={t.accountId} className="flex items-center justify-between gap-2 text-meta">
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-fg">
                      <NetworkIcon network={t.network} className="size-3.5 shrink-0" />
                      <span className="truncate font-medium">{t.displayName}</span>
                    </span>
                    <Badge tone="neutral" size="xs">{FORMAT_LABEL[t.format] ?? t.format}</Badge>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5 text-meta">
              <span className="eyebrow">Archivos</span>
              <span className="text-fg">
                {mediaCount === 0 ? 'Solo texto' : `${mediaCount} ${mediaCount === 1 ? 'archivo' : 'archivos'}`}
              </span>
            </div>

            <div className="space-y-1 border-t border-line pt-2.5">
              <span className="eyebrow block">Texto</span>
              <p className="whitespace-pre-wrap break-words text-meta text-fg-2">{previewCaption(caption)}</p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button variant="ghost" disabled={pending} onClick={onClose}>Cancelar</Button>
            <Button variant="primary" disabled={pending} autoFocus onClick={onConfirm}>
              <Rocket aria-hidden />{pending ? 'Enviando…' : 'Publicar ahora'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
