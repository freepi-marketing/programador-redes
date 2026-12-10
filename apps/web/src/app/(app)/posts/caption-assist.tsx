'use client'

import { useState, useTransition } from 'react'
import { Check, RefreshCw, Sparkles, X } from 'lucide-react'
import { Button, Notice, Textarea, useConfirm } from '@/components/ui'
import type { CaptionMode } from '@/lib/posts/caption-ai'
import { cn } from '@/lib/ui/cn'
import { suggestCaption } from './caption-ai-actions'

/** "Sugerir con IA": tres opciones con la voz de la marca. Nada cambia hasta que se elige una. */
export function CaptionAssist({ brandId, postId, text, mediaIds, contentType, networks, notionTitle, onPick, onClose }: {
  brandId: string
  postId: string | null
  /** Texto de la pestaña abierta (general o de una cuenta). */
  text: string
  mediaIds: string[]
  contentType: string
  networks: string[]
  notionTitle: string | null
  onPick: (caption: string) => void
  onClose: () => void
}) {
  const { confirm } = useConfirm()
  const hasText = text.trim().length > 0
  const [mode, setMode] = useState<CaptionMode>('new')
  const [topic, setTopic] = useState(notionTitle ?? '')
  const [options, setOptions] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const effectiveMode = hasText ? mode : 'new'

  function run() {
    setError(null)
    start(async () => {
      const r = await suggestCaption({ brandId, postId, mode: effectiveMode, topic, caption: text, mediaIds, contentType, networks }).catch(() => ({ ok: false as const, error: 'No se pudo conectar. Intenta de nuevo.' }))
      if (r.ok) setOptions(r.options)
      else setError(r.error)
    })
  }

  async function pick(option: string) {
    if (hasText && option !== text) {
      const ok = await confirm({
        title: '¿Reemplazar tu texto?',
        message: 'Se sustituirá el copy actual con esta propuesta generada por IA.',
        confirmLabel: 'Reemplazar texto',
      })
      if (!ok) return
    }
    onPick(option)
    onClose()
  }

  return (
    <div className="space-y-3 rounded-row border border-line bg-bg p-3" aria-label="Sugerir con IA">
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles className="size-4 text-pink" aria-hidden />
        <div className="inline-flex rounded-ctrl border border-line bg-surface p-0.5" role="radiogroup" aria-label="Qué hacer">
          {([['new', 'Escribir desde cero'], ['improve', 'Mejorar mi texto']] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={effectiveMode === value}
              disabled={value === 'improve' && !hasText}
              title={value === 'improve' && !hasText ? 'Escribe algo primero' : undefined}
              onClick={() => setMode(value)}
              className={cn('rounded-[6px] px-3 py-1 text-control disabled:opacity-40', effectiveMode === value ? 'bg-line text-fg' : 'text-fg-2 hover:text-fg')}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} aria-label="Cerrar sugerencias" className="ml-auto grid size-7 place-items-center rounded-ctrl text-muted hover:bg-line hover:text-fg">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {effectiveMode === 'new' && (
        <Textarea rows={2} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="De qué trata (opcional): idea, producto, a quién va dirigido…" aria-label="De qué trata" />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={pending} onClick={run}>
          {options.length ? <RefreshCw aria-hidden /> : <Sparkles aria-hidden />}
          {pending ? 'Escribiendo…' : options.length ? 'Otras opciones' : 'Sugerir'}
        </Button>
        <span className="text-meta text-muted">{pending ? 'Tarda unos segundos.' : 'Usa la guía de voz de la marca, la pieza de Notion y las imágenes.'}</span>
      </div>
      {error && <Notice>{error}</Notice>}
      {options.length > 0 && (
        <ol className={cn('space-y-2 transition-opacity', pending && 'opacity-50')}>
          {options.map((option, i) => (
            <li key={i} className="space-y-2 rounded-ctrl border border-line bg-surface p-3">
              <p className="whitespace-pre-wrap text-body text-fg">{option}</p>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-meta text-muted">{[...option].length.toLocaleString('es-MX')} caracteres</span>
                <Button size="sm" disabled={pending} onClick={() => pick(option)}><Check aria-hidden />Usar esta</Button>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
