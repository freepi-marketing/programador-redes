export interface RetentionPoint {
  sec: number
  share: number
}

export interface PostStat {
  externalId: string
  publishedAt: string
  caption: string
  permalink: string | null
  thumbnailUrl: string | null
  mediaType: string | null
  views: number | null
  reach: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  saves: number | null
  clicks: number | null
  avgWatchMs: number | null
  completionRate: number | null
  retention: RetentionPoint[] | null
}

/** Métricas de un día ya cerrado, con su fecha real. */
export interface AccountDay {
  day: string
  views: number | null
  reach: number | null
  interactions: number | null
}

export interface AccountStats {
  posts: PostStat[]
  /** Foto de seguidores de hoy; null si la red no la dio. */
  followers: number | null
  days: AccountDay[]
  history?: { day: string; followers: number }[]
  warnings: string[]
  /** Meta avisó uso alto o pidió esperar: conviene no leer esta cuenta por un rato. */
  quotaHigh?: boolean
}

export const MAX_POSTS_PER_ACCOUNT = 100
