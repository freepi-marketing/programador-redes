'use server'

import { isEmailAllowed, isValidEmail, normalizeEmail } from '@/lib/allowlist'
import { serverEnv } from '@/lib/env'
import { createClient } from '@/lib/supabase/server'
import { createService } from '@/lib/supabase/service'

export type LoginState = { status: 'idle' | 'sent' | 'error'; message?: string }

export async function requestMagicLink(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = normalizeEmail(String(formData.get('email') ?? ''))
  if (!isValidEmail(email)) return { status: 'error', message: 'Escribe un correo válido.' }

  // Mismo mensaje exista o no el correo, para no revelar quién está en la lista.
  if (await isEmailAllowed(createService(), email)) {
    const supabase = await createClient()
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${serverEnv().SITE_URL}/auth/callback`, shouldCreateUser: true },
    })
    if (error) return { status: 'error', message: 'No pudimos enviar el link. Intenta de nuevo en un minuto.' }
  }
  return { status: 'sent', message: 'Si tu correo está autorizado, te llegó un link para entrar.' }
}
