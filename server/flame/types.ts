/** Общий огонёк: один объект на двоих. Отдельный модуль, своё хранилище (data/flame.json). */

export const MOODS = ['calm', 'active', 'playful', 'sleepy'] as const
export type Mood = (typeof MOODS)[number]

/** Этапы совместных дней: каждый меняет сам огонёк (цвет, ореол, искры), а не выдаёт значок. */
export const MILESTONES = [1, 3, 7, 14, 30, 50, 100] as const

/** Пороги энергии для уровней 1…7 */
export const LEVELS = [0, 20, 60, 120, 250, 500, 1000] as const

export const ENERGY_SUPPORT = 2
export const ENERGY_JOINT = 10
/** Окно «совместного прикосновения» */
export const TOUCH_WINDOW_MS = 10_000
export const TOUCH_COOLDOWN_MS = 30_000
export const SPARK_MIN_GAP_MS = 600
export const SPARK_WINDOW_MS = 10 * 60_000
export const SPARK_MAX_PER_WINDOW = 60
export const WARMTH_COOLDOWN_MS = 10 * 60_000
export const SPARK_NOTIFY_GAP_MS = 3 * 3600_000
export const MAX_PENDING_PER_USER = 3
export const MAX_FLAMES_PER_USER = 20
export const HISTORY_MAX = 200

export type FlameVisual = 'small' | 'steady' | 'big' | 'special' | 'weak'

export type FlameEventKind =
  | 'born' // создан (ждёт второго)
  | 'joined' // второй присоединился — огонёк зажёгся
  | 'support'
  | 'joint' // оба поддержали за день
  | 'first_joint'
  | 'milestone'
  | 'level'
  | 'spark'
  | 'warmth'
  | 'touch'
  | 'weak'
  | 'revived'
  | 'mood'

export type FlameEvent = { id: string; at: number; kind: FlameEventKind; by?: number; n?: number; mood?: Mood; count?: number; day?: string }

export type FlameMember = { id: number; name: string; joinedAt: number }

/** Сообщение-виджет в личке бота, которое надо держать свежим */
export type ChatWidget = { chat: number; mid: number; kind: 'widget' | 'rich' | 'photo'; at: number }

export type Flame = {
  id: string
  code: string
  createdAt: number
  /** Часовой пояс дня огонька: создатель, на сервере. День = дата в этом поясе. */
  tz: string
  members: FlameMember[]
  status: 'pending' | 'active'
  energy: number
  level: number
  /** Текущая серия совместных дней (на момент lastJoint) */
  jointDays: number
  best: number
  /** Совместных дней всего — по ним этапы */
  total: number
  lastJoint: string | null
  /** день → uid → время поддержки (храним последние дни) */
  days: Record<string, Record<string, number>>
  mood: Mood
  moodBy?: number
  notify: Record<string, boolean>
  taps: Record<string, number>
  burstAt: number
  sparks: Record<string, number[]>
  warmth: Record<string, { at: number; from: number }>
  history: FlameEvent[]
  milestones: number[]
  /** lastJoint, для которого уже записано «ослаб» */
  weakFor?: string | null
  idem: Record<string, { at: number; res: string }>
  notified: Record<string, number>
  widgets: Record<string, ChatWidget>
  rev: number
}

export type FlameData = { flames: Record<string, Flame>; codes: Record<string, string> }
export const EMPTY_FLAME: FlameData = { flames: {}, codes: {} }
