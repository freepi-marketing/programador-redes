'use client'

import { useState } from 'react'
import { Check, Plus, Trash2, X } from 'lucide-react'
import { Button, Input, Notice, Select } from '@/components/ui'
import { PLANNING_COLORS } from '@/lib/planning/constants'
import type { ChecklistDraft } from '@/lib/planning/form-values'
import type { TeamMember } from '@/lib/planning/queries'
import { cn } from '@/lib/ui/cn'

/** Grupo con etiqueta para controles que no son un solo campo (botones, chips). */
export function FieldGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5" role="group" aria-label={label}>
      <span className="eyebrow block">{label}</span>
      {children}
    </div>
  )
}

export function Seg<T extends string>({ options, labels, value, onChange, label }: {
  options: readonly T[]
  labels: Record<T, string>
  value: T
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div className="inline-flex flex-wrap rounded-ctrl border border-line bg-bg p-0.5" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={value === o}
          onClick={() => onChange(o)}
          className={cn('rounded-[6px] px-3 py-1 text-control', value === o ? 'bg-line text-fg' : 'text-fg-2 hover:text-fg')}
        >
          {labels[o]}
        </button>
      ))}
    </div>
  )
}

export function TabBar<T extends string>({ tabs, value, onChange }: { tabs: [T, string][]; value: T; onChange: (tab: T) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-line px-4" role="tablist">
      {tabs.map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={value === id}
          onClick={() => onChange(id)}
          className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-control', value === id ? 'border-pink text-fg' : 'border-transparent text-fg-2 hover:text-fg')}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

export function ColorPicker({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        aria-pressed={!value}
        onClick={() => onChange('')}
        className={cn('rounded-full border px-3 py-1 text-control', !value ? 'border-pink text-fg' : 'border-line text-fg-2 hover:text-fg')}
      >
        Auto
      </button>
      {PLANNING_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`Color ${c}`}
          aria-pressed={value === c}
          onClick={() => onChange(c)}
          className={cn('grid size-7 place-items-center rounded-full', value === c && 'ring-2 ring-fg ring-offset-2 ring-offset-surface')}
          style={{ backgroundColor: c }}
        >
          {value === c && <Check className="size-3.5 text-white drop-shadow" aria-hidden />}
        </button>
      ))}
    </div>
  )
}

export function AssigneePicker({ team, value, onChange }: { team: TeamMember[]; value: string[]; onChange: (emails: string[]) => void }) {
  if (!team.length) return <p className="text-meta text-muted">Agrega personas en Equipo.</p>
  return (
    <div className="flex flex-wrap gap-2">
      {team.map((m) => {
        const on = value.includes(m.email)
        return (
          <button
            key={m.email}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((e) => e !== m.email) : [...value, m.email])}
            className={cn('inline-flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-control', on ? 'border-pink bg-primary-soft text-primary-text' : 'border-line text-fg-2 hover:text-fg')}
          >
            <span className="grid size-6 place-items-center rounded-full bg-line text-badge text-fg">{m.name.slice(0, 1).toUpperCase()}</span>
            {m.name}
          </button>
        )
      })}
    </div>
  )
}

export function ChecklistEditor({ items, onChange, team }: { items: ChecklistDraft[]; onChange: (items: ChecklistDraft[]) => void; team: TeamMember[] }) {
  const [text, setText] = useState('')
  const add = () => {
    const t = text.trim()
    if (!t) return
    onChange([...items, { key: crypto.randomUUID(), text: t, done: false, assignee: null }])
    setText('')
  }
  const update = (key: string, patch: Partial<ChecklistDraft>) => onChange(items.map((i) => (i.key === key ? { ...i, ...patch } : i)))
  return (
    <div className="space-y-3">
      <p className="text-meta text-muted">{items.filter((i) => i.done).length} de {items.length} hechos</p>
      <ul className="space-y-1.5">
        {items.map((i) => (
          <li key={i.key} className="flex items-center gap-2 rounded-ctrl border border-line bg-bg px-2 py-1.5">
            <input type="checkbox" className="size-4 shrink-0 accent-pink" checked={i.done} onChange={(e) => update(i.key, { done: e.target.checked })} aria-label={`Hecho: ${i.text}`} />
            <input
              value={i.text}
              onChange={(e) => update(i.key, { text: e.target.value })}
              aria-label="Pendiente"
              className={cn('min-w-0 flex-1 bg-transparent text-body outline-none', i.done ? 'text-muted line-through' : 'text-fg')}
            />
            <Select inline value={i.assignee ?? ''} onChange={(e) => update(i.key, { assignee: e.target.value || null })} aria-label="Responsable">
              <option value="">Sin responsable</option>
              {team.map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}
            </Select>
            <button type="button" aria-label="Quitar pendiente" onClick={() => onChange(items.filter((x) => x.key !== i.key))} className="grid size-7 shrink-0 place-items-center rounded-badge text-danger-text hover:bg-danger-soft">
              <X className="size-3.5" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
          placeholder="Escribe un pendiente y presiona Enter"
          aria-label="Nuevo pendiente"
        />
        <Button onClick={add} size="lg"><Plus aria-hidden />Agregar</Button>
      </div>
    </div>
  )
}

/** Pie común: borrar (si existe), cancelar y guardar. */
export function FormFooter({ error, pending, onCancel, onSave, onDelete }: {
  error: string | null
  pending: boolean
  onCancel: () => void
  onSave: () => void
  onDelete?: () => void
}) {
  return (
    <footer className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
      {onDelete && <Button variant="danger" disabled={pending} onClick={onDelete}><Trash2 aria-hidden />Borrar</Button>}
      <div className="ml-auto flex items-center gap-2">
        <Button variant="ghost" onClick={onCancel}>Cancelar</Button>
        <Button variant="primary" disabled={pending} onClick={onSave}>{pending ? 'Guardando…' : 'Guardar'}</Button>
      </div>
      {error && <Notice className="w-full">{error}</Notice>}
    </footer>
  )
}

/** Pendientes del formulario → lo que espera la acción (sin vacíos). */
export function checklistPayload(items: ChecklistDraft[]) {
  return items.filter((i) => i.text.trim()).map(({ text, done, assignee }) => ({ text, done, assignee: assignee ?? '' }))
}
