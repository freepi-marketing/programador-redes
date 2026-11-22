'use server'

import { redirect } from 'next/navigation'
import { isEmailAllowed, isValidEmail, normalizeEmail } from '@/lib/allowlist'
import { serverEnv } from '@/lib/env'
import { safeNext } from '@/lib/safe-next'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'

/** `email` vuelve al formulario: React lo vacía al terminar cada envío. */
export type LoginState = { status: 'idle' | 'sent' | 'error'; message?: string; email?: string }

/** Manda el link de acceso; con `next` lleva después a esa ruta del panel (p. ej. crear contraseña). */
async function sendLink(formData: FormData, next: string | null, sentMessage: string): Promise<LoginState> {
  const email = normalizeEmail(String(formData.get('email') ?? ''))
  if (!isValidEmail(email)) return { status: 'error', message: 'Escribe un correo válido.', email }

  // Mismo mensaje exista o no el correo, para no revelar quién está en la lista.
  if (await isEmailAllowed(createService(), email)) {
    const supabase = await createClient()
    const callback = `${serverEnv().SITE_URL}/auth/callback${next ? `?next=${encodeURIComponent(next)}` : ''}`
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: callback, shouldCreateUser: true } })
    if (error) return { status: 'error', message: 'No pudimos enviar el link. Intenta de nuevo en un minuto.', email }
  }
  return { status: 'sent', message: sentMessage, email }
}

export async function requestMagicLink(_prev: LoginState, formData: FormData): Promise<LoginState> {
  return sendLink(formData, null, 'Si tu correo está autorizado, te llegó un link para entrar.')
}

/** Primera vez u olvido: el link entra al panel y abre la página para elegir contraseña. */
export async function requestPasswordLink(_prev: LoginState, formData: FormData): Promise<LoginState> {
  return sendLink(formData, '/cuenta/contrasena', 'Si tu correo está autorizado, te llegó un link para crear tu contraseña. Ábrelo en este mismo navegador.')
}

export async function signInWithPassword(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = normalizeEmail(String(formData.get('email') ?? ''))
  const password = String(formData.get('password') ?? '')
  if (!isValidEmail(email) || !password) return { status: 'error', message: 'Escribe tu correo y tu contraseña.', email }
  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  // Mismo mensaje para correo inexistente o contraseña mala. Quien no está en el equipo entra y el layout lo saca.
  if (error) return { status: 'error', message: 'Correo o contraseña incorrectos. Si es tu primera vez, crea tu contraseña con el link.', email }
  redirect(safeNext(formData.get('next')) ?? '/hoy')
}
