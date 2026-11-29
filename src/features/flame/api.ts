/** Клиент API огонька. Та же авторизация initData, что у остального Mini App. */
import { getInitData } from '../../lib/telegram.ts'

export type FlameVisual = 'small' | 'steady' | 'big' | 'special' | 'weak'
export type Mood = 'calm' | 'active' | 'playful' | 'sleepy'
export type FlameEvent = { id: string; at: number; kind: string; by?: number; n?: number; mood?: Mood; count?: number; who: 'me' | 'partner' | null }

export type FlameView = {
  id: string
  rev: number
  status: 'pending' | 'active'
  createdAt: number
  today: string
  dayEndsAt: number
  serverNow: number
  me: { id: number; name: string; supported: boolean }
  partner: { id: number; name: string; supported: boolean } | null
  visual: FlameVisual
  weak: boolean
  tier: number
  level: number
  energy: number
  nextLevelAt: number | null
  streak: number
  best: number
  total: number
  milestones: number[]
  next: number | null
  progress: number
  mood: Mood
  burstAt: number
  warmthIn: { at: number; from: number } | null
  notify: boolean
  code: string | null
  history: FlameEvent[]
  link?: string | null
}

export type FlameResp = { flame: FlameView; link: string | null; result?: { already?: boolean; joint?: boolean; milestone?: number; burst?: boolean; limited?: boolean; sent?: boolean; waitMs?: number; revived?: boolean; levelUp?: number } }
export type InviteInfo = { state: 'open' | 'self' | 'member' | 'full' | 'gone'; inviter?: string; flameId?: string }

export class FlameApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string) {
    super(code)
    this.status = status
    this.code = code
  }
}

const TZ = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || ''
  } catch {
    return ''
  }
})()

export async function flameApi<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  const res = await fetch(`/api/flame/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', authorization: `tma ${getInitData()}`, 'x-tz': TZ },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) {
    let code = 'error'
    try {
      code = ((await res.json()) as { error?: string }).error ?? code
    } catch {
      /* пусто */
    }
    throw new FlameApiError(res.status, code)
  }
  return (await res.json()) as T
}

/** Ключ идемпотентности: повтор запроса при плохой сети не засчитается дважды */
export const idemKey = () => Math.random().toString(36).slice(2, 12)

// ---- открытие экрана огонька из любого места приложения ----
type Route = { name: 'list' } | { name: 'flame'; id: string } | { name: 'join'; code: string }
const listeners = new Set<(r: Route) => void>()
export function openFlame(r: Route = { name: 'list' }) {
  listeners.forEach((l) => l(r))
}
export function onOpenFlame(l: (r: Route) => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
export type { Route as FlameRoute }
