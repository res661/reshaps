import { getInitData } from './telegram.ts'
import { ApiError } from './api.ts'

export type PulseStatus = { kind: string; emoji: string; label: string }

export type OrbitLevel = { id: string; name: string; min: number }

export type MissionView = {
  day: string
  pairId: string
  signal: { me: boolean; friend: boolean; done: boolean }
  question: { text: string; options: [string, string] }
  myAnswer: number | null
  theirAnswer: number | null
  revealAnswer: boolean
  myGuess: number | null
  theirGuess: number | null
  guessCorrect: boolean | null
}

export type PulseFriend = {
  id: number
  name: string
  username?: string
  photoUrl?: string
  letter: string
  colors: [string, string]
  status: PulseStatus
  presence?: 'online' | 'idle' | 'dnd' | 'invisible' | 'offline'
  crown: boolean
  orbitDays: number
  orbitLevel: OrbitLevel
  orbitState: 'active' | 'risk' | 'burned'
  riskUntil?: number
  lastActiveAt: number
  mission: MissionView
}

export type PulseStreak = {
  id: string
  days: number
  state: 'active' | 'risk' | 'burned'
  riskUntil?: number
  level: OrbitLevel
  members: Array<{ id: number; name: string; letter: string; colors: [string, string]; photoUrl?: string }>
}

export type PulseState = {
  me: {
    id: number
    name: string
    username?: string
    photoUrl?: string
    letter: string
    colors: [string, string]
    status: PulseStatus
    presence?: 'online' | 'idle' | 'dnd' | 'invisible'
    crown: boolean
    invite: string
    inviteStartapp?: string
    inviteCode: string
  }
  friends: PulseFriend[]
  streaks: PulseStreak[]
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
