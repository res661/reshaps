import { getInitData } from './telegram.ts'
import { ApiError } from './api.ts'

export type SwipePost = {
  id: string
  kind: 'photo' | 'text'
  title?: string
  text: string
  photo?: string
  views: number
  time: string
  date?: number
  reactions: Array<{ e: string; n: number }>
  comments?: number
  link?: string
}

export type DeckItem = {
  id: string
  kind: 'channel' | 'group'
  title: string
  username?: string
  avatar?: string
  avatarLetter: string
  colors: [string, string]
  members: number
  topic: string
  about: string
  rules?: string
  tags: string[]
  vibe?: string
  posts: SwipePost[]
  joinUrl: string
  joinLabel: 'Подписаться' | 'Вступить'
  demo?: boolean
}

export type MineChat = {
  id: string
  kind: 'channel' | 'group'
  title: string
  username?: string
  avatar?: string
  avatarLetter: string
  colors: [string, string]
  members: number
  about: string
  botCanInvite: boolean
  hasUsername?: boolean
  published: boolean
  topic?: string
  joinUrl?: string
  posts: SwipePost[]
  listingPosts?: SwipePost[]
  preview?: SwipePost[]
}

export type MineState = {
  bot: string
  topics: string[]
  chats: MineChat[]
  forwards: SwipePost[]
  addChannel?: string
  addGroup?: string
}

export async function swipeApi<T>(path: string, body?: unknown, method?: 'GET' | 'POST'): Promise<T> {
  const res = await fetch(path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: { 'content-type': 'application/json', authorization: `tma ${getInitData()}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw new ApiError(res.status)
  return (await res.json()) as T
}
