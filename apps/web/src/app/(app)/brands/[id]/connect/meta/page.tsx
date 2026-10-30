import { redirect } from 'next/navigation'
import { Badge, Button, ButtonLink, Card, Notice, PageHeader } from '@/components/ui'
import { loadMetaSession } from '@/lib/meta-session'
import { createClient } from '@/lib/supabase/server'
import { connectMetaAccounts } from './actions'

export default async function ConnectMetaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ session?: string; error?: string }>
}) {
  const { id } = await params
  const { session: sessionId, error } = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || !sessionId) redirect(`/brands/${id}`)

  const session = await loadMetaSession(sessionId, user.id)
  if (!session) {
    return (
      <div className="space-y-4">
        <PageHeader title="La conexión venció" back={{ href: `/brands/${id}`, label: 'Marca' }} />
        <Notice>La conexión dura 15 minutos. Vuelve a dar clic en “Conectar Facebook / Instagram”.</Notice>
        <ButtonLink href={`/brands/${id}`}>Volver a la marca</ButtonLink>
      </div>
    )
  }

  return (
    <form action={connectMetaAccounts.bind(null, sessionId)} className="space-y-4">
      <PageHeader title="Elige qué conectar" subtitle="Las cuentas que marques quedarán en esta marca." back={{ href: `/brands/${id}`, label: 'Marca' }} />
      {error === 'vacio' && <Notice>Selecciona al menos una cuenta.</Notice>}
      {session.pages.length === 0 && (
        <Notice tone="active">Tu usuario de Facebook no administra ninguna página, o no diste permiso a ninguna.</Notice>
      )}
      <Card className="divide-y divide-line">
        {session.pages.map((page) => (
          <div key={page.id} className="space-y-2 p-3">
            <label className="flex cursor-pointer items-center gap-3">
              <input type="checkbox" name="selected" value={`facebook:${page.id}`} className="size-4 accent-pink" />
              {page.pictureUrl && <img src={page.pictureUrl} alt="" className="size-8 rounded-full" />}
              <span className="text-group text-fg">{page.name}</span>
              <span className="text-meta text-muted">Página de Facebook</span>
            </label>
            {page.instagram ? (
              <label className="ml-7 flex cursor-pointer items-center gap-3">
                <input type="checkbox" name="selected" value={`instagram:${page.instagram.id}`} className="size-4 accent-pink" />
                {page.instagram.pictureUrl && <img src={page.instagram.pictureUrl} alt="" className="size-8 rounded-full" />}
                <span className="text-group text-fg">@{page.instagram.username}</span>
                <span className="text-meta text-muted">Instagram</span>
              </label>
            ) : (
              <p className="ml-7 text-meta text-muted">Sin cuenta de Instagram Business vinculada</p>
            )}
          </div>
        ))}
      </Card>
      <section className="space-y-2">
        <h2 className="text-section text-fg">Cuentas publicitarias</h2>
        {!session.adAccountsAvailable && (
          <Notice tone="active">No se pudieron leer tus cuentas publicitarias. Revisa que la configuración de inicio de sesión de tu app de Meta incluya el permiso ads_read y vuelve a conectar.</Notice>
        )}
        {session.adAccountsAvailable && session.adAccounts.length === 0 && (
          <p className="text-body text-muted">Tu usuario no tiene cuentas publicitarias.</p>
        )}
        {session.adAccounts.length > 0 && (
          <Card className="divide-y divide-line">
            {session.adAccounts.map((a) => (
              <label key={a.id} className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 p-3">
                <input type="checkbox" name="selected" value={`adaccount:${a.id}`} className="size-4 accent-pink" />
                <span className="text-group text-fg">{a.name}</span>
                <span className="font-mono text-meta text-muted">{a.id} · {a.currency}</span>
                {!a.active && <Badge tone="neutral">Inactiva</Badge>}
              </label>
            ))}
          </Card>
        )}
      </section>
      <Button type="submit" variant="primary">Conectar seleccionadas</Button>
    </form>
  )
}
