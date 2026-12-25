'use client'

import { useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import { ExternalLink, MessageCircleHeart, Plus } from 'lucide-react'
import { Badge, Button, Field, Input, Textarea } from '@/components/ui'
import { createQuickStoryRule, listBrandStoryRules, toggleQuickStoryRule, type QuickStoryRule } from './media-actions'

/**
 * Panel compacto dentro del editor de Story para ver/activar reglas de DM automático
 * ("Responde GUÍA y te mando el enlace") sin salir de la publicación.
 */
export function StoryDmPanel({ brandId }: { brandId: string }) {
  const [rules, setRules] = useState<QuickStoryRule[] | null>(null)
  const [openForm, setOpenForm] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [dmText, setDmText] = useState('')
  const [buttonTitle, setButtonTitle] = useState('')
  const [buttonUrl, setButtonUrl] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    let alive = true
    listBrandStoryRules(brandId)
      .then((list) => {
        if (alive) setRules(list)
      })
      .catch(() => {
        if (alive) setRules([])
      })
    return () => {
      alive = false
    }
  }, [brandId])

  const activeCount = (rules ?? []).filter((r) => r.enabled).length

  function toggle(rule: QuickStoryRule) {
    const next = !rule.enabled
    setRules((prev) => (prev ?? []).map((r) => (r.id === rule.id ? { ...r, enabled: next } : r)))
    startTransition(async () => {
      const ok = await toggleQuickStoryRule(brandId, rule.id, next)
      if (!ok) {
        setRules((prev) => (prev ?? []).map((r) => (r.id === rule.id ? { ...r, enabled: rule.enabled } : r)))
      }
    })
  }

  function save() {
    setError(null)
    startTransition(async () => {
      const res = await createQuickStoryRule({ brandId, keyword, dmText, buttonTitle, buttonUrl })
      if (!res.ok) {
        setError(res.error)
        return
      }
      setRules((prev) => [...(prev ?? []), res.rule])
      setKeyword('')
      setDmText('')
      setButtonTitle('')
      setButtonUrl('')
      setOpenForm(false)
    })
  }

  return (
    <section className="space-y-3 rounded-row border border-line bg-bg p-3" aria-label="DM automático en Historias">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageCircleHeart className="size-4 text-primary-text" aria-hidden />
          <h3 className="eyebrow">DM automático al responder historia</h3>
          {rules !== null && (
            <Badge size="xs" tone={activeCount > 0 ? 'success' : 'neutral'}>
              {activeCount > 0 ? `${activeCount} activa${activeCount === 1 ? '' : 's'}` : 'Sin activas'}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Link href={`/brands/${brandId}`} className="inline-flex items-center gap-1 text-meta text-muted hover:text-fg">
            Todas <ExternalLink className="size-3" aria-hidden />
          </Link>
          {!openForm && (
            <Button size="sm" onClick={() => setOpenForm(true)}>
              <Plus aria-hidden />Regla rápida
            </Button>
          )}
        </div>
      </div>

      <p className="text-meta text-muted">
        Ideal para convertir sin sticker de enlace: invita en la creatividad a responder una palabra clave y el Planner manda el DM automático.
      </p>

      {rules && rules.length > 0 && (
        <ul className="space-y-1.5">
          {rules.slice(0, 5).map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 rounded-[12px] border border-line bg-surface px-2.5 py-2">
              <div className="min-w-0">
                <p className="truncate text-control text-fg">
                  {r.name}
                  {r.keywords?.length ? (
                    <span className="ml-1.5 font-mono text-[11px] font-normal text-primary-text">
                      {r.keywords.slice(0, 3).join(', ')}
                    </span>
                  ) : (
                    <span className="ml-1.5 text-[11px] font-normal text-muted">
                      {r.triggerType === 'story_mention' ? 'Cualquier mención' : 'Cualquier respuesta'}
                    </span>
                  )}
                </p>
                <p className="truncate text-meta text-muted">{r.dmText}</p>
              </div>
              <button
                type="button"
                disabled={pending}
                onClick={() => toggle(r)}
                className={`shrink-0 cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                  r.enabled ? 'bg-success-soft text-success-text' : 'bg-surface-2 text-muted hover:text-fg'
                }`}
              >
                {r.enabled ? 'Activa' : 'Pausada'}
              </button>
            </li>
          ))}
        </ul>
      )}

      {openForm && (
        <div className="space-y-2.5 rounded-[14px] border border-line bg-surface p-3">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <Field label="Palabra clave (opcional)" hint="Ej. GUÍA, INFO (vacío = cualquier respuesta).">
              <Input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="GUÍA" />
            </Field>
            <Field label="Botón con enlace (opcional)" hint="Texto corto (máx. 20 caracteres).">
              <Input value={buttonTitle} onChange={(e) => setButtonTitle(e.target.value)} maxLength={20} placeholder="Ver guía" />
            </Field>
          </div>
          {buttonTitle.trim() && (
            <Field label="URL del botón">
              <Input type="url" value={buttonUrl} onChange={(e) => setButtonUrl(e.target.value)} placeholder="https://..." />
            </Field>
          )}
          <Field label="Mensaje del DM">
            <Textarea
              rows={2}
              value={dmText}
              onChange={(e) => setDmText(e.target.value)}
              placeholder="¡Hola! Aquí tienes el enlace que pediste…"
            />
          </Field>
          {error && <p className="text-meta text-danger-text">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button size="sm" onClick={() => { setOpenForm(false); setError(null) }}>Cancelar</Button>
            <Button size="sm" variant="primary" disabled={pending || !dmText.trim()} onClick={save}>
              {pending ? 'Guardando…' : 'Guardar y activar'}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
