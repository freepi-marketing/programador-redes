import { readCollaborators } from '@programador/publishers/rules'

export const MAX_SUGGESTIONS = 5

/** Los colaboradores más usados: cada publicación cuenta una vez, y en empate gana el más reciente (filas de nuevo a viejo). */
export function topCollaborators(rows: { post_id: string; options: unknown }[], limit = MAX_SUGGESTIONS): string[] {
  const counted = new Map<string, Set<string>>()
  for (const row of rows) {
    for (const name of readCollaborators((row.options ?? {}) as Record<string, unknown>)) {
      counted.set(name, (counted.get(name) ?? new Set()).add(row.post_id))
    }
  }
  return [...counted.entries()]
    .map(([name, posts], order) => ({ name, uses: posts.size, order }))
    .sort((a, b) => b.uses - a.uses || a.order - b.order)
    .slice(0, limit)
    .map((c) => c.name)
}
