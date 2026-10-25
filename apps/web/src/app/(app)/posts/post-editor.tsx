'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { Format, Issue, Network } from '@programador/publishers/rules'
import { FORMAT_LABEL, formatsFor, NETWORK_LABEL, suggestFormat } from '@/lib/posts/formats'
import { validatePost } from '@/lib/posts/validate'
import type { AccountLite, BrandLite, LibraryItem } from '@/lib/posts/queries'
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
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="space-y-6">
        <section className="space-y-2">
          <h2 className="font-medium">Cuentas</h2>
          {publishable.length === 0 && <p className="text-sm text-gray-500">Esta marca no tiene cuentas de Instagram o Facebook conectadas.</p>}
          <ul className="divide-y rounded-lg border">
            {publishable.map((a) => {
              const t = targets[a.id]
              return (
                <li key={a.id} className="space-y-2 p-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={t.enabled} disabled={a.status !== 'active' && !t.enabled} onChange={(e) => update(a.id, { enabled: e.target.checked })} />
                      <span className="font-medium">{a.display_name}</span>
                      <span className="text-sm text-gray-500">{NETWORK_LABEL[a.network]}</span>
                    </label>
                    {a.status !== 'active' && <span className="text-sm text-red-600">Reconectar la cuenta</span>}
                    {t.enabled && (
                      <>
                        <select
                          value={effectiveFormat(a)}
                          onChange={(e) => update(a.id, { format: e.target.value as Format, formatTouched: true })}
                          className="rounded-md border px-2 py-1 text-sm"
                        >
                          {formatsFor(a.network).map((f) => <option key={f} value={f}>{FORMAT_LABEL[f]}</option>)}
                        </select>
                        <button type="button" className="text-sm underline" onClick={() => update(a.id, { showOverride: !t.showOverride })}>
                          {t.showOverride ? 'Usar el texto base' : 'Texto propio'}
                        </button>
                      </>
                    )}
                  </div>
                  {t.enabled && t.showOverride && (
                    <textarea
                      value={t.captionOverride}
                      onChange={(e) => update(a.id, { captionOverride: e.target.value })}
                      placeholder={`Texto solo para ${NETWORK_LABEL[a.network]}`}
                      rows={3}
                      className="w-full rounded-md border px-3 py-2 text-sm"
                    />
                  )}
                  {t.enabled && (issues[a.id] ?? []).map((i) => (
                    <p key={i.code} className={i.severity === 'error' ? 'text-sm text-red-600' : 'text-sm text-amber-600'}>
                      {i.severity === 'error' ? '●' : '▲'} {i.message}
                    </p>
                  ))}
                </li>
              )
            })}
          </ul>
        </section>

        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="font-medium">Texto</h2>
            <span className="text-xs text-gray-500">{[...caption].length} caracteres</span>
          </div>
          <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={6} className="w-full rounded-md border px-3 py-2" placeholder="Escribe el texto de la publicación" />
        </section>

        <section className="space-y-2">
          <h2 className="font-medium">Archivos</h2>
          {selectedMedia.length > 0 && (
            <ol className="flex flex-wrap gap-2">
              {selectedMedia.map((m, i) => (
                <li key={m.id} className="w-28 space-y-1 rounded-md border p-1 text-xs">
                  <div className="flex aspect-square items-center justify-center overflow-hidden bg-gray-100">
                    {m.failed ? <span className="p-1 text-center text-red-600">No se pudo procesar; quítalo</span> : m.thumbUrl ? <img src={m.thumbUrl} alt="" className="h-full w-full object-cover" /> : <span>{m.ready ? '' : 'Procesando…'}</span>}
                  </div>
                  <div className="flex items-center justify-between">
                    <span>{i + 1}</span>
                    <span className="space-x-1">
                      <button type="button" onClick={() => moveMedia(m.id, -1)} aria-label="Antes">←</button>
                      <button type="button" onClick={() => moveMedia(m.id, 1)} aria-label="Después">→</button>
                      <button type="button" onClick={() => toggleMedia(m.id)} aria-label="Quitar">✕</button>
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          )}
          <details className="rounded-lg border p-3" open={selectedMedia.length === 0}>
            <summary className="cursor-pointer text-sm">Elegir de la biblioteca ({library.length})</summary>
            <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
              {library.map((m) => {
                const position = mediaIds.indexOf(m.id)
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      onClick={() => toggleMedia(m.id)}
                      className={`relative block aspect-square w-full overflow-hidden rounded-md border ${position >= 0 ? 'ring-2 ring-blue-600' : ''}`}
                      title={m.name}
                    >
                      {m.thumbUrl ? <img src={m.thumbUrl} alt="" className="h-full w-full object-cover" /> : <span className="text-xs">{m.ready ? m.name : 'Procesando…'}</span>}
                      {position >= 0 && <span className="absolute right-1 top-1 rounded-full bg-blue-600 px-1.5 text-xs text-white">{position + 1}</span>}
                      {m.kind === 'video' && <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1 text-xs text-white">Video</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
          </details>
        </section>
      </div>

      <aside className="space-y-4 rounded-lg border p-4 lg:sticky lg:top-4 lg:self-start">
        <label className="block space-y-1">
          <span className="text-sm font-medium">Fecha y hora</span>
          <input type="datetime-local" value={scheduledLocal} onChange={(e) => setScheduledLocal(e.target.value)} className="w-full rounded-md border px-3 py-2" />
          <span className="block text-xs text-gray-500">Hora de {brand.name} ({brand.timezone})</span>
        </label>
        <button
          type="button"
          disabled={pending || hasErrors || enabledTargets.length === 0 || !scheduledLocal}
          onClick={() => submit('schedule')}
          className="w-full rounded-md bg-black px-4 py-2 text-white disabled:opacity-40"
        >
          {pending ? 'Guardando…' : 'Programar'}
        </button>
        <button type="button" disabled={pending} onClick={() => submit('draft')} className="w-full rounded-md border px-4 py-2 disabled:opacity-40">
          Guardar borrador
        </button>
        {message && <p className="text-sm text-red-600">{message}</p>}
        {hasErrors && <p className="text-xs text-gray-500">Corrige los avisos en rojo para poder programar.</p>}
      </aside>
    </div>
  )
}
