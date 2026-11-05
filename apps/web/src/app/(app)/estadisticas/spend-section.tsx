import { Badge, BrandDot, Card } from '@/components/ui'
import { timeAgo } from '@/lib/planning/results'
import { exactMoney, type AccountSpend, type CampaignSpend } from '@/lib/planning/spend'
import { cn } from '@/lib/ui/cn'
import { CapControl } from './cap-control'

type Brand = { id: string; name: string; color: string }

function CampaignRow({ account, campaign }: { account: AccountSpend; campaign: CampaignSpend }) {
  const { currency } = account
  const over = (campaign.share ?? 0) >= 100
  return (
    <li className="space-y-1.5 py-2.5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <p className="break-words text-body text-fg">{campaign.name}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-meta text-muted">
            <Badge size="xs" tone={campaign.running ? 'success' : 'neutral'}>{campaign.statusLabel}</Badge>
            <span>Hoy {exactMoney(campaign.today, currency)} · Mes {exactMoney(campaign.month, currency)}</span>
          </p>
        </div>
        <CapControl account={account.externalId} campaign={campaign.id} campaignName={campaign.name} cap={campaign.cap} currency={currency} />
      </div>
      {campaign.cap !== null && (
        <div className="space-y-1">
          <div className="h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-label={`Gasto del mes contra el tope de ${campaign.name}`} aria-valuenow={Math.min(100, campaign.share ?? 0)} aria-valuemin={0} aria-valuemax={100}>
            <div className={cn('h-full', over ? 'bg-danger-text' : 'bg-pink')} style={{ width: `${Math.min(100, campaign.share ?? 0)}%` }} />
          </div>
          <p className={cn('font-mono text-meta', over ? 'text-danger-text' : 'text-muted')}>{campaign.share}% de {exactMoney(campaign.cap, currency)} del mes</p>
        </div>
      )}
    </li>
  )
}

export function SpendSection({ accounts, brands, now }: { accounts: AccountSpend[]; brands: Brand[]; now: Date }) {
  if (!accounts.length) return null
  return (
    <section className="space-y-2" aria-labelledby="ads-spend">
      <div className="px-1">
        <h2 id="ads-spend" className="eyebrow">Gasto en Meta</h2>
        <p className="mt-0.5 text-meta text-muted">Cifras estimadas: Meta puede ajustarlas unos 2 días. Los topes solo sirven para avisar; aquí nada se pausa.</p>
      </div>
      <ul className="space-y-2">
        {accounts.map((a) => (
          <li key={a.externalId}>
            <Card className="space-y-2.5 px-3 py-2.5">
              <div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="break-words text-body text-fg">{a.name}</p>
                  <Badge size="xs" tone={a.healthy ? 'success' : 'danger'}>{a.statusLabel}</Badge>
                </div>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-meta text-muted">
                  {a.brandIds.flatMap((id) => brands.find((b) => b.id === id) ?? []).map((b) => <span key={b.id} className="inline-flex items-center gap-1"><BrandDot color={b.color} />{b.name}</span>)}
                  <span>{timeAgo(a.syncedAt, now, a.error !== null)}</span>
                </p>
                {a.statusMeaning && <p className="mt-0.5 text-meta text-danger-text">{a.statusMeaning}</p>}
                {a.error && <p className="mt-0.5 break-words text-meta text-danger-text">{a.error}</p>}
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2 border-t border-line pt-2 sm:grid-cols-4">
                {([['Hoy', a.today], ['7 días', a.week], ['Este mes', a.month], ['Por pagar', a.balance]] as const).map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="truncate text-meta text-muted">{label}</dt>
                    <dd className="font-mono text-group tabular-nums text-fg">{exactMoney(value, a.currency)}</dd>
                  </div>
                ))}
              </dl>
              {a.campaigns.length > 0 && <ul className="divide-y divide-line border-t border-line pt-2.5">{a.campaigns.map((c) => <CampaignRow key={c.id} account={a} campaign={c} />)}</ul>}
              {a.scanError && <p className="break-words border-t border-line pt-2 text-meta text-danger-text">Anuncios: {a.scanError}</p>}
              {(a.adsNoAccount > 0 || a.adsNoId > 0) && (
                <p className="border-t border-line pt-2 text-meta text-muted">
                  Comentarios no leídos: {[a.adsNoAccount > 0 && `${a.adsNoAccount} ${a.adsNoAccount === 1 ? 'anuncio' : 'anuncios'} sin cuenta conectada`, a.adsNoId > 0 && `${a.adsNoId} sin publicación que leer (historias o dinámicos)`].filter(Boolean).join(' · ')}.
                </p>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </section>
  )
}
