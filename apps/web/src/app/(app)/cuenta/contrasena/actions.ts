'use server'

import { passwordProblem } from '@/lib/auth/password'
import { createClient } from '@/lib/supabase/server'

export interface PasswordState { error?: string; saved?: boolean }

export async function savePassword(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  const password = String(formData.get('password') ?? '')
  const confirm = String(formData.get('confirm') ?? '')
  const problem = passwordProblem(password, confirm)
  if (problem) return { error: problem }
  const supabase = await createClient()
  const { error } = await supabase.auth.updateUser({ password })
  if (error) {
    if (/should be different|same/i.test(error.message)) return { error: 'Elige una contraseña distinta a la actual.' }
    if (/weak|pwned|leaked/i.test(error.message)) return { error: 'Esa contraseña es muy fácil de adivinar. Elige otra.' }
    return { error: 'No se pudo guardar la contraseña. Intenta de nuevo.' }
  }
  return { saved: true }
}
