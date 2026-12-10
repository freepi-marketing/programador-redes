'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Reply, Send } from 'lucide-react'
import { Button, Notice, Textarea, useConfirm } from '@/components/ui'
import { markCommentRead, sendCommentReply } from './actions'

/** Responder y marcar como leído. Nada sale sin el clic de una persona. */
export function CommentActions({ commentId, isNew, answered, limit }: { commentId: string; isNew: boolean; answered: boolean; limit: number }) {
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
  const tooLong = length > limit

  async function send() {
    if (sending.current || !length || tooLong) return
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

  return (
    <div className="mt-1.5 space-y-2">
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="ghost" onClick={() => setOpen(!open)} aria-expanded={open}><Reply aria-hidden />{again ? 'Responder otra vez' : 'Responder'}</Button>
        {isNew && <Button size="sm" variant="ghost" disabled={pending} onClick={markRead}><Check aria-hidden />Marcar como leído</Button>}
      </div>
      {open && (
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
