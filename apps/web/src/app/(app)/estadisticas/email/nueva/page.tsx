import { ButtonLink, EmptyState, PageHeader } from '@/components/ui'
import { requireRole } from '@/lib/auth/server-role'
import { loadBrevoOptions } from '@/lib/brevo/service'
import { loadBrands } from '@/lib/posts/queries'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'
import { EmailComposer, type BrandWithBrevo } from './composer'

export default async function NuevaCampanaEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ marca?: string }>
}) {
  await requireRole(['admin', 'community'])
  const { marca } = await searchParams
  const [brands, supabase] = await Promise.all([loadBrands(), createClient()])
  const { data: accounts } = await supabase
    .from('brevo_accounts')
    .select('brand_id, account_name, status')
    .eq('status', 'active')

  const brandById = new Map(brands.map((b) => [b.id, b]))
  const connected: BrandWithBrevo[] = (accounts ?? [])
    .map((a) => {
      const b = brandById.get(a.brand_id)
      if (!b) return null
      return { id: b.id, name: b.name, color: b.color, timezone: b.timezone, accountName: a.account_name }
    })
    .filter((x): x is BrandWithBrevo => x !== null)

  if (connected.length === 0) {
    return (
      <div className="space-y-5">
        <PageHeader back={{ href: '/estadisticas/email', label: 'Email (Brevo)' }} title="Nueva campaña de email" />
        <EmptyState
          title="Conecta Brevo primero"
          body="Necesitas al menos una cuenta activa de Brevo en una marca para crear o programar campañas."
          action={<ButtonLink href="/brands">Ir a Marcas</ButtonLink>}
        />
      </div>
    )
  }

  const initialBrand = connected.find((b) => b.id === marca) ?? connected[0]!
  const opts = await loadBrevoOptions(createService(), initialBrand.id)

  return (
    <div className="space-y-5">
      <PageHeader
        back={{ href: '/estadisticas/email', label: 'Email (Brevo)' }}
        title="Nueva campaña de email"
        subtitle="Guarda como borrador en Brevo o prográmala con vista previa en vivo"
      />
      <EmailComposer
        brands={connected}
        initialBrandId={initialBrand.id}
        initialSenders={opts.ok ? opts.senders : []}
        initialLists={opts.ok ? opts.lists : []}
        initialError={opts.ok ? null : opts.error}
      />
    </div>
  )
}
