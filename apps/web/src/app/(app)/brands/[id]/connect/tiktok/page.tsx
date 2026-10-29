import { notFound, redirect } from 'next/navigation'
import type { ZernioAccount } from '@programador/publishers'
import { ExternalLink } from 'lucide-react'
import { Button, ButtonLink, buttonClass, Card, EmptyState, Notice, PageHeader } from '@/components/ui'
import { createClient } from '@/lib/supabase/server'
import { listZernioTikTok, zernioEnabled } from '@/lib/zernio'
import { connectTikTok } from './actions'

export default async function ConnectTikTokPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ error?: string }>
}) {
  const { id } = await params
  const { error } = await searchParams
  const supabase = await createClient()
  const { data: brand } = await supabase.from('brands').select('id, name').eq('id', id).maybeSingle()
  if (!brand) notFound()
  if (!zernioEnabled()) redirect(`/brands/${id}`)

  const back = { href: `/brands/${id}`, label: 'Marca' }
  let accounts: ZernioAccount[] | null = null
  try {
    accounts = await listZernioTikTok()
  } catch (err) {
    console.error(`[connect/tiktok] no se pudo leer las cuentas de Zernio: ${err instanceof Error ? err.message : String(err)}`)
  }

  if (!accounts || error === 'zernio') {
    return (
      <div className="space-y-4">
        <PageHeader title="Conectar TikTok" back={back} />
        <Notice>No se pudo hablar con Zernio. Revisa la llave.</Notice>
        <ButtonLink href={`/brands/${id}`}>Volver a la marca</ButtonLink>
      </div>
    )
  }

  const { data: linked } = await supabase
    .from('social_accounts')
    .select('external_id, brand_id, brands(name)')
    .eq('network', 'tiktok')
  // Una misma cuenta de TikTok puede estar en varias marcas (por ejemplo Freepi y Freeleads).
  const brandsOf = new Map<string, { brandId: string; name: string }[]>()
  for (const a of linked ?? []) {
    brandsOf.set(a.external_id, [...(brandsOf.get(a.external_id) ?? []), { brandId: a.brand_id, name: a.brands?.name ?? 'otra marca' }])
  }

  if (accounts.length === 0) {
    return (
      <div className="space-y-4">
        <PageHeader title="Conectar TikTok" back={back} />
        <EmptyState
          title="Conecta primero el TikTok en Zernio"
          body="Cuando la cuenta aparezca en Zernio, vuelve aquí para ligarla a esta marca."
          action={<a href="https://zernio.com/dashboard" target="_blank" rel="noreferrer" className={buttonClass('secondary')}>Abrir Zernio<ExternalLink aria-hidden /></a>}
        />
      </div>
    )
  }

  return (
    <form action={connectTikTok.bind(null, id)} className="space-y-4">
      <PageHeader title="Conectar TikTok" subtitle={`Las cuentas que marques quedarán en ${brand.name}.`} back={back} />
      {error === 'vacio' && <Notice>Selecciona al menos una cuenta.</Notice>}
      <Card className="divide-y divide-line">
        {accounts.map((a) => {
          const links = brandsOf.get(a._id) ?? []
          const here = links.some((l) => l.brandId === id)
          const others = links.filter((l) => l.brandId !== id).map((l) => l.name)
          return (
            <label key={a._id} className="flex cursor-pointer items-center gap-3 p-3">
              <input
                type="checkbox"
                name="selected"
                value={a._id}
                defaultChecked={here}
                className="size-4 accent-pink"
              />
              {a.profilePicture && <img src={a.profilePicture} alt="" className="size-8 rounded-full" />}
              <span className="text-group text-fg">@{a.username}</span>
              {a.displayName && <span className="text-meta text-muted">{a.displayName}</span>}
              <span className="ml-auto text-right text-meta text-muted">
                {[here && 'Ya conectada · se actualiza al guardar', others.length > 0 && `También en ${others.join(', ')}`].filter(Boolean).join(' · ')}
              </span>
            </label>
          )
        })}
      </Card>
      <Button type="submit" variant="primary">Conectar o actualizar</Button>
    </form>
  )
}
