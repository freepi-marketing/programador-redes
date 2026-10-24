import type { Db } from '@programador/db'

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

export async function isEmailAllowed(db: Db, email: string): Promise<boolean> {
  const { data, error } = await db.from('allowed_emails').select('email').eq('email', email).maybeSingle()
  if (error) throw error
  return data !== null
}
