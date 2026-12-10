'use client'

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from './button'
import { Wordmark } from './wordmark'

export interface ConfirmDetail {
  label: string
  value: string
}

export interface ConfirmOptions {
  title: string
  message: string
  details?: ConfirmDetail[]
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'primary' | 'danger'
}

export interface AlertOptions {
  title: string
  message: string
  details?: ConfirmDetail[]
  okLabel?: string
}

interface PendingDialog {
  id: number
  kind: 'confirm' | 'alert'
  title: string
  message: string
  details?: ConfirmDetail[]
  confirmLabel: string
  cancelLabel: string
  tone: 'primary' | 'danger'
  resolve: (value: boolean) => void
}

interface ConfirmContextValue {
  confirm: (opts: ConfirmOptions) => Promise<boolean>
  alert: (opts: AlertOptions) => Promise<void>
}

const ConfirmContext = createContext<ConfirmContextValue | null>(null)

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [dialog, setDialog] = useState<PendingDialog | null>(null)
  const seq = useRef(0)

  const confirm = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      seq.current += 1
      setDialog({
        id: seq.current,
        kind: 'confirm',
        title: opts.title,
        message: opts.message,
        details: opts.details,
        confirmLabel: opts.confirmLabel ?? 'Confirmar',
        cancelLabel: opts.cancelLabel ?? 'Cancelar',
        tone: opts.tone ?? 'primary',
        resolve,
      })
    })
  }, [])

  const alert = useCallback((opts: AlertOptions) => {
    return new Promise<void>((resolve) => {
      seq.current += 1
      setDialog({
        id: seq.current,
        kind: 'alert',
        title: opts.title,
        message: opts.message,
        details: opts.details,
        confirmLabel: opts.okLabel ?? 'Entendido',
        cancelLabel: 'Cerrar',
        tone: 'primary',
        resolve: () => resolve(),
      })
    })
  }, [])

  const close = useCallback((result: boolean) => {
    setDialog((current) => {
      if (current) current.resolve(result)
      return null
    })
  }, [])

  useEffect(() => {
    if (!dialog) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.repeat) close(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [dialog, close])

  return (
    <ConfirmContext.Provider value={{ confirm, alert }}>
      {children}
      {dialog && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-scrim p-4 backdrop-blur-sm">
          <div
            key={dialog.id}
            role="dialog"
            aria-modal="true"
            aria-label={dialog.title}
            className="relative w-full max-w-md overflow-hidden rounded-[22px] border border-line bg-surface shadow-modal animate-[sheet-in_0.2s_ease-out]"
            style={{
              backgroundImage:
                dialog.tone === 'danger'
                  ? 'radial-gradient(80% 55% at 50% 0%, color-mix(in srgb, var(--danger-text) 16%, transparent), transparent 72%)'
                  : 'radial-gradient(80% 55% at 50% 0%, color-mix(in srgb, var(--fl-pink) 18%, transparent), transparent 72%)',
            }}
          >
            <button
              type="button"
              onClick={() => close(false)}
              aria-label="Cerrar"
              className="absolute right-3 top-3 grid size-8 place-items-center rounded-ctrl text-fg-2 hover:bg-line/50 hover:text-fg"
            >
              <X className="size-4" aria-hidden />
            </button>

            <div className="space-y-4 p-5">
              <div className="flex flex-col items-center text-center">
                <Wordmark />
                <h2 className="mt-1 text-section text-fg">{dialog.title}</h2>
                <p className="mt-1 text-body text-fg-2">{dialog.message}</p>
              </div>

              {dialog.details && dialog.details.length > 0 && (
                <dl className="space-y-2 rounded-row border border-line bg-bg/70 p-3.5 text-meta">
                  {dialog.details.map((d, i) => (
                    <div key={i} className="flex items-start justify-between gap-3">
                      <dt className="eyebrow shrink-0 pt-0.5">{d.label}</dt>
                      <dd className="min-w-0 text-right font-medium text-fg break-words">{d.value}</dd>
                    </div>
                  ))}
                </dl>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                {dialog.kind === 'confirm' && (
                  <Button variant="ghost" onClick={() => close(false)}>{dialog.cancelLabel}</Button>
                )}
                <Button variant={dialog.tone === 'danger' ? 'danger' : 'primary'} autoFocus onClick={() => close(true)}>
                  {dialog.confirmLabel}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  )
}

export function useConfirm(): ConfirmContextValue {
  const ctx = useContext(ConfirmContext)
  if (!ctx) {
    return {
      confirm: async (opts) => window.confirm(`${opts.title}\n\n${opts.message}`),
      alert: async (opts) => { window.alert(`${opts.title}\n\n${opts.message}`) },
    }
  }
  return ctx
}
