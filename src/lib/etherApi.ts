import { getInitData } from './telegram.ts'
import { ApiError } from './api.ts'

export type EtherAuthor = {
  kind: 'user' | 'anon' | 'channel'
  title: string
  username?: string
  photoUrl?: string
  letter: string
  colors: [string, string]
  mine: boolean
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
}

export type EtherChannel = {
  id: number
  title: string
  username?: string
  letter: string
  colors: [string, string]
  active: { id: string; expiresAt: number; leftMs: number } | null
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
