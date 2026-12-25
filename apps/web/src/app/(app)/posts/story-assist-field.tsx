'use client'

import { Send, Sparkles } from 'lucide-react'
import { STORY_STICKER_LABEL, type StoryAssist, type StoryStickerKind } from '@programador/publishers/rules'
import { Field, Input, Select, Textarea } from '@/components/ui'
import { cn } from '@/lib/ui/cn'

const DEFAULT_ASSIST: StoryAssist = { enabled: true, sticker: 'link', linkUrl: '', note: '' }

/** Selector entre publicación automática por API o envío asistido a Telegram (para poner stickers nativos). */
export function StoryAssistField({ value, onChange }: {
  value: StoryAssist | null
  onChange: (next: StoryAssist | null) => void
}) {
  const assisted = Boolean(value?.enabled)
  const current = value ?? DEFAULT_ASSIST

  return (
    <section className="space-y-3 rounded-row border border-line bg-bg p-3" aria-label="Modo de publicación de historia">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {assisted ? <Send className="size-3.5 text-primary-text" aria-hidden /> : <Sparkles className="size-3.5 text-muted" aria-hidden />}
          <h3 className="eyebrow">Publicación de historia</h3>
        </div>
        <div className="inline-flex rounded-ctrl border border-line bg-surface p-0.5" role="radiogroup" aria-label="Cómo publicar la historia">
          {[
            { assisted: false, label: 'Automática (API)' },
            { assisted: true, label: 'Asistida por Telegram' },
          ].map((o) => (
            <button
              key={o.label}
              type="button"
              role="radio"
              aria-checked={assisted === o.assisted}
              onClick={() => onChange(o.assisted ? current : null)}
              className={cn(
                'cursor-pointer rounded-[6px] px-3 py-1 text-control transition-colors',
                assisted === o.assisted ? 'bg-line text-fg' : 'text-fg-2 hover:text-fg',
              )}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>

      {assisted ? (
        <div className="space-y-2.5">
          <p className="text-meta text-muted">
            Meta no permite stickers nativos por API. A la hora programada, el bot te envía el archivo y estos datos a Telegram para que la subas en 15 segundos desde la app.
          </p>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <Field label="Sticker a agregar">
              <Select
                value={current.sticker}
                onChange={(e) => onChange({ ...current, enabled: true, sticker: e.target.value as StoryStickerKind })}
              >
                {(Object.keys(STORY_STICKER_LABEL) as StoryStickerKind[]).map((k) => (
                  <option key={k} value={k}>{STORY_STICKER_LABEL[k]}</option>
                ))}
              </Select>
            </Field>
            <Field label="Enlace para copiar (opcional)">
              <Input
                type="url"
                value={current.linkUrl}
                onChange={(e) => onChange({ ...current, enabled: true, linkUrl: e.target.value })}
                placeholder="https://..."
              />
            </Field>
          </div>
          <Field label="Indicación rápida (opcional)">
            <Textarea
              rows={2}
              value={current.note}
              onChange={(e) => onChange({ ...current, enabled: true, note: e.target.value })}
              placeholder="Ej. Poner encuesta: ¿Te interesa este verano? Sí / Claro"
            />
          </Field>
        </div>
      ) : (
        <p className="text-meta text-muted">
          Sale sola en Instagram/Facebook a la hora programada (sin stickers interactivos). Cambia a <strong>Asistida por Telegram</strong> si necesitas agregar link sticker, encuesta o música.
        </p>
      )}
    </section>
  )
}
