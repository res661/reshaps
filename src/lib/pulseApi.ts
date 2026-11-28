import { getInitData } from './telegram.ts'
import { ApiError } from './api.ts'

export type PulseStatus = { kind: string; emoji: string; label: string; auto: boolean }

export type PulseFriend = {
  id: number
  name: string
  username?: string
  letter: string
  colors: [string, string]
  status: PulseStatus
  crown: boolean
  together: boolean
  metToday: boolean
  distance: string | null
  streakDays: number
  streakState: 'active' | 'risk' | 'burned'
  lastActiveAt: number
}

export type PulseStreak = {
  id: string
  kind: 'pair' | 'group'
  days: number
  state: 'active' | 'risk' | 'burned'
  riskUntil?: number
  boosted: boolean
  milestone: number | null
  members: Array<{ id: number; name: string; letter: string; colors: [string, string] }>
}

export type PulseState = {
  me: {
    id: number
    name: string
    letter: string
    colors: [string, string]
    ghost: boolean
    locOptIn: boolean
    status: PulseStatus
    crown: boolean
    invite: string
  }
  friends: PulseFriend[]
  streaks: PulseStreak[]
  meetings: Array<{ id: string; withId: number; name: string; at: number }>
  poll: { day: string; question: string; myVote: number | null; tallies: Record<string, number> }
  pendingPings: Array<{ id: string; from: number; kind: 'sticker' | 'poke' | 'pat'; at: number }>
  justOpened?: { crown: boolean; pings: Array<{ id: string; from: number; kind: string; at: number }> }
}

export async function pulseApi<T>(path: string, body?: unknown, method?: 'GET' | 'POST'): Promise<T> {
  const res = await fetch(path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: { 'content-type': 'application/json', authorization: `tma ${getInitData()}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw new ApiError(res.status)
  return (await res.json()) as T
}
