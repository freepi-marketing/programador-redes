import { redirect } from 'next/navigation'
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
    return <p className="text-sm text-red-700">La conexión venció (dura 15 minutos). Vuelve a dar clic en “Conectar Facebook / Instagram”.</p>
  }

  return (
    <form action={connectMetaAccounts.bind(null, sessionId)} className="space-y-4">
      <h1 className="text-xl font-semibold">Elige qué conectar a esta marca</h1>
      {error === 'vacio' && <p className="text-sm text-red-600">Selecciona al menos una cuenta.</p>}
      {session.pages.length === 0 && (
        <p className="text-sm text-gray-600">Tu usuario de Facebook no administra ninguna página, o no diste permiso a ninguna.</p>
      )}
      <ul className="divide-y rounded-lg border">
        {session.pages.map((page) => (
          <li key={page.id} className="space-y-2 p-3">
            <label className="flex items-center gap-3">
              <input type="checkbox" name="selected" value={`facebook:${page.id}`} />
              {page.pictureUrl && <img src={page.pictureUrl} alt="" className="h-8 w-8 rounded-full" />}
              <span>{page.name}</span>
              <span className="text-sm text-gray-500">Página de Facebook</span>
            </label>
            {page.instagram ? (
              <label className="ml-7 flex items-center gap-3">
                <input type="checkbox" name="selected" value={`instagram:${page.instagram.id}`} />
                {page.instagram.pictureUrl && <img src={page.instagram.pictureUrl} alt="" className="h-8 w-8 rounded-full" />}
                <span>@{page.instagram.username}</span>
                <span className="text-sm text-gray-500">Instagram</span>
              </label>
            ) : (
              <p className="ml-7 text-sm text-gray-400">Sin cuenta de Instagram Business vinculada</p>
            )}
          </li>
        ))}
      </ul>
      <button className="rounded-md bg-black px-4 py-2 text-white">Conectar seleccionadas</button>
    </form>
  )
}
