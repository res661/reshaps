/** Эфир: короткоживущие посты. После истечения — жёсткое удаление. */

export const LIFETIME_HOURS = [1, 2, 6, 24] as const
export type LifetimeHours = (typeof LIFETIME_HOURS)[number]

/** 5⭐ продлевают жизнь поста на 1 час. Звёзды идут приложению, вывода нет. */
export const STARS_PER_HOUR = 5
export const MAX_TEXT = 500
export const MAX_POSTS_PER_HOUR = 5
export const REPORTS_TO_DELETE = 3
export const MAX_FEED = 80
export const TIP_AMOUNTS = [5, 15, 50] as const

export type EtherAuthor =
  | { kind: 'user'; id: number }
  | { kind: 'anon'; id: number }
  | { kind: 'channel'; channelId: number }

export type EtherPost = {
  id: string
  text: string
  createdAt: number
  lifetimeHours: LifetimeHours
  /** дополнительные часы от чаевых */
  extraHours: number
  expiresAt: number
  author: EtherAuthor
  likes: number[]
  stars: number
  reports: number[]
}

export type EtherChannel = {
  id: number
  title: string
  username?: string
  ownerId: number
  connectedAt: number
  botAdmin: boolean
}

export type EtherTip = {
  payload: string
  userId: number
  postId: string
  stars: number
  status: 'created' | 'paid'
  at: number
}

export type EtherData = {
  posts: EtherPost[]
  channels: Record<string, EtherChannel>
  tips: EtherTip[]
}

export const EMPTY: EtherData = { posts: [], channels: {}, tips: [] }
