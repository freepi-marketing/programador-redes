import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { Button, Notice, Wordmark } from '@/components/ui'
import { isAllowedRedirect, redirectHost } from '@/lib/mcp/redirects'
import { createClient } from '@/lib/supabase/server'
import { approveConsent, denyConsent } from './actions'

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-6 rounded-float border border-line bg-surface p-6 shadow-pop">
        <Wordmark />
        {children}
      </div>
    </main>
  )
}

const RETRY = 'Vuelve a conectar el Planner desde Claude.'

export default async function ConsentPage({ searchParams }: { searchParams: Promise<{ authorization_id?: string; error?: string }> }) {
  const { authorization_id: id, error: failed } = await searchParams
  if (!id) return <Shell><Notice tone="danger">Falta el identificador de la autorización. {RETRY}</Notice></Shell>

  const supabase = await createClient()
  const { data: member } = await supabase.rpc('is_team_member')
  if (!member) return <Shell><Notice tone="danger">Tu correo no está en la lista del equipo.</Notice></Shell>

  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id)
  if (error || !data) return <Shell><Notice tone="danger">La solicitud no es válida o ya venció. {RETRY}</Notice></Shell>
  if (!('authorization_id' in data)) redirect(data.redirect_url)

  const host = redirectHost(data.redirect_uri)
  if (!isAllowedRedirect(data.redirect_uri)) {
    return (
      <Shell>
        <Notice tone="danger">Esta conexión no viene de Claude (regresa a {host}). Por seguridad no se puede autorizar.</Notice>
        <form>
          <input type="hidden" name="authorization_id" value={id} />
          <Button type="submit" variant="ghost" formAction={denyConsent} className="w-full">Rechazar</Button>
        </form>
      </Shell>
    )
  }

  return (
    <Shell>
      <div className="space-y-2">
        <h1 className="text-title text-fg">Conectar {data.client.name || 'Claude'}</h1>
        <p className="text-subtitle text-muted">
          Quiere acceder al Planner con tu cuenta ({data.user.email}). Podrá ver marcas, calendario, publicaciones y sus números.
        </p>
        <p className="text-subtitle text-muted">Regresará a {host}.</p>
      </div>
      {failed && <Notice tone="danger">No se pudo completar. Intenta de nuevo o {RETRY.toLowerCase()}</Notice>}
      <form className="space-y-2">
        <input type="hidden" name="authorization_id" value={id} />
        <Button type="submit" variant="primary" size="lg" formAction={approveConsent} className="w-full">Permitir</Button>
        <Button type="submit" variant="ghost" formAction={denyConsent} className="w-full">Rechazar</Button>
      </form>
    </Shell>
  )
}
