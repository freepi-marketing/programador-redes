import Link from 'next/link'
import { ChevronRight, Plus } from 'lucide-react'
import { Badge, ButtonLink, Card, EmptyState, PageHeader } from '@/components/ui'
import { NetworkIcon } from '@/components/ui/network-icon'
import { mediaStorage } from '@/lib/storage'
import { createClient } from '@/lib/supabase/server'
import { cn } from '@/lib/ui/cn'
import { StorageUsage } from './storage-usage'

const ZONES: Record<string, string> = {
  'America/Mexico_City': 'Hora del centro de México', 'America/Monterrey': 'Hora de Monterrey', 'America/Cancun': 'Hora de Cancún',
  'America/Tijuana': 'Hora de Tijuana', 'America/Bogota': 'Hora de Bogotá', 'Europe/Madrid': 'Hora de Madrid',
}
/** Zona en palabras; si no la conocemos, la ciudad del identificador. */
const zoneLabel = (tz: string) => ZONES[tz] ?? `Hora de ${(tz.split('/').pop() ?? tz).replace(/_/g, ' ')}`

export default async function BrandsPage() {
  const supabase = await createClient()
  const [{ data: brands }, { data: usage }] = await Promise.all([
    supabase.from('brands').select('id, name, color, timezone, logo_path, social_accounts(id, network, status, display_name)').order('name'),
    supabase.rpc('media_storage_usage'),
  ])
  const usageByBrand = new Map((usage ?? []).map((u) => [u.brand_id, u]))
  const storage = mediaStorage()
  const logos = new Map<string, string>()
  for (const b of brands ?? []) {
    if (b.logo_path) logos.set(b.id, await storage.presignGet(b.logo_path))
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Marcas"
        subtitle={`${brands?.length ?? 0} marcas`}
        actions={<ButtonLink href="/brands/new" variant="primary"><Plus aria-hidden />Nueva marca</ButtonLink>}
      />
      {Boolean(brands?.length) && (
        <StorageUsage
          rows={brands!.map((b) => ({ name: b.name, color: b.color, bytes: Number(usageByBrand.get(b.id)?.bytes ?? 0), files: Number(usageByBrand.get(b.id)?.files ?? 0) }))}
        />
      )}
      {!brands?.length ? (
        <EmptyState title="Crea tu primera marca" body="Cada marca agrupa sus cuentas, archivos y publicaciones." action={<ButtonLink href="/brands/new" variant="primary">Nueva marca</ButtonLink>} />
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-line">
            {brands.map((b) => {
              const accounts = [...b.social_accounts].sort((x, y) => x.network.localeCompare(y.network))
              const broken = accounts.filter((a) => a.status !== 'active').length
              return (
                <li key={b.id}>
                  <Link href={`/brands/${b.id}`} className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-line/30">
                    {logos.get(b.id) ? (
                      <img src={logos.get(b.id)} alt="" className="size-10 shrink-0 rounded-chip object-cover" />
                    ) : (
                      <span className="grid size-10 shrink-0 place-items-center rounded-chip text-section" style={{ backgroundColor: `${b.color}26`, color: b.color }}>{b.name.slice(0, 1).toUpperCase()}</span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-group text-fg">{b.name}</span>
                      <span className="block text-meta text-muted">{zoneLabel(b.timezone)}</span>
                    </span>
                    <span className="hidden items-center gap-1 sm:flex">
                      {accounts.map((a) => (
                        <span key={a.id} title={`${a.display_name}${a.status === 'active' ? '' : ' · reconectar'}`} className={cn('relative grid size-7 place-items-center rounded-full bg-line text-fg-2', a.status !== 'active' && 'text-danger-text ring-1 ring-danger-text/50')}>
                          <NetworkIcon network={a.network} className="size-3.5" />
                        </span>
                      ))}
                    </span>
                    {broken > 0 ? (
                      <Badge tone="danger">{broken === 1 ? '1 por reconectar' : `${broken} por reconectar`}</Badge>
                    ) : accounts.length === 0 ? (
                      <Badge tone="active">Sin cuentas</Badge>
                    ) : (
                      <Badge tone="success" className="sm:hidden">{accounts.length} {accounts.length === 1 ? 'cuenta' : 'cuentas'}</Badge>
                    )}
                    <ChevronRight className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </Link>
                </li>
              )
            })}
          </ul>
        </Card>
      )}
    </div>
  )
}
