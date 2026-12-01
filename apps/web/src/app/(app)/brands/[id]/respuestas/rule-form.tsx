'use client'

import { useActionState, useState } from 'react'
import { Plus } from 'lucide-react'
import { Button, ButtonLink, Field, Input, Notice, Select, Textarea } from '@/components/ui'
import { MAX_REPLIES, RULE_ORIGINS, shortestLimit, type RuleNetwork, type RuleOrigin } from '@/lib/comments/rules'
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
  const limit = shortestLimit(networks.length ? networks : null, brandNetworks)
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
        <span className="eyebrow block">Respuestas</span>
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
        <span className="block text-meta text-muted">Si pones varias, se turnan. {'{nombre}'} se cambia por el nombre de quien comentó.</span>
      </div>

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
