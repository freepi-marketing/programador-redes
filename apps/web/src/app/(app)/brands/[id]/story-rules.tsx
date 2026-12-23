'use client'

import { useActionState, useState, useTransition } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Badge, Button, Field, Input, Notice, Select, Textarea, useConfirm } from '@/components/ui'
import {
  DM_BUTTON_TEXT_LIMIT,
  DM_BUTTON_TITLE_LIMIT,
  DM_TEXT_LIMIT,
  MAX_DM_BUTTONS,
  STORY_TRIGGERS,
  type DmButton,
  type StoryTriggerType,
} from '@/lib/comments/rules'
import { deleteStoryRule, saveStoryRule, setStoryRuleEnabled, type RuleFormState } from './auto-reply-actions'

export interface StoryRuleRow {
  id: string
  name: string
  trigger_type: StoryTriggerType
  keywords: string[] | null
  dm_text: string
  dm_buttons: DmButton[]
  enabled: boolean
  sent_count: number
}

function StoryRuleForm({ brandId, initial, onDone }: { brandId: string; initial?: StoryRuleRow; onDone: () => void }) {
  const [state, formAction, pending] = useActionState<RuleFormState, FormData>(
    async (prev, fd) => {
      const res = await saveStoryRule(brandId, initial?.id ?? null, prev, fd)
      if (res.saved) onDone()
      return res
    },
    {},
  )
  const [trigger, setTrigger] = useState<StoryTriggerType>(initial?.trigger_type ?? 'story_reply')
  const [dmText, setDmText] = useState(initial?.dm_text ?? '')
  const [buttons, setButtons] = useState<DmButton[]>(initial?.dm_buttons ?? [])
  const activeButtons = buttons.filter((b) => b.title.trim() || b.url.trim())
  const dmLimit = activeButtons.length > 0 ? DM_BUTTON_TEXT_LIMIT : DM_TEXT_LIMIT

  return (
    <div className="rounded-[18px] border border-line bg-surface-2 p-4">
      <form action={formAction} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Nombre">
            <Input name="name" maxLength={80} defaultValue={initial?.name ?? ''} placeholder="Respuesta a historia" required />
          </Field>
          <Field label="Disparador">
            <Select name="trigger_type" value={trigger} onChange={(e) => setTrigger(e.target.value as StoryTriggerType)}>
              {STORY_TRIGGERS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </Select>
          </Field>
        </div>

        {trigger === 'story_reply' && (
          <Field label="Palabras clave (opcional)" hint="Déjalo vacío para responder a cualquier respuesta a tu historia.">
            <Input name="keywords" defaultValue={initial?.keywords?.join(', ') ?? ''} placeholder="info, guia, link" />
          </Field>
        )}

        <div className="space-y-1">
          <Field label="Texto del DM">
            <Textarea name="dm_text" rows={3} value={dmText} onChange={(e) => setDmText(e.target.value)} placeholder="¡Gracias por responder nuestra historia! Aquí tienes el enlace 👇" required />
          </Field>
          <span className={dmText.trim().length > dmLimit ? 'text-meta text-danger-text' : 'text-meta text-muted'}>
            {dmText.trim().length} / {dmLimit}
          </span>
        </div>

        <div className="space-y-2">
          <span className="eyebrow block">Botones con enlace (opcional, máx. {MAX_DM_BUTTONS})</span>
          {buttons.map((btn, i) => (
            <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.6fr_auto]">
              <Input
                name="dm_button_title"
                maxLength={DM_BUTTON_TITLE_LIMIT}
                placeholder="Título (máx. 20)"
                value={btn.title}
                onChange={(e) => setButtons((prev) => prev.map((b, j) => (j === i ? { ...b, title: e.target.value } : b)))}
              />
              <Input
                name="dm_button_url"
                type="url"
                placeholder="https://tusitio.com/enlace"
                value={btn.url}
                onChange={(e) => setButtons((prev) => prev.map((b, j) => (j === i ? { ...b, url: e.target.value } : b)))}
              />
              <Button size="sm" variant="ghost" aria-label="Quitar botón" onClick={() => setButtons((prev) => prev.filter((_, j) => j !== i))}>
                <Trash2 aria-hidden className="size-4" />
              </Button>
            </div>
          ))}
          {buttons.length < MAX_DM_BUTTONS && (
            <Button size="sm" variant="ghost" onClick={() => setButtons((prev) => [...prev, { title: '', url: '' }])}>
              <Plus aria-hidden />Agregar botón
            </Button>
          )}
        </div>

        {state.error && <Notice>{state.error}</Notice>}
        <div className="flex gap-2">
          <Button type="submit" variant="primary" disabled={pending}>{pending ? 'Guardando…' : initial ? 'Guardar cambios' : 'Guardar regla'}</Button>
          <Button variant="ghost" onClick={onDone}>Cancelar</Button>
        </div>
      </form>
    </div>
  )
}

