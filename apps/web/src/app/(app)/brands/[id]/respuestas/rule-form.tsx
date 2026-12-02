'use client'

import { useActionState, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button, ButtonLink, Field, Input, Notice, Select, Textarea } from '@/components/ui'
import {
  DM_BUTTON_TEXT_LIMIT,
  DM_BUTTON_TITLE_LIMIT,
  DM_TEXT_LIMIT,
  MAX_DM_BUTTONS,
  MAX_REPLIES,
  RULE_ORIGINS,
  shortestLimit,
  type DmButton,
  type RuleNetwork,
  type RuleOrigin,
} from '@/lib/comments/rules'
import { NETWORK_LABEL } from '@/lib/posts/formats'
import { saveRule, type RuleFormState } from '../auto-reply-actions'

export interface RuleFormValue {
  id: string
  name: string
  keywords: string[]
  replies: string[]
  networks: string[] | null
  origin: RuleOrigin
  post_keys: string[] | null
  max_length: number | null
  dm_enabled?: boolean
  dm_text?: string | null
  dm_buttons?: DmButton[]
}

export function RuleForm({ brandId, rule, brandNetworks, posts }: {
  brandId: string
  rule: RuleFormValue | null
  brandNetworks: RuleNetwork[]
  posts: { key: string; label: string }[]
}) {
  const [state, formAction, pending] = useActionState<RuleFormState, FormData>(saveRule.bind(null, brandId, rule?.id ?? null), {})
  const [replies, setReplies] = useState<string[]>(rule?.replies.length ? rule.replies : [''])
  const [networks, setNetworks] = useState<string[]>(rule?.networks ?? [])
  const [dmEnabled, setDmEnabled] = useState<boolean>(rule?.dm_enabled ?? false)
  const [dmText, setDmText] = useState<string>(rule?.dm_text ?? '')
  const [dmButtons, setDmButtons] = useState<DmButton[]>(rule?.dm_buttons?.length ? rule.dm_buttons : [])
  const limit = shortestLimit(networks.length ? networks : null, brandNetworks)
  const activeButtons = dmButtons.filter((b) => b.title.trim() || b.url.trim())
  const dmLimit = activeButtons.length > 0 ? DM_BUTTON_TEXT_LIMIT : DM_TEXT_LIMIT
  const selectedPosts = new Set(rule?.post_keys ?? [])

  return (
    <form action={formAction} className="max-w-3xl space-y-5">
      {!rule && <Notice tone="info">Se guarda pausada; actívala desde la lista.</Notice>}
      <Field label="Nombre">
        <Input name="name" maxLength={80} defaultValue={rule?.name ?? ''} placeholder="Precio" required />
      </Field>
      <Field label="Palabras clave" hint="Separadas por comas. Cuenta la palabra completa sin importar mayúsculas ni acentos: “info” no responde a “información”.">
        <Textarea name="keywords" rows={2} defaultValue={rule?.keywords.join(', ') ?? ''} placeholder="precio, cuánto cuesta, info" />
      </Field>

      <div className="space-y-2">
        <span className="eyebrow block">Respuestas públicas al comentario</span>
        {replies.map((value, i) => (
          <div key={i} className="space-y-1">
            <Textarea
              name="reply"
              rows={3}
              value={value}
              aria-label={`Respuesta ${i + 1}`}
              onChange={(e) => setReplies((prev) => prev.map((r, j) => (j === i ? e.target.value : r)))}
            />
            <span className={value.trim().length > limit ? 'text-meta text-danger-text' : 'text-meta text-muted'}>{value.trim().length} / {limit}</span>
          </div>
        ))}
        {replies.length < MAX_REPLIES && (
          <Button size="sm" variant="ghost" onClick={() => setReplies((prev) => [...prev, ''])}><Plus aria-hidden />Agregar otra</Button>
        )}
        <span className="block text-meta text-muted">
          Si pones varias, se turnan. {'{nombre}'} se cambia por el nombre de quien comentó.
          {dmEnabled && ' Si activas el DM abajo, puedes dejar las respuestas públicas vacías.'}
        </span>
      </div>

      <fieldset className="space-y-3 rounded-[22px] border border-line p-4">
        <label className="flex items-center gap-2 text-body font-medium text-fg">
          <input
            type="checkbox"
            name="dm_enabled"
            className="size-4 accent-pink"
            checked={dmEnabled}
            onChange={(e) => setDmEnabled(e.target.checked)}
          />
          Enviar también mensaje directo en Instagram (DM)
        </label>
        <p className="text-meta text-muted">Manda un DM privado con texto y hasta 3 botones con enlace a quien comentó en Instagram.</p>
        {dmEnabled && (
          <div className="space-y-3 pt-1">
            <div className="space-y-1">
              <Field label="Texto del DM" hint="Puedes usar {nombre}. Con botones el máximo es 640 caracteres; sin botones, 1000.">
                <Textarea
                  name="dm_text"
                  rows={3}
                  value={dmText}
                  onChange={(e) => setDmText(e.target.value)}
                  placeholder="¡Hola {nombre}! Aquí tienes el enlace que pediste 👇"
                />
              </Field>
              <span className={dmText.trim().length > dmLimit ? 'text-meta text-danger-text' : 'text-meta text-muted'}>
                {dmText.trim().length} / {dmLimit}
              </span>
            </div>

            <div className="space-y-2">
              <span className="eyebrow block">Botones con enlace (opcional, máx. {MAX_DM_BUTTONS})</span>
              {dmButtons.map((btn, i) => (
                <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.6fr_auto]">
                  <Input
                    name="dm_button_title"
                    maxLength={DM_BUTTON_TITLE_LIMIT}
                    placeholder="Título (máx. 20)"
                    value={btn.title}
                    onChange={(e) => setDmButtons((prev) => prev.map((b, j) => (j === i ? { ...b, title: e.target.value } : b)))}
                  />
                  <Input
                    name="dm_button_url"
                    type="url"
                    placeholder="https://tusitio.com/enlace"
                    value={btn.url}
                    onChange={(e) => setDmButtons((prev) => prev.map((b, j) => (j === i ? { ...b, url: e.target.value } : b)))}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label="Quitar botón"
                    onClick={() => setDmButtons((prev) => prev.filter((_, j) => j !== i))}
                  >
                    <Trash2 aria-hidden className="size-4" />
                  </Button>
                </div>
              ))}
              {dmButtons.length < MAX_DM_BUTTONS && (
                <Button size="sm" variant="ghost" onClick={() => setDmButtons((prev) => [...prev, { title: '', url: '' }])}>
                  <Plus aria-hidden />Agregar botón
                </Button>
              )}
            </div>
          </div>
        )}
      </fieldset>

      <fieldset className="space-y-1.5">
        <legend className="eyebrow">Redes</legend>
        <div className="flex flex-wrap gap-4">
          {brandNetworks.map((n) => (
            <label key={n} className="flex items-center gap-2 text-body text-fg">
              <input
                type="checkbox"
                name="network"
                value={n}
                className="size-4 accent-pink"
                checked={networks.includes(n)}
                onChange={(e) => setNetworks((prev) => (e.target.checked ? [...prev, n] : prev.filter((x) => x !== n)))}
              />
              {NETWORK_LABEL[n]}
            </label>
          ))}
        </div>
        <span className="block text-meta text-muted">Ninguna marcada = todas.</span>
      </fieldset>

      <Field label="Origen">
        <Select name="origin" defaultValue={rule?.origin ?? 'todos'}>
          {RULE_ORIGINS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </Select>
      </Field>

      {posts.length > 0 && (
        <fieldset className="space-y-1.5">
          <legend className="eyebrow">Publicaciones específicas</legend>
          <div className="max-h-64 space-y-1 overflow-y-auto rounded-xl border border-line p-2">
            {posts.map((p) => (
              <label key={p.key} className="flex items-center gap-2 text-meta text-fg">
                <input type="checkbox" name="post_key" value={p.key} className="size-4 accent-pink" defaultChecked={selectedPosts.has(p.key)} />
                <span className="min-w-0 truncate">{p.label}</span>
              </label>
            ))}
          </div>
          <span className="block text-meta text-muted">Ninguna marcada = todas.</span>
        </fieldset>
      )}

      <Field label="Largo máximo del comentario" hint="Vacío = sin límite. Sirve para responder solo comentarios cortos como “precio”.">
        <Input name="max_length" type="number" min={1} max={8000} defaultValue={rule?.max_length ?? ''} />
      </Field>

      {state.error && <Notice>{state.error}</Notice>}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={pending}>{pending ? 'Guardando…' : 'Guardar'}</Button>
        <ButtonLink href={`/brands/${brandId}#respuestas`}>Cancelar</ButtonLink>
      </div>
    </form>
  )
}
