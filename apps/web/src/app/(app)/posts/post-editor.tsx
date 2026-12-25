'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarClock, CircleAlert, Images, Rocket, Save, Send, Sparkles, TriangleAlert, Upload } from 'lucide-react'
import { DEFAULT_TIKTOK_OPTIONS, type Format, type ReelCover, type Issue, type Network, type StoryAssist, type TikTokOptions, type TikTokPrivacy } from '@programador/publishers/rules'
import { Button, Field, Input, Notice, Select, Textarea, useConfirm } from '@/components/ui'
import { NetworkIcon } from '@/components/ui/network-icon'
import { canPublish, CONTENT_TYPE_LABEL, formatFor, suggestType, typeFromFormats, typesFor, type ContentType } from '@/lib/posts/content-type'
import type { NotionContext } from '@/lib/notion/mapping'
import { NETWORK_LABEL } from '@/lib/posts/formats'
import { separateTimesMinutes, separateType } from '@/lib/posts/separate'
import { groupIssues } from '@/lib/posts/issues'
import type { PreviewMedia } from '@/lib/posts/preview'
import type { AccountLite, BrandLite, LibraryItem } from '@/lib/posts/queries'
import { validatePost } from '@/lib/posts/validate'
import { cn } from '@/lib/ui/cn'
import { DISCARD_PROMPT } from '@/components/ui/modal'
import { AccountPicker } from './account-picker'
import { publishNow, savePost, saveSeparatePosts, type SaveInput } from './actions'
import { guardLostResponse, NEEDS_APPROVAL_NOW } from '@/lib/posts/status'
import { MediaStrip } from './media-strip'
import { MediaThumb } from './media-thumb'
import { NotionPiece } from './notion-piece'
import { CaptionAssist } from './caption-assist'
import { CollaboratorsField } from './collaborators-field'
import { CoverField } from './cover-field'
import { StoryAssistField } from './story-assist-field'
import { StoryDmPanel } from './story-dm-panel'
import { collaboratorSuggestions, refreshMedia } from './media-actions'
import { PreviewPanel, type PreviewTarget } from './preview/preview-panel'
import { PublishNowModal } from './publish-now-modal'
import { UPLOAD_ACCEPT, useDirectUpload } from './use-direct-upload'

export interface EditorInitial {
  postId: string | null
  caption: string
  scheduledLocal: string
  campaignId: string | null
  mediaIds: string[]
  targets: { accountId: string; format: Format; captionOverride: string }[]
  tiktok?: TikTokOptions
  collaborators?: string[]
  cover?: ReelCover | null
  storyAssist?: StoryAssist | null
  /** Pieza de Notion de la que viene: solo contexto, no se edita. */
  notion?: NotionContext | null
  /** Por aprobar: "Publicar ahora" vencería sin salir. */
  needsApproval?: boolean
}

const CAPTION_LIMIT: Record<Network, number> = { instagram: 2200, facebook: 63206, tiktok: 2200, youtube: 5000, linkedin: 3000 }
const SOON: Network[] = ['youtube']
const POLL_MS = 3000

const TIKTOK_PRIVACY_LABEL: Record<TikTokPrivacy, string> = {
  PUBLIC_TO_EVERYONE: 'Todos',
  MUTUAL_FOLLOW_FRIENDS: 'Amigos',
  FOLLOWER_OF_CREATOR: 'Seguidores',
  SELF_ONLY: 'Solo yo',
}

const GAP_OPTIONS = [
  { minutes: 0, label: 'A la misma hora' },
  { minutes: 60, label: 'Cada hora' },
  { minutes: 120, label: 'Cada 2 horas' },
  { minutes: 240, label: 'Cada 4 horas' },
  { minutes: 1440, label: 'Una por día' },
]

const STORY_GAP_OPTIONS = [
  { minutes: 1, label: 'Secuencia continua (1 min entre slides)' },
  { minutes: 2, label: 'Cada 2 minutos' },
  { minutes: 60, label: 'Cada hora' },
  { minutes: 120, label: 'Cada 2 horas' },
  { minutes: 240, label: 'Cada 4 horas' },
  { minutes: 1440, label: 'Una por día' },
]

