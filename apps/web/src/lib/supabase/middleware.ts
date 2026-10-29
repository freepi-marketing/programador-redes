import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

// El regreso de Instagram puede llegar por el túnel (sin sesión en ese dominio): la ruta rebota al panel y ahí
// valida sesión, state firmado y nonce por su cuenta.
const PUBLIC_PATHS = ['/login', '/auth', '/api/oauth/instagram/callback']

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request })
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
        },
      },
    },
  )

  const { data: { user } } = await supabase.auth.getUser()
  const isPublic = PUBLIC_PATHS.some((p) => request.nextUrl.pathname.startsWith(p))
  if (!user && !isPublic) {
    // En el servidor, la URL interna es http://0.0.0.0:3000: se redirige con la dirección pública.
    return NextResponse.redirect(new URL('/login', process.env.SITE_URL ?? request.url))
  }
  return response
}
