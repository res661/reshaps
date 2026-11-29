import { getInitData } from './telegram.ts'
import { ApiError } from './api.ts'

export type EtherAuthor = {
  kind: 'user' | 'anon' | 'channel'
  title: string
  username?: string
  photoUrl?: string
  letter: string
  colors: [string, string]
  link?: string
  channelId?: number
  mine: boolean
}

export type EtherPerson = {
  id: number
  name: string
  username?: string
  photoUrl?: string
  letter: string
  colors: [string, string]
}

export type EtherCommentView = {
  id: string
  text: string
  at: number
  author: EtherPerson
}

export type EtherReaction = {
  emoji: string
  count: number
  mine: boolean
  paid: boolean
  stars: number
}

export type EtherPost = {
  id: string
  text: string
  createdAt: number
  expiresAt: number
  lifetimeHours: number
  extraHours: number
  leftMs: number
  life: number
  likes: number
  liked: boolean
  stars: number
  reported: boolean
  author: EtherAuthor
  photo?: string
  likedBy: EtherPerson[]
  comments: EtherCommentView[]
  commentCount: number
  reactionMode: 'free' | 'stars'
  reactions: EtherReaction[]
  lastBoost?: { name: string; hours: number; at: number; userId: number }
  inHall?: boolean
  hallUntil?: number
  hallHours?: number
  canBurn?: boolean
  burned?: boolean
  burnReason?: 'ok' | 'not_anon' | 'already' | 'too_soon' | 'too_late'
  burnMs?: number
}

export type EtherChannel = {
  id: number
  title: string
  username?: string
  photoUrl?: string
  letter: string
  colors: [string, string]
  link?: string
  active: { id: string; expiresAt: number; leftMs: number } | null
}

export type EtherStory = {
  id: number
  title: string
  username?: string
  photoUrl: string
  letter: string
  colors: [string, string]
  link?: string
  badge: 'live' | 'post'
  postedAt: number
}

export type EtherEvent = {
  id: string
  postId: string
  kind: 'extend' | 'burn'
  at: number
  hours?: number
  minutes?: number
  by?: number
}

export type EtherNotice = {
  id: string
  userId: number
  kind: 'expire' | 'extend' | 'burn' | 'reactions' | 'comment'
  text: string
  postId?: string
  at: number
  read?: boolean
}

export type EtherPurchase = {
  id: string
  kind: string
  stars: number
  postId?: string
  at: number
  hours?: number
  minutes?: number
}

export type EtherFollow = {
  id: number
  title: string
  username?: string
  photoUrl?: string
  letter: string
  colors: [string, string]
  link?: string
}

export type EtherProfile = {
  me: { id: number; name: string; letter: string; colors: [string, string]; photoUrl?: string }
  posts: EtherPost[]
  liveCount: number
  credits: number
  channels?: EtherChannel[]
  follows: EtherFollow[]
  purchases: EtherPurchase[]
  spentStars: number
  addChannel?: string
  bot?: string
}

export type ChannelPick = {
  id: string
  text: string
  photo?: string
  photoUrl?: string
  date: number
  link?: string
  source: 'preview' | 'forward' | 'channel_post'
}

export type FeedSort = 'hot' | 'new' | 'final'

export type EtherState = {
  sort: FeedSort
  lifetimes: number[]
  tipAmounts: number[]
  starsPerHour: number
  bot: string
  addChannel: string
  posts: EtherPost[]
  channels: EtherChannel[]
  stories: EtherStory[]
  lastChance: EtherPost[]
  hall: EtherPost | null
  friends?: boolean
  freeReactions?: string[]
  starReactions?: Array<{ emoji: string; stars: number }>
  burnStars?: number
  events?: EtherEvent[]
  /** id только что опубликованного поста — для «Отменить» */
  posted?: string
  notices?: EtherNotice[]
  unreadNotices?: number
  credits?: number
  follows?: number[]
  reportReasons?: Array<{ id: string; label: string }>
  me: { id: number; name: string; letter: string; colors: [string, string]; photoUrl?: string }
}

export async function etherApi<T>(path: string, body?: unknown, method?: 'GET' | 'POST'): Promise<T> {
  const res = await fetch(path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: { 'content-type': 'application/json', authorization: `tma ${getInitData()}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw new ApiError(res.status)
  return (await res.json()) as T
}