/** 'YYYY-MM-DDTHH:mm' → 'DD/MM HH:mm' */
const shortLocal = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}`

export function PostEditor({ brand, accounts, library, campaigns, initial, canPublishDirectly = true, onSaved, onCreatedDraft, onCancel }: {
  brand: BrandLite
  accounts: AccountLite[]
  library: LibraryItem[]
  /** Campañas de esta marca. */
  campaigns?: { id: string; name: string }[]
  initial: EditorInitial
  /** false para community: oculta "Publicar ahora" y envía a aprobación al programar. */
  canPublishDirectly?: boolean
  /** Al guardar con éxito; por defecto abre el detalle. */
  onSaved?: (postId: string) => void
  /** Una publicación nueva quedó guardada pero algo falló (p. ej. no se programó); por defecto abre su edición. */
  onCreatedDraft?: (postId: string) => void
  onCancel?: () => void
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [items, setItems] = useState<LibraryItem[]>(library)
  const [localUrls, setLocalUrls] = useState<Record<string, string>>({})
  const [caption, setCaption] = useState(initial.caption)
  const [scheduledLocal, setScheduledLocal] = useState(initial.scheduledLocal)
  const [mediaIds, setMediaIds] = useState<string[]>(initial.mediaIds)
  const [enabled, setEnabled] = useState<string[]>(initial.targets.map((t) => t.accountId))
  const [overrides, setOverrides] = useState<Record<string, string>>(() => Object.fromEntries(initial.targets.map((t) => [t.accountId, t.captionOverride])))
  const [type, setType] = useState<ContentType | null>(() => typeFromFormats(initial.targets.map((t) => t.format), initial.mediaIds.length))
  const [tab, setTab] = useState('general')
  const [campaignId, setCampaignId] = useState(initial.campaignId ?? '')
  const [tiktok, setTiktok] = useState<TikTokOptions>(initial.tiktok ?? DEFAULT_TIKTOK_OPTIONS)
  const [collaborators, setCollaborators] = useState<string[]>(initial.collaborators ?? [])
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [cover, setCover] = useState<ReelCover | null>(initial.cover ?? null)
  const [storyAssist, setStoryAssist] = useState<StoryAssist | null>(initial.storyAssist ?? null)
  const [showLibrary, setShowLibrary] = useState(false)
  const [showAssist, setShowAssist] = useState(false)
  const [separate, setSeparate] = useState(false)
  const [gapMinutes, setGapMinutes] = useState(120)
  const [storyGapMinutes, setStoryGapMinutes] = useState(1)
  const [message, setMessage] = useState<string | null>(null)
  const [confirmNow, setConfirmNow] = useState(false)
  const { confirm } = useConfirm()
  const [serverIssues, setServerIssues] = useState<Record<string, Issue[]>>({})

  const { uploads, busy, upload, dismiss } = useDirectUpload(brand.id, (item, localUrl) => {
    setItems((prev) => [item, ...prev.filter((m) => m.id !== item.id)])
    setLocalUrls((prev) => ({ ...prev, [item.id]: localUrl }))
    setMediaIds((prev) => [...prev, item.id])
  })

  const byId = useMemo(() => new Map(items.map((m) => [m.id, m])), [items])
  const selectedMedia = mediaIds.map((id) => byId.get(id)).filter((m): m is LibraryItem => m !== undefined)
  const publishable = accounts.filter((a) => canPublish(a.network))
  const comingSoon = SOON.filter((n) => !accounts.some((a) => a.network === n))
  const active = publishable.filter((a) => enabled.includes(a.id))
  const networks = [...new Set(active.map((a) => a.network))]
  // Solo al crear: una publicación ya guardada es una sola.
  const canSeparate = !initial.postId && selectedMedia.length >= 2
  const wantedBase = type ?? suggestType(selectedMedia)
  const isStorySequence = canSeparate && wantedBase === 'story'
  const isSeparate = isStorySequence || (separate && canSeparate)
  const available = typesFor(networks.length ? networks : ['instagram', 'facebook']).filter((t) => !(separate && canSeparate && !isStorySequence) || t !== 'carrusel')
  const effectiveType = available.includes(wantedBase) ? wantedBase : available[0]

  const targetsFor = (contentType: ContentType) =>
    active.flatMap((account) => {
      const format = formatFor(account.network, contentType)
      return format ? [{ accountId: account.id, network: account.network, format, captionOverride: overrides[account.id] ?? '' }] : []
    })
  // Cada tanda es una publicación: una sola con todo, o una por archivo.
  const batches = isSeparate
    ? selectedMedia.map((m) => ({ media: [m], contentType: separateType(m.kind, effectiveType) }))
    : [{ media: selectedMedia, contentType: effectiveType }]
  const enabledTargets = targetsFor(batches[0].contentType)
  const computedIssues: Record<string, Issue[]> = {}
  const activeStoryAssist = effectiveType === 'story' ? storyAssist : null
  for (const batch of batches) {
    const found = validatePost({ caption, media: batch.media, targets: targetsFor(batch.contentType), storyAssist: activeStoryAssist })
    for (const account of active) {
      const unsupported: Issue[] = formatFor(account.network, batch.contentType)
        ? []
        : [{ severity: 'error', code: 'type_unsupported', message: `${NETWORK_LABEL[account.network]} no publica "${CONTENT_TYPE_LABEL[batch.contentType]}".` }]
      computedIssues[account.id] = [...(computedIssues[account.id] ?? []), ...(found[account.id] ?? []), ...unsupported]
    }
  }
  const issues: Record<string, Issue[]> = { ...computedIssues, ...serverIssues }
  const tiktokFormats = batches.flatMap((b) => targetsFor(b.contentType)).filter((t) => t.network === 'tiktok').map((t) => t.format)
  const tiktokFormat = tiktokFormats.includes('video') ? 'video' : tiktokFormats[0]
  // Las stories no llevan colaboradores.
  const showCollaborators = batches.some((b) => targetsFor(b.contentType).some((t) => t.network === 'instagram' && t.format !== 'story'))
  const isStory = batches.some((b) => targetsFor(b.contentType).some((t) => t.format === 'story'))
  const hasInstagramStory = batches.some((b) => targetsFor(b.contentType).some((t) => t.network === 'instagram' && t.format === 'story'))
  // La portada es de un reel de Instagram con su único video; en "por separado" cada video llevaría la suya.
  const reelVideo = !isSeparate && enabledTargets.some((t) => t.network === 'instagram' && t.format === 'reel') && selectedMedia.length === 1 && selectedMedia[0].kind === 'video' ? selectedMedia[0] : null
  const coverImage = reelVideo && cover?.kind === 'image' ? byId.get(cover.mediaId) : undefined
  const times = separateTimesMinutes(scheduledLocal, selectedMedia.length, isStorySequence ? storyGapMinutes : gapMinutes)
  const hasErrors = active.some((a) => (issues[a.id] ?? []).some((i) => i.severity === 'error'))

  useEffect(() => {
    // Sin sugerencias, el campo funciona igual.
    collaboratorSuggestions(brand.id).then(setSuggestions).catch(() => undefined)
  }, [brand.id])

  // Mientras el worker procesa los archivos nuevos, se consulta su estado.
  const waiting = [...selectedMedia, ...(coverImage ? [coverImage] : [])].filter((m) => !m.ready && !m.failed && !m.purged).map((m) => m.id).join(',')
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(async () => {
      // Un fallo de red se ignora: se reintenta en la siguiente vuelta.
      const fresh = await refreshMedia(brand.id, waiting.split(',')).catch(() => [])
      if (fresh.length) setItems((prev) => prev.map((m) => fresh.find((f) => f.id === m.id) ?? m))
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [waiting, brand.id])

  // Lo que se perdería al cerrar: se compara contra lo que se abrió.
  const snapshot = (v: { caption: string; scheduledLocal: string; campaignId: string; mediaIds: string[]; enabled: string[]; overrides: Record<string, string>; collaborators: string[]; cover: ReelCover | null; storyAssist: StoryAssist | null }) =>
    JSON.stringify([v.caption, v.scheduledLocal, v.campaignId, v.mediaIds, [...v.enabled].sort(), Object.entries(v.overrides).filter(([, t]) => t.trim()).sort(), v.collaborators, v.cover, v.storyAssist])
  const [initialSnapshot] = useState(() => snapshot({ caption: initial.caption, scheduledLocal: initial.scheduledLocal, campaignId: initial.campaignId ?? '', mediaIds: initial.mediaIds, enabled: initial.targets.map((t) => t.accountId), overrides: Object.fromEntries(initial.targets.map((t) => [t.accountId, t.captionOverride])), collaborators: initial.collaborators ?? [], cover: initial.cover ?? null, storyAssist: initial.storyAssist ?? null }))
  const dirty = busy || snapshot({ caption, scheduledLocal, campaignId, mediaIds, enabled, overrides, collaborators, cover, storyAssist }) !== initialSnapshot

  const currentTab = tab === 'general' || active.some((a) => a.id === tab) ? tab : 'general'
  const tabAccount = active.find((a) => a.id === currentTab)
  const text = tabAccount ? overrides[tabAccount.id] ?? '' : caption
  const limit = tabAccount ? CAPTION_LIMIT[tabAccount.network] : Math.min(...(networks.length ? networks : ['instagram' as Network]).map((n) => CAPTION_LIMIT[n]))
  const count = [...text].length
  const setText = (value: string) => (tabAccount ? setOverrides((prev) => ({ ...prev, [tabAccount.id]: value })) : setCaption(value))

  const previewUrl = (m: LibraryItem) => localUrls[m.id] ?? m.thumbUrl
  const previewSource = isStorySequence ? selectedMedia : batches[0].media
  const previewMedia: PreviewMedia[] = previewSource.map((m) => ({
    id: m.id,
    kind: m.kind,
    url: previewUrl(m),
    playable: Boolean(localUrls[m.id]) && m.kind === 'video',
    width: m.width,
    height: m.height,
  }))
  const previewTargets: PreviewTarget[] = enabledTargets.map((t) => {
    const account = active.find((a) => a.id === t.accountId)!
    return {
      accountId: t.accountId,
      network: t.network,
      name: account.display_name,
      avatarUrl: account.avatar_url,
      format: t.format,
      caption: t.captionOverride.trim() ? t.captionOverride : caption,
    }
  })

  const toggleAccount = (id: string) => setEnabled((prev) => (prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]))
  const toggleMedia = (id: string) => setMediaIds((prev) => (prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]))
  const moveMedia = (id: string, delta: number) =>
    setMediaIds((prev) => {
      const i = prev.indexOf(id)
      const j = i + delta
      if (i < 0 || j < 0 || j >= prev.length) return prev
      const next = [...prev]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  const [lostResponse, setLostResponse] = useState(false)
  const reorderMedia = (dragged: string, target: string) =>
    setMediaIds((prev) => {
      const without = prev.filter((m) => m !== dragged)
      without.splice(without.indexOf(target) + (prev.indexOf(dragged) < prev.indexOf(target) ? 1 : 0), 0, dragged)
      return without
    })

  async function submit(intent: 'draft' | 'schedule' | 'now', confirmedNow = false) {
    if (lostResponse) {
      const ok = await confirm({
        title: '¿Volver a enviar?',
        message: 'Puede que el intento anterior ya se haya guardado. Revisa el calendario antes de continuar para no duplicar.',
        confirmLabel: 'Ya revisé, continuar',
      })
      if (!ok) return
    }
    setLostResponse(false)
    // Los archivos se guardan con cada cuenta: sin cuentas se perderían.
    if (enabledTargets.length === 0 && mediaIds.length > 0) {
      setMessage('Elige al menos una cuenta para guardar los archivos (se guardan con cada cuenta).')
      return
    }
    // Una cuenta que no publica el tipo elegido se queda fuera: se avisa en vez de quitarla en silencio.
    const left = active.filter((a) => batches.some((b) => !formatFor(a.network, b.contentType)))
    if (intent === 'draft' && left.length) {
      const ok = await confirm({
        title: 'Cuentas excluidas del borrador',
        message: `El formato "${CONTENT_TYPE_LABEL[effectiveType]}" no aplica en ${left.length === 1 ? 'esta cuenta' : 'estas cuentas'}. ¿Guardar el borrador sin ${left.length === 1 ? 'ella' : 'ellas'}?`,
        details: [
          { label: 'Formato', value: CONTENT_TYPE_LABEL[effectiveType] },
          { label: 'Quedan fuera', value: left.map((a) => a.display_name).join(', ') },
        ],
        confirmLabel: 'Guardar borrador',
      })
      if (!ok) return
    }
    if (intent === 'now' && !confirmedNow) {
      setConfirmNow(true)
      return
    }
    setConfirmNow(false)
    setMessage(null)
    setServerIssues({})
    const input: SaveInput = {
      brandId: brand.id,
      postId: initial.postId,
      caption,
      scheduledLocal: scheduledLocal || null,
      campaignId: campaignId || null,
      mediaIds,
      targets: enabledTargets.map(({ accountId, format, captionOverride }) => ({ accountId, format, captionOverride })),
      tiktok,
      collaborators: showCollaborators ? collaborators : [],
      cover: reelVideo ? cover : null,
      storyAssist: isStory ? storyAssist : null,
    }
    if (isSeparate) {
      const inputs: SaveInput[] = batches.map((batch, i) => ({
        ...input,
        postId: null,
        scheduledLocal: times[i] || null,
        mediaIds: batch.media.map((m) => m.id),
        targets: targetsFor(batch.contentType).map(({ accountId, format, captionOverride }) => ({ accountId, format, captionOverride })),
      }))
      startTransition(async () => {
        const result = await guardLostResponse(() => saveSeparatePosts(inputs, intent === 'now' ? 'schedule' : intent))
        if ('lost' in result) {
          setMessage(result.error)
          setLostResponse(true)
          return
        }
        if (result.ok) {
          if (onSaved) onSaved(result.postIds[0])
          else router.push('/calendar')
          return
        }
        setMessage(result.error)
        if (result.issues) setServerIssues(result.issues)
        if (result.savedMediaIds.length) {
          // Lo guardado sale de la tanda (un reintento no lo duplica) y lo que falta sigue desde su hora.
          setMediaIds((prev) => prev.filter((id) => !result.savedMediaIds.includes(id)))
          if (times[result.savedMediaIds.length]) setScheduledLocal(times[result.savedMediaIds.length])
        }
      })
      return
    }
    startTransition(async () => {
      const result = await guardLostResponse(() => (intent === 'now' ? publishNow(input) : savePost(input, intent)))
      if ('lost' in result) {
        setMessage(result.error)
        setLostResponse(true)
        return
      }
      if (result.ok) {
        if (onSaved) onSaved(result.postId)
        else router.push(`/posts/${result.postId}`)
        return
      }
      setMessage(result.error)
      if (result.issues) setServerIssues(result.issues)
      if (result.postId && !initial.postId) {
        if (onCreatedDraft) onCreatedDraft(result.postId)
        else router.replace(`/posts/${result.postId}/edit`)
      }
    })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-dirty={dirty && !pending ? 'true' : undefined}>
      <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_380px] lg:overflow-hidden">
        <div className="space-y-5 p-4 lg:overflow-y-auto">
          {initial.notion && <NotionPiece notion={initial.notion} />}
          <section className="space-y-2">
            <h3 className="eyebrow">Cuentas</h3>
            {publishable.length === 0 && <Notice tone="active">Esta marca no tiene cuentas de Instagram, Facebook o TikTok conectadas.</Notice>}
            <AccountPicker accounts={publishable} enabled={enabled} comingSoon={comingSoon} onToggle={toggleAccount} />
          </section>

          <section className="space-y-2">
            <h3 className="eyebrow">Archivos</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              <label
                onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
                onDrop={(e) => {
                  if (!e.dataTransfer.files.length) return
                  e.preventDefault()
                  upload(e.dataTransfer.files)
                }}
                className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-row border-2 border-dashed border-line-strong bg-bg p-4 text-center text-body text-fg-2 hover:border-pink focus-within:border-pink"
              >
                <input
                  type="file"
                  multiple
                  accept={UPLOAD_ACCEPT}
                  className="sr-only"
                  onChange={(e) => {
                    if (e.target.files?.length) upload(e.target.files)
                    e.target.value = ''
                  }}
                />
                <Upload className="size-5 text-pink" aria-hidden />
                Arrastra o elige archivos
                <span className="text-meta text-muted">JPG, PNG, MP4 o MOV · hasta 1 GB</span>
              </label>
              <button
                type="button"
                aria-expanded={showLibrary}
                onClick={() => setShowLibrary(!showLibrary)}
                className="flex flex-col items-center justify-center gap-1 rounded-row border-2 border-dashed border-line-strong bg-bg p-4 text-center text-body text-fg-2 hover:border-pink"
              >
                <Images className="size-5" aria-hidden />
                Elegir de la biblioteca
                <span className="text-meta text-muted">{items.length} archivos de {brand.name}</span>
              </button>
            </div>
            {showLibrary && (
              <ul className="grid max-h-64 grid-cols-4 gap-2 overflow-y-auto rounded-row border border-line bg-bg p-2 sm:grid-cols-6">
                {items.filter((m) => !m.failed).map((m) => {
                  const position = mediaIds.indexOf(m.id)
                  const url = previewUrl(m)
                  return (
                    <li key={m.id}>
                      <button
                        type="button"
                        onClick={() => toggleMedia(m.id)}
                        aria-pressed={position >= 0}
                        title={m.name}
                        className={cn('relative grid aspect-square w-full place-items-center overflow-hidden rounded-chip bg-line', position >= 0 && 'ring-2 ring-pink')}
                      >
                        {url ? <MediaThumb url={url} kind={m.kind} className="absolute inset-0 size-full object-cover" /> : <span className="p-1 text-meta text-muted">{m.ready ? m.name : 'Procesando…'}</span>}
                        {position >= 0 && <span className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-pink-strong text-badge text-white">{position + 1}</span>}
                        {m.kind === 'video' && <span className="absolute bottom-1 left-1 rounded-badge bg-scrim px-1.5 text-badge text-white">Video</span>}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            <MediaStrip
              media={selectedMedia}
              previewUrl={previewUrl}
              uploads={uploads}
              onRemove={toggleMedia}
              onMove={moveMedia}
              onReorder={reorderMedia}
              onDismissUpload={dismiss}
            />
            {canSeparate && (
              <div className="space-y-2 rounded-row border border-line bg-bg p-3">
                {isStorySequence ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-body font-medium text-fg">Secuencia de {selectedMedia.length} historias</span>
                      <Select inline value={storyGapMinutes} onChange={(e) => setStoryGapMinutes(Number(e.target.value))} aria-label="Separación entre historias">
                        {STORY_GAP_OPTIONS.map((g) => <option key={g.minutes} value={g.minutes}>{g.label}</option>)}
                      </Select>
                    </div>
                    <p className="text-meta text-muted">
                      Se programan en el orden exacto de arriba (puedes arrastrar los archivos para reordenar) y puedes recorrer cada slide con zonas seguras en la vista previa.
                      {scheduledLocal && <span className="mt-1 block font-mono">{times.map(shortLocal).join(' · ')}</span>}
                    </p>
                  </>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-body text-fg">¿Cómo publicarlos?</span>
                      <div className="inline-flex rounded-ctrl border border-line bg-surface p-0.5" role="radiogroup" aria-label="Cómo publicar los archivos">
                        {[{ value: false, label: 'En una sola publicación' }, { value: true, label: 'Cada uno por separado' }].map((o) => (
                          <button
                            key={o.label}
                            type="button"
                            role="radio"
                            aria-checked={separate === o.value}
                            onClick={() => setSeparate(o.value)}
                            className={cn('rounded-[6px] px-3 py-1 text-control', separate === o.value ? 'bg-line text-fg' : 'text-fg-2 hover:text-fg')}
                          >
                            {o.label}
                          </button>
                        ))}
                      </div>
                      {isSeparate && (
                        <Select inline value={gapMinutes} onChange={(e) => setGapMinutes(Number(e.target.value))} aria-label="Separación entre publicaciones">
                          {GAP_OPTIONS.map((g) => <option key={g.minutes} value={g.minutes}>{g.label}</option>)}
                        </Select>
                      )}
                    </div>
                    {isSeparate && (
                      <p className="text-meta text-muted">
                        Se crean {selectedMedia.length} publicaciones con el mismo texto: las imágenes como publicación y los videos como reel. Después puedes editar cada una. La vista previa muestra la primera.
                        {scheduledLocal && <span className="mt-1 block font-mono">{times.map(shortLocal).join(' · ')}</span>}
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="eyebrow">Tipo</h3>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap rounded-ctrl border border-line bg-bg p-0.5" role="radiogroup" aria-label="Tipo de contenido">
                {available.map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={effectiveType === t}
                    onClick={() => setType(t)}
                    className={cn('rounded-[6px] px-3 py-1 text-control', effectiveType === t ? 'bg-line text-fg' : 'text-fg-2 hover:text-fg')}
                  >
                    {CONTENT_TYPE_LABEL[t]}
                  </button>
                ))}
              </div>
              {type === null && <span className="text-meta text-muted">Sugerido según tus archivos</span>}
            </div>
          </section>

          {tiktokFormat && (
            <section className="space-y-3 rounded-row border border-line bg-bg p-3" aria-label="Opciones de TikTok">
              <h3 className="eyebrow flex items-center gap-1.5"><NetworkIcon network="tiktok" className="size-3.5" />Opciones de TikTok</h3>
              <Field label="Quién lo ve" hint="Las cuentas de empresa de TikTok solo publican videos públicos.">
                <Select value={tiktok.privacy} onChange={(e) => setTiktok((prev) => ({ ...prev, privacy: e.target.value as TikTokPrivacy }))}>
                  {(Object.keys(TIKTOK_PRIVACY_LABEL) as TikTokPrivacy[]).map((p) => <option key={p} value={p}>{TIKTOK_PRIVACY_LABEL[p]}</option>)}
                </Select>
              </Field>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {([
                  ['allowComment', 'Permitir comentarios'],
                  ...(tiktokFormat === 'video' ? [['allowDuet', 'Permitir dúo'], ['allowStitch', 'Permitir stitch']] as const : []),
                ] as const).map(([key, label]) => (
                  <label key={key} className="inline-flex items-center gap-2 text-body text-fg">
                    <input type="checkbox" className="size-4 accent-pink" checked={tiktok[key]} onChange={(e) => setTiktok((prev) => ({ ...prev, [key]: e.target.checked }))} />
                    {label}
                  </label>
                ))}
              </div>
            </section>
          )}

          {reelVideo && (
            <CoverField
              brandId={brand.id}
              video={reelVideo}
              localVideoUrl={localUrls[reelVideo.id]}
              images={items.filter((m) => m.kind === 'image')}
              value={cover}
              onChange={setCover}
              previewUrl={previewUrl}
              onUploaded={(item, localUrl) => {
                setItems((prev) => [item, ...prev.filter((m) => m.id !== item.id)])
                setLocalUrls((prev) => ({ ...prev, [item.id]: localUrl }))
              }}
            />
          )}

          {isStory && <StoryAssistField value={storyAssist} onChange={setStoryAssist} />}
          {hasInstagramStory && <StoryDmPanel brandId={brand.id} />}

          {showCollaborators && <CollaboratorsField value={collaborators} suggestions={suggestions} onChange={setCollaborators} />}

          {(campaigns?.length ?? 0) > 0 && (
            <section className="space-y-2">
              <h3 className="eyebrow">Campaña (opcional)</h3>
              <Select value={campaignId} onChange={(e) => setCampaignId(e.target.value)} aria-label="Campaña">
                <option value="">Sin campaña</option>
                {campaigns!.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </section>
          )}

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="eyebrow">Texto</h3>
              {!showAssist && (
                <Button size="sm" onClick={() => setShowAssist(true)}><Sparkles aria-hidden />Sugerir con IA</Button>
              )}
            </div>
            {showAssist && (
              <CaptionAssist
                brandId={brand.id}
                postId={initial.postId}
                text={text}
                mediaIds={batches[0].media.map((m) => m.id)}
                contentType={CONTENT_TYPE_LABEL[batches[0].contentType]}
                networks={(tabAccount ? [tabAccount.network] : networks).map((n) => NETWORK_LABEL[n])}
                notionTitle={initial.notion?.title ?? null}
                onPick={setText}
                onClose={() => setShowAssist(false)}
              />
            )}
            <div className="flex flex-wrap gap-1 border-b border-line" role="tablist" aria-label="Texto por cuenta">
              {[{ id: 'general', label: 'General', network: null as Network | null }, ...active.map((a) => ({ id: a.id, label: a.display_name, network: a.network as Network | null }))].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={currentTab === t.id}
                  onClick={() => setTab(t.id)}
                  className={cn('-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-control', currentTab === t.id ? 'border-pink text-fg' : 'border-transparent text-fg-2 hover:text-fg')}
                >
                  {t.network && <NetworkIcon network={t.network} className="size-3.5" />}
                  <span className="max-w-32 truncate">{t.label}</span>
                  {t.network && overrides[t.id]?.trim() && <span className="size-1.5 rounded-full bg-pink" aria-label="Con texto propio" />}
                </button>
              ))}
            </div>
            <Textarea
              rows={7}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={tabAccount ? 'Vacío = usa el texto general' : 'Escribe el texto de la publicación'}
            />
            <div className="flex justify-between gap-2 text-meta text-muted">
              <span>{tabAccount ? `Texto solo para ${tabAccount.display_name}.` : ''}</span>
              <span className={cn('font-mono', count > limit && 'text-danger-text')}>{count.toLocaleString('es-MX')} / {limit.toLocaleString('es-MX')}</span>
            </div>
          </section>

          {active.some((a) => (issues[a.id] ?? []).length > 0) && (
            <section className="space-y-2" aria-label="Avisos">
              {active.map((a) => {
                const list = groupIssues(issues[a.id] ?? [])
                if (!list.length) return null
                return (
                  <div key={a.id} className="space-y-1 rounded-ctrl border border-line bg-bg px-3 py-2">
                    <p className="flex items-center gap-1.5 text-control text-fg"><NetworkIcon network={a.network} className="size-3.5" />{a.display_name}</p>
                    {list.map((i) => (
                      <p key={`${i.code}-${i.message}`} className={cn('flex items-start gap-1.5 text-body', i.severity === 'error' ? 'text-danger-text' : 'text-active-text')}>
                        {i.severity === 'error' ? <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
                        <span>{i.message}{i.count > 1 && ` (${i.count} archivos)`}</span>
                      </p>
                    ))}
                  </div>
                )
              })}
            </section>
          )}
        </div>

        <aside className="border-t border-line bg-bg p-4 lg:overflow-y-auto lg:border-l lg:border-t-0" aria-label="Vista previa">
          <PreviewPanel targets={previewTargets} media={previewMedia} />
        </aside>
      </div>

      <footer className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
        <CalendarClock className="size-4 text-muted" aria-hidden />
        <Input inline type="datetime-local" value={scheduledLocal} onChange={(e) => setScheduledLocal(e.target.value)} aria-label="Fecha y hora" />
        <span className="text-meta text-muted">Hora de {brand.name} ({brand.timezone})</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {onCancel && (
            <Button
              variant="ghost"
              onClick={async () => {
                if (dirty) {
                  const ok = await confirm({
                    title: '¿Cerrar sin guardar?',
                    message: 'Se perderán los cambios que no hayas guardado en esta publicación.',
                    details: [{ label: 'Marca', value: brand.name }],
                    confirmLabel: 'Cerrar sin guardar',
                    tone: 'danger',
                  })
                  if (!ok) return
                }
                onCancel()
              }}
            >
              Cancelar
            </Button>
          )}
          <Button disabled={pending || busy} onClick={() => submit('draft')}>
            <Save aria-hidden />{isSeparate ? `Guardar ${selectedMedia.length} borradores` : 'Guardar borrador'}
          </Button>
          {!isSeparate && canPublishDirectly && (
            <Button disabled={pending || busy || hasErrors || enabledTargets.length === 0 || initial.needsApproval} title={initial.needsApproval ? NEEDS_APPROVAL_NOW : undefined} onClick={() => submit('now')}>
              <Rocket aria-hidden />Publicar ahora
            </Button>
          )}
          <Button variant="primary" disabled={pending || busy || hasErrors || enabledTargets.length === 0 || !scheduledLocal} onClick={() => submit('schedule')}>
            <Send aria-hidden />
            {pending
              ? 'Guardando…'
              : !canPublishDirectly
                ? (isSeparate ? `Enviar ${selectedMedia.length} a aprobación` : 'Enviar a aprobación')
                : isSeparate
                  ? `Programar ${selectedMedia.length} publicaciones`
                  : scheduledLocal
                    ? `Programar ${shortLocal(scheduledLocal)}`
                    : 'Programar'}
          </Button>
        </div>
        {message && <Notice className="w-full">{message}</Notice>}
        {initial.needsApproval && !isSeparate && <p className="w-full text-right text-meta text-muted">{NEEDS_APPROVAL_NOW}</p>}
        {!message && hasErrors && enabledTargets.length > 0 && <p className="w-full text-right text-meta text-muted">Corrige los avisos en rojo para poder programar.</p>}
      </footer>
      {confirmNow && (
        <PublishNowModal
          brand={{ name: brand.name, color: brand.color }}
          targets={enabledTargets.map((t) => ({
            accountId: t.accountId,
            network: t.network,
            displayName: accounts.find((a) => a.id === t.accountId)?.display_name ?? t.accountId,
            format: t.format,
          }))}
          caption={caption}
          mediaCount={selectedMedia.length}
          pending={pending}
          onClose={() => setConfirmNow(false)}
          onConfirm={() => submit('now', true)}
        />
      )}
    </div>
  )
}
