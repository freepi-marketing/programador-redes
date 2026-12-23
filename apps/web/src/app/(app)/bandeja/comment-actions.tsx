'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, EyeOff, Reply, Send, Sparkles, Trash2 } from 'lucide-react'
import { Button, Notice, Select, Textarea, useConfirm } from '@/components/ui'
import { deleteComment, hideComment, markCommentRead, sendCommentReply, triggerCommentRule } from './actions'

export interface AutomationRuleOption {
  id: string
  name: string
  hasReply: boolean
  hasDm: boolean
  enabled: boolean
}

function ruleDeliveryLabel(r: AutomationRuleOption): string {
  if (r.hasReply && r.hasDm) return 'Respuesta + DM'
  if (r.hasDm) return 'Solo DM'
  return 'Respuesta pública'
}

interface Props {
  commentId: string
  isOwn: boolean
  isNew: boolean
  answered: boolean
  canReply: boolean
  canModerate: boolean
  canAutomate: boolean
  limit: number | null
  author: string
  networkLabel: string
  commentText: string
  rules: AutomationRuleOption[]
}

/** Responder, enviar automatización, marcar como leído y moderar (ocultar / eliminar en Meta). */
export function CommentActions({
  commentId,
  isOwn,
  isNew,
  answered,
  canReply,
  canModerate,
  canAutomate,
  limit,
  author,
  networkLabel,
  commentText,
  rules,
}: Props) {
  const router = useRouter()
  const { confirm } = useConfirm()
  const [open, setOpen] = useState(false)
  const [autoOpen, setAutoOpen] = useState(false)
  const [selectedRuleId, setSelectedRuleId] = useState(rules[0]?.id ?? '')
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [verify, setVerify] = useState(false)
  // Otra pestaña pudo responder aunque esta no lo muestre: el servidor avisa y aquí se confirma.
  const [again, setAgain] = useState(answered)
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, start] = useTransition()
  // El estado tarda un render: la referencia frena un doble clic antes de que se deshabilite el botón.
  const sending = useRef(false)

  const length = text.trim().length
  const tooLong = limit !== null && length > limit
  const trimmedComment = commentText.trim()
  const snippet = trimmedComment.length > 100 ? `${trimmedComment.slice(0, 100)}…` : trimmedComment || 'Sin texto'
  const selectedRule = rules.find((r) => r.id === selectedRuleId) ?? rules[0] ?? null

  async function send() {
    if (sending.current || !length || tooLong || !limit) return
    if (again) {
      const ok = await confirm({
        title: '¿Publicar otra respuesta?',
        message: 'Este comentario ya tiene una respuesta previa.',
        details: [{ label: 'Texto', value: text.trim().slice(0, 100) }],
        confirmLabel: 'Enviar otra respuesta',
      })
      if (!ok) return
    }
    sending.current = true
    setError(null)
    setNotice(null)
    start(async () => {
      try {
        const result = await sendCommentReply(commentId, text, again)
        if (result.ok) {
          setText('')
          setOpen(false)
          setVerify(false)
          if (result.warning) setNotice(result.warning)
          router.refresh()
        } else {
          setError(result.error)
          setVerify(Boolean(result.verify))
          if (result.alreadyAnswered) setAgain(true)
        }
      } catch {
        // Si la acción misma no responde, tampoco se sabe si salió.
        setError('No sabemos si la respuesta salió. Revisa la publicación en la red antes de volver a intentar.')
        setVerify(true)
      } finally {
        sending.current = false
      }
    })
  }

  async function onSendAutomation() {
    if (sending.current || !selectedRule) return
    const ok = await confirm({
      title: '¿Enviar esta automatización?',
      message: 'Se encolará para salir en unos segundos en la red.',
      details: [
        { label: 'Regla', value: selectedRule.name },
        { label: 'Qué enviará', value: ruleDeliveryLabel(selectedRule) },
        { label: 'Para', value: `${author} (${networkLabel})` },
        { label: 'Comentario', value: snippet },
      ],
      confirmLabel: 'Enviar automatización',
      tone: 'primary',
    })
    if (!ok) return
    sending.current = true
    setError(null)
    setNotice(null)
    start(async () => {
      try {
        const result = await triggerCommentRule(commentId, selectedRule.id)
        if (result.ok) {
          setAutoOpen(false)
          setNotice(result.warning ?? `Automatización "${selectedRule.name}" encolada. Saldrá en unos segundos.`)
          router.refresh()
        } else {
          setError(result.error)
        }
      } catch {
        setError('No se pudo encolar la automatización. Intenta de nuevo.')
      } finally {
        sending.current = false
      }
    })
  }

  function markRead() {
    setError(null)
    start(async () => {
      const result = await markCommentRead(commentId)
      if (result.error) setError(result.error)
      else router.refresh()
    })
  }

  async function onHide() {
    if (sending.current) return
    const ok = await confirm({
      title: '¿Ocultar este comentario?',
      message: 'Dejará de verse para el público en la publicación, aunque su autor seguirá viéndolo.',
      details: [
        { label: 'Autor', value: author },
        { label: 'Red', value: networkLabel },
        { label: 'Comentario', value: snippet },
      ],
      confirmLabel: 'Ocultar comentario',
      tone: 'primary',
    })
    if (!ok) return
    sending.current = true
    setError(null)
    setNotice(null)
    start(async () => {
      try {
        const result = await hideComment(commentId)
        if (result.ok) {
          setNotice('Comentario oculto en la publicación.')
          router.refresh()
        } else {
          setError(result.error)
        }
      } catch {
        setError('No se pudo ocultar el comentario. Intenta de nuevo.')
      } finally {
        sending.current = false
      }
    })
  }

  async function onDelete() {
    if (sending.current) return
    const ok = await confirm({
      title: isOwn ? '¿Eliminar esta respuesta de la marca?' : '¿Eliminar este comentario?',
      message: 'Se borrará permanentemente de la publicación en la red y de la bandeja. Esta acción no se puede deshacer.',
      details: [
        { label: 'Autor', value: author },
        { label: 'Red', value: networkLabel },
        { label: 'Comentario', value: snippet },
      ],
      confirmLabel: 'Eliminar comentario',
      tone: 'danger',
    })
    if (!ok) return
    sending.current = true
    setError(null)
    setNotice(null)
    start(async () => {
      try {
        const result = await deleteComment(commentId)
        if (result.ok) {
          router.refresh()
        } else {
          setError(result.error)
        }
      } catch {
        setError('No se pudo eliminar el comentario. Intenta de nuevo.')
      } finally {
        sending.current = false
      }
    })
  }

  return (
    <div className="mt-1.5 space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {canReply && limit !== null && (
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => {
              setOpen(!open)
              if (!open) setAutoOpen(false)
            }}
            aria-expanded={open}
          >
            <Reply aria-hidden />{again ? 'Responder otra vez' : 'Responder'}
          </Button>
        )}
        {canAutomate && rules.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => {
              setAutoOpen(!autoOpen)
              if (!autoOpen) setOpen(false)
            }}
            aria-expanded={autoOpen}
          >
            <Sparkles aria-hidden />Automatización
          </Button>
        )}
        {!isOwn && isNew && (
          <Button size="sm" variant="ghost" disabled={pending} onClick={markRead}>
            <Check aria-hidden />Leído
          </Button>
        )}
        {canModerate && !isOwn && (
          <Button size="sm" variant="ghost" disabled={pending} onClick={onHide}>
            <EyeOff aria-hidden />Ocultar
          </Button>
        )}
        {canModerate && (
          <Button size="sm" variant="ghost" disabled={pending} onClick={onDelete} className="hover:text-danger-text">
            <Trash2 aria-hidden />Eliminar
          </Button>
        )}
      </div>
      {open && limit !== null && (
        <div className="space-y-1.5">
          <Textarea
            rows={3}
            value={text}
            maxLength={limit + 200}
            disabled={pending}
            aria-label="Respuesta"
            placeholder="Escribe la respuesta (⌘/Ctrl + Enter para enviar)"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault()
                send()
              }
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <span className={tooLong ? 'text-meta text-danger-text' : 'text-meta text-muted'}>{length}/{limit}</span>
            <Button size="sm" variant="primary" disabled={pending || !length || tooLong} onClick={send}>
              <Send aria-hidden />{pending ? 'Enviando…' : verify ? 'Ya revisé, enviar de nuevo' : again ? 'Responder otra vez' : 'Enviar respuesta'}
            </Button>
          </div>
        </div>
      )}
      {autoOpen && rules.length > 0 && (
        <div className="flex flex-col gap-2">
          <Select
            aria-label="Seleccionar automatización"
            value={selectedRule?.id ?? ''}
            disabled={pending}
            onChange={(e) => setSelectedRuleId(e.target.value)}
            className="w-full"
          >
            {rules.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({ruleDeliveryLabel(r)}){r.enabled ? '' : ' · pausada'}
              </option>
            ))}
          </Select>
          <div className="flex justify-end">
            <Button size="sm" variant="primary" disabled={pending || !selectedRule} onClick={onSendAutomation}>
              <Send aria-hidden />{pending ? 'Encolando…' : 'Enviar automatización'}
            </Button>
          </div>
        </div>
      )}
      {error && <Notice>{error}</Notice>}
      {notice && <Notice tone="info">{notice}</Notice>}
    </div>
  )
}
