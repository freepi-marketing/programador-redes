import type { Db } from '@programador/db'

/** Borra lo que lleva más de `days` días en la papelera. Las estadísticas no se tocan. */
export async function purgeTrash(db: Db, days = 30): Promise<void> {
  const { data, error } = await db.rpc('purge_trash', { p_days: days })
  if (error) throw error
  if (data) console.log(`[purge-trash] ${data} publicaciones borradas de la papelera`)
}
