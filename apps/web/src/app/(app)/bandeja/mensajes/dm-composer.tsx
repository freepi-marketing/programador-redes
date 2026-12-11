'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, RefreshCw, Send } from 'lucide-react'
import { Button, Notice, Textarea } from '@/components/ui'
import { markDmReadAction, sendDmReplyAction, syncDmsAction } from './actions'

const LIMIT = 1000

export function DmComposer({ conversationId, windowOpen, isNew }: { conversationId: string; windowOpen: boolean; isNew: boolean }) {
  const router = useRouter()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const sending = useRef(false)
  const length = text.trim().length
  const tooLong = length > LIMIT

  function send() {
    if (sending.current || !length || tooLong || !windowOpen) return
    sending.current = true
    setError(null)
    start(async () => {
      try {
        const res = await sendDmReplyAction(conversationId, text)
        if (res.ok) {
          setText('')
          router.refresh()
        } else {
          setError(res.error)
        }
      } catch {
        setError('No se pudo enviar el mensaje. Intenta de nuevo.')
      } finally {
        sending.current = false
      }
    })
  }

  function markRead() {
    setError(null)
    start(async () => {
      const res = await markDmReadAction(conversationId)
      if (res.error) setError(res.error)
      else router.refresh()
    })
  }

  return (
    <div className="space-y-2 border-t border-line pt-3">
      {!windowOpen ? (
        <Notice tone="neutral">
          Pasaron más de 24 h desde el último mensaje de esta persona. Meta solo permite responder directo desde la app de Instagram o Meta Business Suite.
        </Notice>
      ) : (
        <div className="space-y-1.5">
          <Textarea
            rows={3}
            value={text}
            maxLength={LIMIT + 100}
            disabled={pending}
            aria-label="Mensaje directo"
            placeholder="Escribe tu respuesta (⌘/Ctrl + Enter para enviar)"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault()
                send()
              }
            }}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={tooLong ? 'text-meta text-danger-text' : 'text-meta text-muted'}>{length}/{LIMIT}</span>
            <div className="flex items-center gap-2">
              {isNew && (
                <Button size="sm" variant="ghost" disabled={pending} onClick={markRead}>
                  <Check aria-hidden />Marcar leído
                </Button>
              )}
              <Button size="sm" variant="primary" disabled={pending || !length || tooLong} onClick={send}>
                <Send aria-hidden />{pending ? 'Enviando…' : 'Enviar mensaje'}
              </Button>
            </div>
          </div>
        </div>
      )}
      {!windowOpen && isNew && (
        <Button size="sm" variant="ghost" disabled={pending} onClick={markRead}>
          <Check aria-hidden />Marcar como leído
        </Button>
      )}
      {error && <Notice>{error}</Notice>}
    </div>
  )
}

export function SyncDmsButton({ brandId, network }: { brandId: string | null; network: 'instagram' | 'facebook' | null }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [feedback, setFeedback] = useState<string | null>(null)
  return (
    <div className="flex items-center gap-2">
      {feedback && <span className="text-meta text-muted">{feedback}</span>}
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() => {
          setFeedback(null)
          start(async () => {
            const res = await syncDmsAction(brandId, network)
            if (res.errors.length && res.synced === 0) {
              setFeedback(res.errors[0]!)
            } else {
              setFeedback(res.synced > 0 ? `${res.synced} hilos sincronizados` : 'Todo al día')
              router.refresh()
            }
          })
        }}
      >
        <RefreshCw className={pending ? 'animate-spin' : ''} aria-hidden />
        {pending ? 'Sincronizando…' : 'Sincronizar'}
      </Button>
    </div>
  )
}
