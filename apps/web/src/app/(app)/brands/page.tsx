import Link from 'next/link'
import { ChartNoAxesColumn, MessagesSquare, Plus, UsersRound } from 'lucide-react'
import { Badge, BrandDot, ButtonLink, EmptyState, PageHeader } from '@/components/ui'
import { countNewComments } from '@/lib/comments/queries'
import { mediaStorage } from '@/lib/storage'
import { createClient } from '@/lib/supabase/server'
import { StorageUsage } from './storage-usage'

export default async function BrandsPage() {
  const supabase = await createClient()
  const [{ data: brands }, { data: usage }, newComments] = await Promise.all([
    supabase.from('brands').select('id, name, color, timezone, logo_path, social_accounts(count)').order('name'),
    supabase.rpc('media_storage_usage'),
    countNewComments(),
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
        actions={
          <>
            {/* En celular Bandeja, Estadísticas y Equipo no están en la barra inferior. */}
            <ButtonLink href="/bandeja" className="md:hidden"><MessagesSquare aria-hidden />Bandeja{newComments > 0 && ` (${newComments})`}</ButtonLink>
            <ButtonLink href="/estadisticas" className="md:hidden"><ChartNoAxesColumn aria-hidden />Estadísticas</ButtonLink>
            <ButtonLink href="/equipo" className="md:hidden"><UsersRound aria-hidden />Equipo</ButtonLink>
            <ButtonLink href="/brands/new" variant="primary"><Plus aria-hidden />Nueva marca</ButtonLink>
          </>
        }
      />
      {Boolean(brands?.length) && (
        <StorageUsage
          rows={brands!.map((b) => ({ name: b.name, color: b.color, bytes: Number(usageByBrand.get(b.id)?.bytes ?? 0), files: Number(usageByBrand.get(b.id)?.files ?? 0) }))}
        />
      )}
      {!brands?.length ? (
        <EmptyState title="Crea tu primera marca" body="Cada marca agrupa sus cuentas, archivos y publicaciones." action={<ButtonLink href="/brands/new" variant="primary">Nueva marca</ButtonLink>} />
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {brands.map((b) => {
            const count = b.social_accounts[0]?.count ?? 0
            return (
              <li key={b.id}>
                <Link href={`/brands/${b.id}`} className="flex items-center gap-3 rounded-row border border-line bg-surface px-3 py-3 hover:border-line-strong">
                  {logos.get(b.id) ? (
                    <img src={logos.get(b.id)} alt="" className="size-10 rounded-chip object-cover" />
                  ) : (
                    <span className="grid size-10 place-items-center rounded-chip bg-line"><BrandDot color={b.color} size="md" /></span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-group text-fg">{b.name}</span>
                    <span className="block text-meta text-muted">{b.timezone}</span>
                  </span>
                  <Badge tone={count ? 'info' : 'neutral'}>{count} {count === 1 ? 'cuenta' : 'cuentas'}</Badge>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
