'use client'

import { useState, useTransition } from 'react'
import { Trash2 } from 'lucide-react'
import { Badge, Button, ListRow, useConfirm } from '@/components/ui'
import { accountState, timeAgo } from '@/lib/planning/results'
import { removeAdAccount } from './ad-account-actions'

export interface AdAccountView {
  id: string
  name: string
  externalId: string
  currency: string
  status: string
  tokenExpiresAt: string | null
  lastSyncedAt: string | null
  lastError: string | null
}

export function AdAccountsList({ brandId, accounts, nowIso }: { brandId: string; accounts: AdAccountView[]; nowIso: string }) {
  const { confirm } = useConfirm()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const now = new Date(nowIso)
  return (
    <div className="space-y-2">
      {error && <p className="text-meta text-danger-text">{error}</p>}
      <ul className="space-y-2">
        {accounts.map((a) => {
          const state = accountState({ status: a.status, tokenExpiresAt: a.tokenExpiresAt }, now)
          return (
            <li key={a.id}>
              <ListRow
                className="rounded-[18px] bg-surface-2"
                thumb={<span className="font-mono text-badge text-muted">{a.currency}</span>}
                title={a.name}
                meta={<><span className="font-mono">{a.externalId}</span><span>· {timeAgo(a.lastSyncedAt, now)}</span>{a.lastError && <span className="text-danger-text">· {a.lastError}</span>}</>}
                aside={
                  <>
                    <Badge tone={state.tone}>{state.label}</Badge>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={pending}
                      onClick={async () => {
                        const ok = await confirm({
                          title: '¿Quitar cuenta publicitaria?',
                          message: 'Los anuncios ligados se quedarán sin cuenta publicitaria asociada.',
                          details: [
                            { label: 'Cuenta', value: a.name },
                            { label: 'ID', value: a.externalId },
                          ],
                          confirmLabel: 'Quitar cuenta',
                          tone: 'danger',
                        })
                        if (ok) start(async () => setError((await removeAdAccount(brandId, a.id)).error ?? null))
                      }}
                    >
                      <Trash2 aria-hidden /><span className="sr-only sm:not-sr-only">Quitar</span>
                    </Button>
                  </>
                }
              />
            </li>
          )
        })}
      </ul>
    </div>
  )
}
