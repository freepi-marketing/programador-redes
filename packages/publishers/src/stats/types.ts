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

export interface AccountDay {
  followers: number | null
  views: number | null
  reach: number | null
  interactions: number | null
}

export interface AccountStats {
  posts: PostStat[]
  today: AccountDay
  history?: { day: string; followers: number }[]
  warnings: string[]
}

export const MAX_POSTS_PER_ACCOUNT = 100
