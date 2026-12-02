import type { AutoState } from './rules'
export type CommentStatus = 'new' | 'read' | 'answered'
export type StatusFilter = 'nuevos' | 'todos' | 'respondidos'

export const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
  { id: 'nuevos', label: 'Nuevos' },
  { id: 'todos', label: 'Todos' },
  { id: 'respondidos', label: 'Respondidos' },
]

export function parseStatusFilter(value: string | undefined): StatusFilter {
  return value === 'todos' || value === 'respondidos' ? value : 'nuevos'
}

export type OriginFilter = 'todos' | 'organico' | 'anuncios' | 'automaticas'

export const ORIGIN_FILTERS: { id: OriginFilter; label: string }[] = [
  { id: 'todos', label: 'Todo' },
  { id: 'organico', label: 'Orgánico' },
  { id: 'anuncios', label: 'Anuncios' },
  { id: 'automaticas', label: 'Automáticas' },
]

export function parseOriginFilter(value: string | undefined): OriginFilter {
  return value === 'organico' || value === 'anuncios' || value === 'automaticas' ? value : 'todos'
}

const NETWORK_NAME: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok' }

/** Facebook puede no decir quién comentó. */
export function authorLabel(name: string | null, network: string): string {
  return name || `Alguien en ${NETWORK_NAME[network] ?? network}`
}

export interface InboxComment {
  id: string
  /** Red y cuenta: una misma cuenta puede estar en dos marcas. */
  accountKey: string
  socialAccountId: string
  externalCommentId: string
  externalPostId: string
  parentExternalId: string | null
  authorName: string | null
  text: string
  commentedAt: string
  isOwn: boolean
  status: CommentStatus
  /** Respuesta automática: estado, regla y error. En una respuesta propia, autoRuleId dice que la envió una regla. */
  autoState: AutoState | null
  autoRuleId: string | null
  autoRuleName: string | null
  autoError: string | null
  dmState?: AutoState | null
  dmError?: string | null
}

export interface CommentThread {
  root: InboxComment
  replies: InboxComment[]
  latestAt: string
}

const matches = (c: InboxComment, filter: StatusFilter) => {
  if (filter === 'nuevos') return c.status === 'new' && !c.isOwn
  if (filter === 'respondidos') return c.status === 'answered'
  return true
}

/** Agrupa por comentario principal. Recibe todos los comentarios de las publicaciones que se van a mostrar. */
export function buildThreads(rows: InboxComment[], filter: StatusFilter): CommentThread[] {
  const key = (accountKey: string, externalId: string) => `${accountKey}|${externalId}`
  const byKey = new Map<string, InboxComment>()
  for (const row of rows) {
    const k = key(row.accountKey, row.externalCommentId)
    if (!byKey.has(k)) byKey.set(k, row)
  }

  const rootOf = (comment: InboxComment): InboxComment => {
    let current = comment
    const seen = new Set<string>([current.id])
    while (current.parentExternalId) {
      const parent = byKey.get(key(current.accountKey, current.parentExternalId))
      if (!parent || seen.has(parent.id)) break
      seen.add(parent.id)
      current = parent
    }
    return current
  }

  const threads = new Map<string, InboxComment[]>()
  for (const comment of byKey.values()) {
    const root = rootOf(comment)
    threads.set(root.id, [...(threads.get(root.id) ?? []), comment])
  }

  return [...threads.entries()]
    .flatMap(([rootId, comments]) => {
      if (!comments.some((c) => matches(c, filter))) return []
      const sorted = comments.sort((a, b) => a.commentedAt.localeCompare(b.commentedAt))
      const root = comments.find((c) => c.id === rootId)!
      return [{ root, replies: sorted.filter((c) => c.id !== rootId), latestAt: sorted.at(-1)!.commentedAt }]
    })
    .sort((a, b) => b.latestAt.localeCompare(a.latestAt))
}
