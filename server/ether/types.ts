/** Рестайм: короткоживущие посты. После истечения — жёсткое удаление. */

export const LIFETIME_HOURS = [1, 2, 6, 24] as const
export type LifetimeHours = (typeof LIFETIME_HOURS)[number]

/** 5⭐ продлевают жизнь поста на 1 час. Звёзды идут приложению, вывода нет. */
export const STARS_PER_HOUR = 5
export const MAX_TEXT = 500
export const MAX_POSTS_PER_HOUR = 5
export const REPORTS_TO_DELETE = 3
export const MAX_FEED = 80
export const TIP_AMOUNTS = [5, 15, 50] as const
export const MAX_COMMENT = 240
export const MAX_COMMENTS = 80
export const MAX_COMMENTS_PER_HOUR = 20
export const MAX_PHOTO = 2_000_000
export const LAST_CHANCE_MS = 10 * 60_000
export const HALL_MS = 24 * 3600_000

/** Свободные реакции: личные и анонимные посты. Каналам — нельзя. */
export const FREE_REACTIONS = ['❤️', '👎', '🤡', '💩'] as const
export type FreeReaction = (typeof FREE_REACTIONS)[number]

/** Платные реакции за Stars — только посты каналов. */
export const STAR_REACTIONS = [
  { emoji: '⭐', stars: 1 },
  { emoji: '🔥', stars: 5 },
  { emoji: '💎', stars: 15 },
] as const
export type StarReaction = (typeof STAR_REACTIONS)[number]['emoji']

export type EtherComment = {
  id: string
  authorId: number
  text: string
  at: number
  anon?: boolean
}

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
  comments?: EtherComment[]
  photo?: string
  /** свободные реакции: emoji → user ids */
  reactions?: Record<string, number[]>
  /** платные реакции за Stars: emoji → user ids */
  starReactions?: Record<string, number[]>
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
  kind?: 'boost' | 'react'
  emoji?: string
}

export type EtherHall = {
  post: EtherPost
  extraHours: number
  crownedAt: number
  until: number
  day: string
}

export type EtherData = {
  posts: EtherPost[]
  channels: Record<string, EtherChannel>
  tips: EtherTip[]
  hall: EtherHall | null
}

export const EMPTY: EtherData = { posts: [], channels: {}, tips: [], hall: null }
