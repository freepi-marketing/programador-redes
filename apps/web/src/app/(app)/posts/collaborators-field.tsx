'use client'

import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { MAX_COLLABORATORS, parseCollaborator } from '@programador/publishers/rules'
import { NetworkIcon } from '@/components/ui/network-icon'
import { cn } from '@/lib/ui/cn'

/** Usuarios como chips; Enter, coma o salir del campo los agrega. Las sugerencias son los más usados de la marca. */
export function CollaboratorsField({ value, suggestions, onChange }: { value: string[]; suggestions: string[]; onChange: (next: string[]) => void }) {
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const full = value.length >= MAX_COLLABORATORS

  function add(text: string) {
    if (!text.trim()) return
    const name = parseCollaborator(text)
    if (!name) return setError('Usa solo letras, números, punto y guion bajo (hasta 30).')
    if (full) return setError(`Instagram permite máximo ${MAX_COLLABORATORS} colaboradores.`)
    if (!value.includes(name)) onChange([...value, name])
    setDraft('')
    setError(null)
  }

  const pending = suggestions.filter((s) => !value.includes(s))
  return (
    <section className="space-y-2 rounded-row border border-line bg-bg p-3" aria-label="Colaboradores de Instagram">
      <h3 className="eyebrow flex items-center gap-1.5"><NetworkIcon network="instagram" className="size-3.5" />Colaboradores de Instagram</h3>
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-ctrl border border-line bg-surface px-2 py-1 focus-within:border-line-strong">
        {value.map((name) => (
          <span key={name} className="inline-flex items-center gap-1 rounded-badge bg-line py-0.5 pl-2 pr-1 text-control text-fg">
            @{name}
            <button type="button" onClick={() => onChange(value.filter((v) => v !== name))} aria-label={`Quitar a @${name}`} className="grid size-5 place-items-center rounded-full text-fg-2 hover:bg-line-strong hover:text-fg">
              <X className="size-3" aria-hidden />
            </button>
          </span>
        ))}
        {!full && (
          <input
            value={draft}
            onChange={(e) => { setDraft(e.target.value); setError(null) }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault()
                add(draft)
              } else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1))
            }}
            onBlur={() => add(draft)}
            placeholder={value.length ? 'Agregar otro' : '@usuario y Enter'}
            aria-label="Agregar colaborador"
            className="h-7 min-w-32 flex-1 bg-transparent text-body text-fg placeholder:text-muted focus:outline-none"
          />
        )}
      </div>
      {pending.length > 0 && !full && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-meta text-muted">Sugeridos:</span>
          {pending.map((name) => (
            <button key={name} type="button" onClick={() => add(name)} className="inline-flex items-center gap-1 rounded-badge border border-line px-2 py-0.5 text-control text-fg-2 hover:border-pink hover:text-fg">
              <Plus className="size-3" aria-hidden />@{name}
            </button>
          ))}
        </div>
      )}
      <p className={cn('text-meta', error ? 'text-danger-text' : 'text-muted')}>
        {error ?? `Hasta ${MAX_COLLABORATORS}. Cada cuenta recibe una invitación y aparece cuando la acepta en Instagram.`}
      </p>
    </section>
  )
}
