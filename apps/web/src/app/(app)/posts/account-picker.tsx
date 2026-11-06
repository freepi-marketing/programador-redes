'use client'

import type { Network } from '@programador/publishers/rules'
import { NETWORK_COLOR, NetworkIcon } from '@/components/ui/network-icon'
import { NETWORK_LABEL } from '@/lib/posts/formats'
import type { AccountLite } from '@/lib/posts/queries'
import { FallbackImg } from '@/components/ui/fallback-img'
import { cn } from '@/lib/ui/cn'

/** Círculos de cuentas con la insignia de su red; activa = anillo rosa. */
export function AccountPicker({ accounts, enabled, comingSoon, onToggle }: {
  accounts: AccountLite[]
  enabled: string[]
  comingSoon: Network[]
  onToggle: (accountId: string) => void
}) {
  return (
    <div className="flex flex-wrap gap-3">
      {accounts.map((a) => {
        const on = enabled.includes(a.id)
        const needsReconnect = a.status !== 'active'
        // Una cuenta por reconectar no se puede activar, pero sí desactivar.
        const blocked = needsReconnect && !on
        return (
          <button
            key={a.id}
            type="button"
            aria-pressed={on}
            disabled={blocked}
            onClick={() => onToggle(a.id)}
            title={`${a.display_name} · ${NETWORK_LABEL[a.network]}${needsReconnect ? ' · reconectar la cuenta' : ''}`}
            className={cn('flex w-16 flex-col items-center gap-1 disabled:cursor-not-allowed', !on && 'opacity-50 hover:opacity-100')}
          >
            <span className={cn('relative grid size-11 place-items-center rounded-full', on && 'ring-2 ring-pink ring-offset-2 ring-offset-surface')}>
              <span className="grid size-full place-items-center overflow-hidden rounded-full bg-line text-group text-fg">
                <FallbackImg src={a.avatar_url} className="size-full object-cover" fallback={a.display_name.replace(/^@/, '').slice(0, 1).toUpperCase()} />
              </span>
              <span className="absolute -bottom-0.5 -right-0.5 grid size-[18px] place-items-center rounded-full text-white ring-2 ring-surface" style={{ backgroundColor: NETWORK_COLOR[a.network] }}>
                <NetworkIcon network={a.network} className="size-3" />
              </span>
              {needsReconnect && <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-danger-text ring-2 ring-surface" aria-label="Reconectar" />}
            </span>
            <span className="w-full text-center leading-tight">
              <span className="block truncate text-meta text-fg-2">{a.display_name.replace(/^@/, '')}</span>
              <span className="block text-badge text-muted">{NETWORK_LABEL[a.network]}</span>
            </span>
          </button>
        )
      })}
      {comingSoon.map((n) => (
        <span key={n} title={`${NETWORK_LABEL[n]}: pronto`} className="flex w-16 flex-col items-center gap-1 opacity-40">
          <span className="grid size-11 place-items-center rounded-full border border-dashed border-line-strong text-fg-2">
            <NetworkIcon network={n} className="size-5" />
          </span>
          <span className="text-meta text-muted">Pronto</span>
        </span>
      ))}
    </div>
  )
}
