'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, EyeOff, Reply, Send, Trash2 } from 'lucide-react'
import { Button, Notice, Textarea, useConfirm } from '@/components/ui'
import { deleteComment, hideComment, markCommentRead, sendCommentReply } from './actions'

interface Props {
  commentId: string
  isOwn: boolean
  isNew: boolean
  answered: boolean
  canReply: boolean
  canModerate: boolean
  limit: number | null
  author: string
  networkLabel: string
  commentText: string
}

/** Responder, marcar como leído y moderar (ocultar / eliminar en Meta). Nada sale sin el clic de una persona. */
export function CommentActions({
  commentId,
  isOwn,
  isNew,
  answered,
  canReply,
  canModerate,
  limit,
  author,
  networkLabel,
  commentText,
}: Props) {
  const router = useRouter()
  const { confirm } = useConfirm()
  const [open, setOpen] = useState(false)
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
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setOpen(!open)} aria-expanded={open}>
            <Reply aria-hidden />{again ? 'Responder otra vez' : 'Responder'}
          </Button>
        )}
        {!isOwn && isNew && (
          <Button size="sm" variant="ghost" disabled={pending} onClick={markRead}>
            <Check aria-hidden />Marcar como leído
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
      {error && <Notice>{error}</Notice>}
      {notice && <Notice tone="info">{notice}</Notice>}
    </div>
  )
}
