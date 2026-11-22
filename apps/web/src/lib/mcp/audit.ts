import type { Db, Json } from '@programador/db'

export type ActionResult = 'ok' | 'error' | 'rejected'

/** Lo que se guarda de los argumentos: enlaces sin query (pueden traer llaves) y textos recortados. */
export function sanitizeArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(args)) {
    if (typeof v === 'string' && /^https?:\/\//.test(v)) {
      try {
        const u = new URL(v)
        out[k] = `${u.origin}${u.pathname}`
      } catch {
        out[k] = '(enlace inválido)'
      }
    } else if (typeof v === 'string' && v.length > 500) {
      out[k] = `${v.slice(0, 500)}…`
    } else {
      out[k] = v
    }
  }
  return out
}

/**
 * Registra una acción de Claude. user_id, user_email y client_id los pone la base desde el token (solo tokens de
 * cliente OAuth pueden registrar). Si el registro falla no se tumba la acción: solo se deja en el log del servidor.
 */
export async function logAction(
  db: Db,
  entry: { tool: string; brandId?: string | null; entity?: string | null; args: Record<string, unknown>; result: ActionResult; error?: string | null },
): Promise<void> {
  const { error } = await db.from('claude_actions').insert({
    tool: entry.tool,
    brand_id: entry.brandId ?? null,
    entity: entry.entity ?? null,
    args: sanitizeArgs(entry.args) as NonNullable<Json>,
    result: entry.result,
    error: entry.error ? entry.error.slice(0, 1000) : null,
  })
  if (error) console.error('[mcp] no se registró la acción', entry.tool, error.message)
}
