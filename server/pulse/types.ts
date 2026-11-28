/** Пульс: круг друзей, статусы, гео (только последняя точка), стрики, опросы. Историю координат не храним. */

export const STATUS_KINDS = ['sleep', 'transit', 'study', 'free'] as const
export type StatusKind = (typeof STATUS_KINDS)[number]

export const STATUS_META: Record<StatusKind, { label: string; emoji: string }> = {
  sleep: { label: 'Сплю', emoji: '😴' },
  transit: { label: 'В пути', emoji: '🚗' },
  study: { label: 'Учёба', emoji: '📚' },
  free: { label: 'Свободен', emoji: '🌿' },
}

export const PING_KINDS = ['sticker', 'poke', 'pat'] as const
export type PingKind = (typeof PING_KINDS)[number]

export const PING_META: Record<PingKind, { label: string; emoji: string; verb: string }> = {
  sticker: { label: 'Стикер', emoji: '✨', verb: 'отправил стикеры' },
  poke: { label: 'Толкнуть', emoji: '👉', verb: 'толкнул тебя' },
  pat: { label: 'Погладить', emoji: '🫶', verb: 'погладил тебя' },
}

export const POLL_QUESTIONS = [
  'Кто сегодня самый смешной?',
  'Кто сегодня согрел компанию?',
  'С кем сегодня было спокойнее всего?',
  'Кто сегодня всех выручил?',
  'Чья энергия сегодня заразительна?',
]

export const STREAK_MILESTONES = [7, 30, 100] as const
export const SHIELD_STARS = 50
export const TOGETHER_METERS = 100
export const LOCATION_FRESH_MS = 20 * 60_000

export type ManualStatus = {
  kind: StatusKind
  emoji?: string
  setAt: number
}

export type LatestLocation = {
  lat: number
  lon: number
  at: number
  acc?: number
  live?: boolean
  speed?: number
  source: 'app' | 'live'
}

export type PulseUser = {
  id: number
  name: string
  username?: string
  invite: string
  colors: [string, string]
  status?: ManualStatus
  lastActiveAt: number
  /** первое открытие в текущий варшавский день */
  firstOpenDay?: string
  firstOpenAt?: number
  ghost: boolean
  locOptIn: boolean
  location?: LatestLocation
}

export type Friendship = { a: number; b: number; since: number }

export type Ping = {
  id: string
  from: number
  to: number
  kind: PingKind
  at: number
  seen?: boolean
}

export type StreakKind = 'pair' | 'group'

export type Streak = {
  id: string
  kind: StreakKind
  members: number[]
  days: number
  lastDay: string
  today: number[]
  todayDay: string
  /** дни, когда встреча дала x2 */
  boostedDays: string[]
  state: 'active' | 'risk' | 'burned'
  riskUntil?: number
  burnedAt?: number
}

export type Meeting = {
  id: string
  a: number
  b: number
  day: string
  at: number
}

export type DayPoll = {
  day: string
  question: string
  votes: Record<string, number>
  notified: number[]
}

export type ShieldPayment = {
  payload: string
  userId: number
  streakId: string
  status: 'created' | 'paid'
  at: number
}

export type PulseData = {
  users: Record<string, PulseUser>
  friends: Friendship[]
  pings: Ping[]
  streaks: Record<string, Streak>
  meetings: Meeting[]
  polls: Record<string, DayPoll>
  payments: ShieldPayment[]
}

export const EMPTY: PulseData = {
  users: {},
  friends: [],
  pings: [],
  streaks: {},
  meetings: [],
  polls: {},
  payments: [],
}
