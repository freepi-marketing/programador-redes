import { notFound } from 'next/navigation'
import { Images, Link2, Plus } from 'lucide-react'
import { Badge, BrandDot, ButtonLink, buttonClass, Card, EmptyState, ListRow, Notice, PageHeader } from '@/components/ui'
import { mediaStorage } from '@/lib/storage'
import { createClient } from '@/lib/supabase/server'
import { BrandForm } from '../brand-form'
import { LogoUploader } from '../logo-uploader'
import { updateBrand } from '../actions'

const NETWORK_LABEL = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube' } as const
const STATUS_LABEL = { active: 'Conectada', needs_reconnect: 'Reconectar', disabled: 'Deshabilitada' } as const

export default async function BrandPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ connected?: string; error?: string }>
}) {
  const { id } = await params
  const { connected, error } = await searchParams
  const supabase = await createClient()
  const { data: brand } = await supabase.from('brands').select('id, name, color, timezone, logo_path').eq('id', id).maybeSingle()
  if (!brand) notFound()
  const logoUrl = brand.logo_path ? await mediaStorage().presignGet(brand.logo_path) : null
  const { data: accounts } = await supabase
    .from('social_accounts')
    .select('id, network, display_name, avatar_url, status')
    .eq('brand_id', id)
    .order('network')

  // Enlace normal (no Link): es una ruta de API que inicia el OAuth y no debe precargarse.
  const connectMeta = (
    <a href={`/api/oauth/meta/start?brandId=${id}`} className={buttonClass('secondary')}>
      <Link2 aria-hidden />Conectar Facebook / Instagram
    </a>
  )

  return (
    <div className="space-y-8">
      <PageHeader
        back={{ href: '/brands', label: 'Marcas' }}
        title={<><BrandDot color={brand.color} size="md" />{brand.name}</>}
        subtitle={brand.timezone}
        actions={
          <>
            <ButtonLink href={`/brands/${id}/media`}><Images aria-hidden />Biblioteca de medios</ButtonLink>
            <ButtonLink href={`/brands/${id}/posts/new`} variant="primary"><Plus aria-hidden />Nueva publicación</ButtonLink>
          </>
        }
      />

      {connected && <Notice tone="success">Se conectaron {connected} cuenta(s).</Notice>}
      {error === 'meta' && <Notice>No se pudo conectar con Meta. Intenta de nuevo.</Notice>}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-section text-fg">Cuentas conectadas</h2>
          {accounts?.length ? connectMeta : null}
        </div>
        {accounts?.length ? (
          <ul className="space-y-2">
            {accounts.map((a) => (
              <li key={a.id}>
                <ListRow
                  thumb={a.avatar_url ? <img src={a.avatar_url} alt="" className="size-full object-cover" /> : <span className="text-group text-muted">{a.display_name.slice(0, 1)}</span>}
                  title={a.display_name}
                  meta={NETWORK_LABEL[a.network]}
                  aside={<Badge tone={a.status === 'active' ? 'success' : 'danger'}>{STATUS_LABEL[a.status]}</Badge>}
                />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="Conecta las redes de esta marca" body="Con una sola conexión eliges las páginas de Facebook y cuentas de Instagram." action={connectMeta} />
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-section text-fg">Datos de la marca</h2>
        <Card className="max-w-md space-y-5 p-4">
          <LogoUploader brandId={id} logoUrl={logoUrl} />
          <BrandForm
            action={updateBrand.bind(null, id)}
            defaults={{ name: brand.name, color: brand.color, timezone: brand.timezone }}
            submitLabel="Guardar cambios"
          />
        </Card>
      </section>
    </div>
  )
}
