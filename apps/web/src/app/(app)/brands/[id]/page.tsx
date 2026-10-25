import Link from 'next/link'
import { notFound } from 'next/navigation'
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

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-3">
        <span className="h-5 w-5 rounded-full" style={{ backgroundColor: brand.color }} />
        <h1 className="text-xl font-semibold">{brand.name}</h1>
        <Link href={`/brands/${id}/media`} className="ml-auto rounded-md border px-3 py-2 text-sm">Biblioteca de medios</Link>
        <Link href={`/brands/${id}/posts/new`} className="rounded-md bg-black px-3 py-2 text-sm text-white">Nueva publicación</Link>
      </div>

      {connected && <p className="rounded-md bg-green-50 p-3 text-sm text-green-800">Se conectaron {connected} cuenta(s).</p>}
      {error === 'meta' && <p className="rounded-md bg-red-50 p-3 text-sm text-red-700">No se pudo conectar con Meta. Intenta de nuevo.</p>}

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-medium">Cuentas conectadas</h2>
          <a href={`/api/oauth/meta/start?brandId=${id}`} className="rounded-md bg-[#1877F2] px-3 py-2 text-sm text-white">
            Conectar Facebook / Instagram
          </a>
        </div>
        {accounts?.length ? (
          <ul className="divide-y rounded-lg border">
            {accounts.map((a) => (
              <li key={a.id} className="flex items-center gap-3 p-3">
                {a.avatar_url ? <img src={a.avatar_url} alt="" className="h-8 w-8 rounded-full" /> : <span className="h-8 w-8 rounded-full bg-gray-200" />}
                <span className="flex-1">{a.display_name}</span>
                <span className="text-sm text-gray-500">{NETWORK_LABEL[a.network]}</span>
                <span className={a.status === 'active' ? 'text-sm text-green-700' : 'text-sm text-red-600'}>{STATUS_LABEL[a.status]}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-500">Todavía no hay cuentas conectadas.</p>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-medium">Datos de la marca</h2>
        <LogoUploader brandId={id} logoUrl={logoUrl} />
        <BrandForm
          action={updateBrand.bind(null, id)}
          defaults={{ name: brand.name, color: brand.color, timezone: brand.timezone }}
          submitLabel="Guardar cambios"
        />
      </section>
    </div>
  )
}
