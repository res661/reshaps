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

export type EtherState = {
  sort: 'hot' | 'new'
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
