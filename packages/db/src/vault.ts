import type { Db } from './client'

export async function storeSecret(db: Db, secret: string): Promise<string> {
  const { data, error } = await db.rpc('vault_store_secret', { p_secret: secret })
  if (error) throw error
  return data as string
}

export async function readSecret(db: Db, id: string): Promise<string | null> {
  const { data, error } = await db.rpc('vault_read_secret', { p_id: id })
  if (error) throw error
  return (data as string | null) ?? null
}

export async function deleteSecret(db: Db, id: string): Promise<void> {
  const { error } = await db.rpc('vault_delete_secret', { p_id: id })
  if (error) throw error
}
