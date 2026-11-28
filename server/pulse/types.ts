/** Друзья, орбиты, сигналы, миссии. Гео и радар убраны. */

export const STATUS_KINDS = ['sleep', 'transit', 'study', 'free'] as const
export type StatusKind = (typeof STATUS_KINDS)[number]

export const STATUS_META: Record<StatusKind, { label: string; emoji: string }> = {
  sleep: { label: 'Сплю', emoji: '😴' },
  transit: { label: 'В пути', emoji: '🚗' },
  study: { label: 'Учёба', emoji: '📚' },
  free: { label: 'Свободен', emoji: '🌿' },
}

export const PRESENCE_KINDS = ['online', 'idle', 'dnd', 'invisible'] as const
export type PresenceKind = (typeof PRESENCE_KINDS)[number]
export const PRESENCE_META: Record<PresenceKind, { label: string; color: string }> = {
  online: { label: 'На связи', color: '#34C759' },
  idle: { label: 'Отошёл', color: '#FFCC00' },
  dnd: { label: 'Не беспокоить', color: '#FF3B30' },
  invisible: { label: 'Невидимка', color: '#8E8E93' },
}

export const PING_KINDS = ['sticker', 'poke', 'pat'] as const
export type PingKind = (typeof PING_KINDS)[number]

/** Космические имена сигналов. Ключи прежние, чтобы не ломать записи. */
export const PING_META: Record<PingKind, { label: string; emoji: string; verb: string }> = {
  sticker: { label: 'Вспышка', emoji: '✨', verb: 'отправил тебе вспышку' },
  poke: { label: 'Импульс', emoji: '📡', verb: 'послал импульс' },
  pat: { label: 'Притяжение', emoji: '🪐', verb: 'притянул тебя' },
}

export const POLL_QUESTIONS = [
  'Кто сегодня звезда компании?',
  'С кем сегодня была самая тёплая орбита?',
  'Чей сигнал сегодня самый яркий?',
  'Кто сегодня всех выручил?',
  'Кто сегодня держит курс?',
]

export const SHIELD_STARS = 50

export const ORBIT_LEVELS = [
  { id: 'sputnik', name: 'Спутник', min: 0 },
  { id: 'planet', name: 'Планета', min: 7 },
  { id: 'star', name: 'Звезда', min: 30 },
  { id: 'galaxy', name: 'Галактика', min: 100 },
] as const

export type OrbitLevel = (typeof ORBIT_LEVELS)[number]

export type ManualStatus = {
  kind: StatusKind
  emoji?: string
  setAt: number
}

export type PulseUser = {
  id: number
  name: string
  username?: string
  photoUrl?: string
  invite: string
  colors: [string, string]
  status?: ManualStatus
  presence?: PresenceKind
  lastActiveAt: number
  firstOpenDay?: string
  firstOpenAt?: number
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

export type Streak = {
  id: string
  kind: 'pair'
  members: number[]
  days: number
  lastDay: string
  today: number[]
  todayDay: string
  state: 'active' | 'risk' | 'burned'
  riskUntil?: number
  burnedAt?: number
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

export type PairMission = {
  day: string
  pairId: string
  question: { text: string; options: [string, string] }
  /** uid → индекс ответа */
  answers: Record<string, number>
  /** uid → индекс, которым угадывают ответ друга */
  guesses: Record<string, number>
}

export type PulseData = {
  users: Record<string, PulseUser>
  friends: Friendship[]
  pings: Ping[]
  streaks: Record<string, Streak>
  polls: Record<string, DayPoll>
  payments: ShieldPayment[]
  missions: Record<string, PairMission>
}

export const EMPTY: PulseData = {
  users: {},
  friends: [],
  pings: [],
  streaks: {},
  polls: {},
  payments: [],
  missions: {},
}
