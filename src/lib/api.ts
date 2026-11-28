import { getInitData } from './telegram.ts'
import { DEMO, demoApi } from './demo.ts'

export type ReviewCat = { id: string; name: string; emoji: string; rating: number; count: number; link?: string }

export type PublicReviews = {
  id: number
  own: boolean
  name: string
  category: { id: string; name: string; emoji: string } | null
  categories: ReviewCat[]
  rating: number
  count: number
  link: string
  dist?: number[]
  reviews: Array<{ id: string; stars: number; service: string; comment: string | null; author: string; createdAt: number }>
}

const TZ = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || ''
  } catch {
    return ''
  }
})()

/** Счётчик нажатий: только название функции, без данных */
export function track(f: string) {
  if (DEMO) return
  void fetch('/api/tap', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `tma ${getInitData()}` },
    body: JSON.stringify({ f }),
  }).catch(() => {})
}

export type AppState = {
  bot: string
  me: { id: number; name: string }
  categories: ReviewCat[]
  reviewSummary: { rating: number; count: number }
  reviewsLink: string
  reminders: Array<{ id: string; contactName: string; contactUsername?: string; text: string; dueAt: number }>
  notes: Note[]
  cards: CardBrief[]
  settings?: { streakRemind: boolean; tz: string }
  spaces?: SpaceBrief[]
  linkMode?: 'shortname' | 'main' | 'start'
  created?: string
  /** Свайп каналов. По умолчанию скрыт; включается RESHAPS_CHANNELS=1 */
  channels?: boolean
  /** Раздел «Друзья». По умолчанию скрыт; включается RESHAPS_FRIENDS=1 */
  friends?: boolean
}

export type Note = { id: string; text: string; tag: string; from?: string; createdAt: number }

export class ApiError extends Error {
  status: number
  constructor(status: number) {
    super(`api ${status}`)
    this.status = status
  }
}

export async function api<T = AppState>(path: string, body?: unknown, method?: 'GET' | 'POST' | 'DELETE'): Promise<T> {
  if (DEMO) {
    const r = await demoApi(path, body, method)
    if (r === undefined) throw new ApiError(404)
    return r as T
  }
  const res = await fetch(path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: { 'content-type': 'application/json', authorization: `tma ${getInitData()}`, 'x-tz': TZ },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw new ApiError(res.status)
  return (await res.json()) as T
}

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

export function fmtWhen(ts: number): string {
  const d = new Date(ts)
  const now = new Date()
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (d.toDateString() === now.toDateString()) return hm
  const tm = new Date(now.getTime() + 86_400_000)
  if (d.toDateString() === tm.toDateString()) return `завтра ${hm}`
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${hm}`
}

export function fmtAgo(ts: number): string {
  const min = Math.max(1, Math.round((Date.now() - ts) / 60_000))
  if (min < 60) return `${min} мин`
  const h = Math.round(min / 60)
  if (h < 48) return `${h} ч`
  return `${Math.round(h / 24)} дн`
}

export type SpaceBrief = { id: string; title: string; emoji: string; theme: string; kind: 'person' | 'group'; own: boolean; members: number; cards: number; updatedAt: number }
export type SpaceDetail = SpaceBrief & {
  member: boolean
  ownerName: string
  people: Array<{ id: number; name: string }>
  list: Array<CardBrief | Pick<CardBrief, 'id' | 'kind' | 'title' | 'emoji' | 'theme' | 'label'>>
  link: string
  shareText: string
  mode: 'shortname' | 'main' | 'start'
  joined?: boolean
}
export type CardKind = 'list' | 'spy' | 'quiz' | 'poll' | 'test' | 'mood' | 'streak'
export type StreakBrief = { count: number; best: number; state: 'lit' | 'risk' | 'out'; me: boolean; done: number; need: number; tier: 'none' | 'bronze' | 'silver' | 'gold' | 'legend'; left: string }
export type StreakDay = { day: string; status: 'done' | 'frozen' | 'miss' | 'today' | 'future' | 'before' }
export type StreakInfo = {
  count: number
  best: number
  state: 'lit' | 'risk' | 'out'
  tier: StreakBrief['tier']
  milestone: number | null
  left: string
  me: boolean
  members: Array<{ id: number; name: string; checked: boolean }>
  freeze: boolean
  tz: string
  days: StreakDay[]
  total: number
}
export type Question = { q: string; options: string[]; correct?: number }
export type CardBrief = {
  id: string
  kind: CardKind
  label: string
  title: string
  emoji: string
  theme: string
  summary: string
  own: boolean
  sent: number
  members: number
  updatedAt: number
  streak?: StreakBrief
}
export type CardDetail = Omit<CardBrief, 'streak'> & {
  image?: string | null
  streak?: StreakInfo | null
  link?: string
  shareText?: string
  following?: boolean
  space?: { id: string; title: string; emoji: string } | null
  ownerName: string
  closed: boolean
  phase: 'lobby' | 'play' | 'vote' | 'end' | null
  round: number
  membersList: Array<{ id: number; name: string }>
  items: Array<{ text: string; by?: { id: number; name: string }; done?: boolean }> | null
  questions: Question[] | null
  qIndex: number
  scores: Array<{ id: number; name: string; score: number; answered: number }> | null
  myAnswers: number[] | null
  question: string | null
  pollMode: 'members' | 'names' | null
  options: string[] | null
  rawOptions: string[] | null
  counts: number[] | null
  myVote: number | null
  bank: boolean
  voted: number | null
  myRole: string | null
  reveal: { spy: string; location?: string; tally: Array<{ name: string; n: number }> } | null
  presets: Array<{ emoji: string; text: string }> | null
  moods: Array<{ id: number; name: string; emoji: string; text: string; at: number }> | null
  toast?: string | null
}
