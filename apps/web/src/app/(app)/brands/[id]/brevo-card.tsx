'use client'

import { useActionState, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Mail, RefreshCw, Unplug } from 'lucide-react'
import { Badge, Button, Card, Field, Input, Notice, useConfirm } from '@/components/ui'
import type { BrevoAccountRow } from '@/lib/brevo/service'
import { disconnectBrevoAction, saveBrevoKeyAction, syncBrevoAction, type BrevoFormState } from './brevo-actions'

export function BrevoCard({ brandId, brandName, account, isAdmin }: {
  brandId: string
  brandName: string
  account: BrevoAccountRow | null
  isAdmin: boolean
}) {
  const router = useRouter()
  const { confirm } = useConfirm()
  const [state, action, saving] = useActionState<BrevoFormState, FormData>(saveBrevoKeyAction.bind(null, brandId), {})
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<string | null>(null)
  const [showKeyForm, setShowKeyForm] = useState(!account)

  return (
    <Card className="space-y-4 rounded-[22px] p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-display flex items-center gap-2 text-[14px] font-semibold text-fg">
            <Mail className="size-4 text-primary-text" aria-hidden />
            Email marketing (Brevo)
          </p>
          <p className="text-meta text-muted">
            Campañas de email, métricas reales sin Apple MPP y resumen diario a las 9:00 am en Telegram.
          </p>
        </div>
        {account && (
          <Badge tone={account.status === 'active' ? 'success' : 'danger'}>
            {account.status === 'active' ? 'Conectada' : 'Reconectar'}
          </Badge>
        )}
      </div>

      {account && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-row border border-line bg-surface-2 px-3.5 py-2.5 text-body">
          <div className="min-w-0 space-y-0.5">
            <p className="font-medium text-fg">{account.account_name}</p>
            <p className="text-meta text-muted">
              {[
                account.account_email,
                account.total_contacts !== null ? `${new Intl.NumberFormat('es-MX').format(account.total_contacts)} contactos` : null,
                account.last_synced_at ? `sincronizada ${new Date(account.last_synced_at).toLocaleString('es-MX')}` : null,
              ].filter(Boolean).join(' · ')}
            </p>
            {account.last_error && <p className="text-meta text-danger-text">{account.last_error}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() => {
                setMsg(null)
                start(async () => {
                  const res = await syncBrevoAction(brandId)
                  setMsg(res.ok ? `Sincronizadas ${res.count} campañas.` : res.error)
                  router.refresh()
                })
              }}
            >
              <RefreshCw className={pending ? 'animate-spin' : ''} aria-hidden />Sincronizar
            </Button>
            {isAdmin && (
              <>
                <Button size="sm" variant="ghost" onClick={() => setShowKeyForm((v) => !v)}>
                  Cambiar API Key
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-muted hover:text-danger-text"
                  disabled={pending}
                  onClick={async () => {
                    const ok = await confirm({
                      title: '¿Desconectar Brevo?',
                      message: 'Se borrará la API Key de esta marca y su histórico sincronizado de campañas.',
                      details: [
                        { label: 'Marca', value: brandName },
                        { label: 'Cuenta', value: account.account_name },
                      ],
                      confirmLabel: 'Desconectar Brevo',
                      tone: 'danger',
                    })
                    if (!ok) return
                    start(async () => {
                      const res = await disconnectBrevoAction(brandId)
                      if (res.error) setMsg(res.error)
                      else {
                        setShowKeyForm(true)
                        router.refresh()
                      }
                    })
                  }}
                >
                  <Unplug aria-hidden />Desconectar
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      {isAdmin && showKeyForm && (
        <form action={action} className="flex flex-col gap-3">
          <Field label="API Key v3 de Brevo" hint="En Brevo → SMTP & API → API Keys (empieza con xkeysib-).">
            <Input name="api_key" type="password" required placeholder="xkeysib-…" autoComplete="off" />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" variant="primary" size="md" disabled={saving}>
              {saving ? 'Validando…' : account ? 'Actualizar llave' : 'Conectar Brevo'}
            </Button>
          </div>
          {state.error && <Notice>{state.error}</Notice>}
          {state.saved && <Notice tone="success">Cuenta de Brevo conectada y sincronizada.</Notice>}
        </form>
      )}
      {msg && <Notice tone="info">{msg}</Notice>}
    </Card>
  )
}
