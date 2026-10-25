'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronLeft, ChevronRight, CircleAlert, Save, Send, TriangleAlert, X } from 'lucide-react'
import type { Format, Issue, Network } from '@programador/publishers/rules'
import { Badge, Button, Card, Field, Input, Notice, Select, Textarea } from '@/components/ui'
import { FORMAT_LABEL, formatsFor, NETWORK_LABEL, suggestFormat } from '@/lib/posts/formats'
import { validatePost } from '@/lib/posts/validate'
import type { AccountLite, BrandLite, LibraryItem } from '@/lib/posts/queries'
import { cn } from '@/lib/ui/cn'
import { savePost, type SaveInput } from './actions'

export interface EditorInitial {
  postId: string | null
  caption: string
  scheduledLocal: string
  mediaIds: string[]
  targets: { accountId: string; format: Format; captionOverride: string }[]
}

interface TargetState {
  enabled: boolean
  format: Format
  formatTouched: boolean
  captionOverride: string
  showOverride: boolean
}

export function PostEditor({ brand, accounts, library, initial }: { brand: BrandLite; accounts: AccountLite[]; library: LibraryItem[]; initial: EditorInitial }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [caption, setCaption] = useState(initial.caption)
  const [scheduledLocal, setScheduledLocal] = useState(initial.scheduledLocal)
  const [mediaIds, setMediaIds] = useState<string[]>(initial.mediaIds)
  const [targets, setTargets] = useState<Record<string, TargetState>>(() =>
    Object.fromEntries(
      accounts.map((a) => {
        const existing = initial.targets.find((t) => t.accountId === a.id)
        return [a.id, {
          enabled: Boolean(existing),
          format: existing?.format ?? formatsFor(a.network)[0] ?? 'post',
          formatTouched: Boolean(existing),
          captionOverride: existing?.captionOverride ?? '',
          showOverride: Boolean(existing?.captionOverride),
        }]
      }),
    ),
  )
  const [message, setMessage] = useState<string | null>(null)
  const [serverIssues, setServerIssues] = useState<Record<string, Issue[]>>({})

  const selectedMedia = useMemo(() => mediaIds.map((id) => library.find((m) => m.id === id)).filter((m) => m !== undefined), [mediaIds, library])
  const publishable = accounts.filter((a) => formatsFor(a.network).length > 0)

  // El formato sugerido se ajusta solo mientras el usuario no lo haya cambiado a mano.
  const effectiveFormat = (a: AccountLite) => {
    const t = targets[a.id]
    return t.formatTouched ? t.format : suggestFormat(a.network, selectedMedia)
  }

  const enabledTargets = publishable
    .filter((a) => targets[a.id]?.enabled)
    .map((a) => ({
      accountId: a.id,
      network: a.network as Network,
      format: effectiveFormat(a),
      // "Usar el texto base" oculta el texto propio: no se valida ni se guarda.
      captionOverride: targets[a.id].showOverride ? targets[a.id].captionOverride : '',
    }))

  const issues = { ...validatePost({ caption, media: selectedMedia, targets: enabledTargets }), ...serverIssues }
  const hasErrors = Object.values(issues).some((list) => list.some((i) => i.severity === 'error'))

  const update = (accountId: string, patch: Partial<TargetState>) =>
    setTargets((prev) => ({ ...prev, [accountId]: { ...prev[accountId], ...patch } }))

  const toggleMedia = (id: string) =>
    setMediaIds((prev) => (prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]))

  const moveMedia = (id: string, delta: number) =>
    setMediaIds((prev) => {
      const i = prev.indexOf(id)
      const j = i + delta
      if (i < 0 || j < 0 || j >= prev.length) return prev
      const next = [...prev]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })

  function submit(intent: 'draft' | 'schedule') {
    setMessage(null)
    setServerIssues({})
    const input: SaveInput = {
      brandId: brand.id,
      postId: initial.postId,
      caption,
      scheduledLocal: scheduledLocal || null,
      mediaIds,
      targets: enabledTargets.map(({ accountId, format, captionOverride }) => ({ accountId, format, captionOverride })),
    }
    startTransition(async () => {
      const result = await savePost(input, intent)
      if (result.ok) {
        router.push(`/posts/${result.postId}`)
        return
      }
      setMessage(result.error)
      if (result.issues) setServerIssues(result.issues)
      if (result.postId && !initial.postId) router.replace(`/posts/${result.postId}/edit`)
    })
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="space-y-6">
        <section className="space-y-2">
          <h2 className="text-section text-fg">Cuentas</h2>
          {publishable.length === 0 && <Notice tone="active">Esta marca no tiene cuentas de Instagram o Facebook conectadas.</Notice>}
          <ul className="space-y-2">
            {publishable.map((a) => {
              const t = targets[a.id]
              return (
                <li key={a.id}>
                  <Card className={cn('space-y-2 px-3 py-2.5', t.enabled && 'ring-1 ring-line-strong')}>
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex cursor-pointer items-center gap-2">
                        <input type="checkbox" className="size-4 accent-pink" checked={t.enabled} disabled={a.status !== 'active' && !t.enabled} onChange={(e) => update(a.id, { enabled: e.target.checked })} />
                        <span className="text-group text-fg">{a.display_name}</span>
                        <span className="text-meta text-muted">{NETWORK_LABEL[a.network]}</span>
                      </label>
                      {a.status !== 'active' && <Badge tone="danger">Reconectar la cuenta</Badge>}
                      {t.enabled && (
                        <div className="ml-auto flex items-center gap-2">
                          <Select
                            inline
                            value={effectiveFormat(a)}
                            onChange={(e) => update(a.id, { format: e.target.value as Format, formatTouched: true })}
                            aria-label="Formato"
                          >
                            {formatsFor(a.network).map((f) => <option key={f} value={f}>{FORMAT_LABEL[f]}</option>)}
                          </Select>
                          <Button size="sm" variant="ghost" onClick={() => update(a.id, { showOverride: !t.showOverride })}>
                            {t.showOverride ? 'Usar el texto base' : 'Texto propio'}
                          </Button>
                        </div>
                      )}
                    </div>
                    {t.enabled && t.showOverride && (
                      <Textarea
                        value={t.captionOverride}
                        onChange={(e) => update(a.id, { captionOverride: e.target.value })}
                        placeholder={`Texto solo para ${NETWORK_LABEL[a.network]}`}
                        rows={3}
                      />
                    )}
                    {t.enabled && (issues[a.id] ?? []).map((i) => (
                      <p key={i.code} className={cn('flex items-start gap-1.5 text-body', i.severity === 'error' ? 'text-danger-text' : 'text-active-text')}>
                        {i.severity === 'error' ? <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
                        {i.message}
                      </p>
                    ))}
                  </Card>
                </li>
              )
            })}
          </ul>
        </section>

        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-section text-fg">Texto</h2>
            <span className="font-mono text-meta text-muted">{[...caption].length} caracteres</span>
          </div>
          <Textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={7} placeholder="Escribe el texto de la publicación" />
        </section>

        <section className="space-y-2">
          <h2 className="text-section text-fg">Archivos</h2>
          {selectedMedia.length > 0 && (
            <ol className="flex flex-wrap gap-2">
              {selectedMedia.map((m, i) => (
                <li key={m.id} className="w-28 space-y-1 rounded-chip border border-line bg-surface p-1">
                  <div className="flex aspect-square items-center justify-center overflow-hidden rounded-ctrl bg-line">
                    {m.failed ? <span className="p-1 text-center text-meta text-danger-text">No se pudo procesar; quítalo</span> : m.thumbUrl ? <img src={m.thumbUrl} alt="" className="size-full object-cover" /> : <span className="text-meta text-muted">{m.ready ? '' : 'Procesando…'}</span>}
                  </div>
                  <div className="flex items-center justify-between px-0.5">
                    <span className="font-mono text-meta text-muted">{i + 1}</span>
                    <span className="flex">
                      <button type="button" onClick={() => moveMedia(m.id, -1)} aria-label="Antes" className="grid size-6 place-items-center rounded-badge text-fg-2 hover:bg-line"><ChevronLeft className="size-3.5" aria-hidden /></button>
                      <button type="button" onClick={() => moveMedia(m.id, 1)} aria-label="Después" className="grid size-6 place-items-center rounded-badge text-fg-2 hover:bg-line"><ChevronRight className="size-3.5" aria-hidden /></button>
                      <button type="button" onClick={() => toggleMedia(m.id)} aria-label="Quitar" className="grid size-6 place-items-center rounded-badge text-danger-text hover:bg-danger-soft"><X className="size-3.5" aria-hidden /></button>
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          )}
          <details className="rounded-row border border-line bg-surface p-3" open={selectedMedia.length === 0}>
            <summary className="cursor-pointer text-control text-fg-2">Elegir de la biblioteca ({library.length})</summary>
            <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
              {library.map((m) => {
                const position = mediaIds.indexOf(m.id)
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      onClick={() => toggleMedia(m.id)}
                      className={cn('relative grid aspect-square w-full place-items-center overflow-hidden rounded-chip border border-line bg-line', position >= 0 && 'ring-2 ring-pink')}
                      title={m.name}
                    >
                      {m.thumbUrl ? <img src={m.thumbUrl} alt="" className="size-full object-cover" /> : <span className="p-1 text-meta text-muted">{m.ready ? m.name : 'Procesando…'}</span>}
                      {position >= 0 && <span className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-pink text-badge text-white">{position + 1}</span>}
                      {m.kind === 'video' && <span className="absolute bottom-1 left-1 rounded-badge bg-scrim px-1.5 text-badge text-white">Video</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
          </details>
        </section>
      </div>

      <aside className="lg:sticky lg:top-3 lg:self-start">
        <Card className="space-y-4 p-4">
          <Field label="Fecha y hora" hint={`Hora de ${brand.name} (${brand.timezone})`}>
            <Input type="datetime-local" value={scheduledLocal} onChange={(e) => setScheduledLocal(e.target.value)} />
          </Field>
          <div className="space-y-2">
            <Button
              variant="primary"
              size="lg" className="w-full"
              disabled={pending || hasErrors || enabledTargets.length === 0 || !scheduledLocal}
              onClick={() => submit('schedule')}
            >
              <Send aria-hidden />{pending ? 'Guardando…' : 'Programar'}
            </Button>
            <Button size="lg" className="w-full" disabled={pending} onClick={() => submit('draft')}>
              <Save aria-hidden />Guardar borrador
            </Button>
          </div>
          {message && <Notice>{message}</Notice>}
          {hasErrors && <p className="text-meta text-muted">Corrige los avisos en rojo para poder programar.</p>}
        </Card>
      </aside>
    </div>
  )
}