export function StoryRules({ brandId, rules }: { brandId: string; rules: StoryRuleRow[] }) {
  const { confirm } = useConfirm()
  const [creating, setCreating] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const triggerLabel = (t: StoryTriggerType) => STORY_TRIGGERS.find((x) => x.id === t)?.label ?? t

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-[13.5px] font-semibold text-fg">DMs en Historias</h3>
          <p className="text-meta text-muted">Responden automáticamente a respuestas o menciones en historias de Instagram.</p>
        </div>
        {!creating && (
          <Button size="sm" variant="primary" onClick={() => { setEditingId(null); setCreating(true) }}><Plus aria-hidden />Nueva regla</Button>
        )}
      </div>

      {error && <Notice>{error}</Notice>}
      {creating && <StoryRuleForm brandId={brandId} onDone={() => setCreating(false)} />}

      {rules.length > 0 ? (
        <ul className="space-y-2.5">
          {rules.map((r) => (
            <li key={r.id}>
              {editingId === r.id ? (
                <StoryRuleForm brandId={brandId} initial={r} onDone={() => setEditingId(null)} />
              ) : (
                <div className="space-y-2 rounded-[18px] border border-line bg-surface-2 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-medium text-fg">{r.name}</span>
                      <Badge tone="info" size="xs">{triggerLabel(r.trigger_type)}</Badge>
                      {r.enabled ? <Badge tone="success" size="xs">Activa</Badge> : <Badge tone="neutral" size="xs">Pausada</Badge>}
                    </p>
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        onClick={() => start(async () => {
                          setError(null)
                          const res = await setStoryRuleEnabled(brandId, r.id, !r.enabled)
                          if (res.error) setError(res.error)
                        })}
                      >
                        {r.enabled ? 'Pausar' : 'Activar'}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        aria-label={`Editar ${r.name}`}
                        onClick={() => { setCreating(false); setEditingId(r.id) }}
                      >
                        <Pencil aria-hidden className="size-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        aria-label={`Borrar ${r.name}`}
                        onClick={async () => {
                          const ok = await confirm({
                            title: '¿Borrar regla de historia?',
                            message: 'Dejará de responder automáticamente a nuevas historias.',
                            details: [
                              { label: 'Regla', value: r.name },
                              { label: 'Disparador', value: triggerLabel(r.trigger_type) },
                            ],
                            confirmLabel: 'Borrar regla',
                            tone: 'danger',
                          })
                          if (!ok) return
                          start(async () => {
                            setError(null)
                            const res = await deleteStoryRule(brandId, r.id)
                            if (res.error) setError(res.error)
                          })
                        }}
                      >
                        <Trash2 aria-hidden className="size-4" />
                      </Button>
                    </div>
                  </div>
                  {r.trigger_type === 'story_reply' && (
                    <p className="flex flex-wrap gap-1">
                      {r.keywords?.length
                        ? r.keywords.map((k) => <Badge key={k} tone="info" size="xs">{k}</Badge>)
                        : <Badge tone="neutral" size="xs">Cualquier respuesta</Badge>}
                    </p>
                  )}
                  <p className="whitespace-pre-wrap break-words text-meta text-fg">{r.dm_text}</p>
                  {r.dm_buttons.length > 0 && (
                    <p className="flex flex-wrap gap-1">
                      {r.dm_buttons.map((b, i) => <Badge key={i} tone="primary" size="xs">{b.title}</Badge>)}
                    </p>
                  )}
                  <p className="text-meta text-muted">
                    {r.sent_count ? `${r.sent_count} ${r.sent_count === 1 ? 'DM enviado' : 'DMs enviados'}` : 'Sin DMs todavía'}
                  </p>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        !creating && <p className="rounded-[18px] bg-surface-2 px-4 py-6 text-center text-meta text-muted">Todavía no hay reglas para historias.</p>
      )}
    </div>
  )
}
