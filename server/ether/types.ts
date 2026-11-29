/** Рестайм: короткоживущие посты. После истечения — жёсткое удаление. */

export const LIFETIME_HOURS = [1, 2, 6, 24] as const
export type LifetimeHours = (typeof LIFETIME_HOURS)[number]

/** 5⭐ продлевают жизнь поста на 1 час. Звёзды идут приложению, вывода нет. */
export const STARS_PER_HOUR = 5
export const MAX_TEXT = 500
export const MAX_POSTS_PER_HOUR = 5
export const REPORTS_TO_DELETE = 5

/** Причины жалобы. Храним короткий id, не свободный текст. */
export const REPORT_REASONS = [
  { id: 'spam', label: 'Спам' },
  { id: 'abuse', label: 'Оскорбления/травля' },
  { id: 'adult', label: '18+' },
  { id: 'violence', label: 'Насилие' },
  { id: 'fraud', label: 'Мошенничество' },
  { id: 'privacy', label: 'Личные данные' },
  { id: 'other', label: 'Другое' },
] as const
export type ReportReasonId = (typeof REPORT_REASONS)[number]['id']

export type EtherReport = {
  postId: string
  reporterId: number
  reason: ReportReasonId
  ts: number
}
export const MAX_FEED = 80
export const TIP_AMOUNTS = [5, 15, 50] as const
export const MAX_COMMENT = 240
export const MAX_COMMENTS = 80
export const MAX_COMMENTS_PER_HOUR = 20
export const MAX_PHOTO = 2_000_000
export const LAST_CHANCE_MS = 10 * 60_000
export const HALL_MS = 24 * 3600_000

/** Сжигание анонимного поста: 10⭐ = −30 минут, один раз с человека. Не в первые и не в последние 10 минут. */
/** самый дешёвый уровень — для старых клиентов */
export const BURN_STARS = 10
export const BURN_MS = 30 * 60_000
export const BURN_GUARD_MS = 10 * 60_000
export const REACTION_GOALS = [3, 10, 25] as const

/**
 * Время поста: все ручки прототипа здесь.
 * Плюс-реакция/лайк добавляет время ОДИН раз с человека на пост (снятие не отнимает, повтор не добавляет).
 * Негативные реакции на время не влияют. Убавляет только сжигание.
 */
export const REACTION_LIFE = {
  /** первая положительная реакция человека на пост */
  positiveMs: 60_000,
  /** потолок прибавки от реакций на пост */
  maxPlusMs: 60 * 60_000,
} as const

/** Сжигание: один раз с человека, на выбор — дороже значит больнее. */
/**
 * t680 · Буст: пост закреплён выше в «Ленте» и «Топе» на N часов.
 * «Буст профиля» — одна покупка поднимает ВСЕ твои живые посты. Все цены — здесь.
 */
export const PROMO = {
  post: [{ hours: 1, stars: 25 }, { hours: 3, stars: 60 }, { hours: 12, stars: 150 }],
  profile: [{ hours: 1, stars: 75 }, { hours: 3, stars: 180 }, { hours: 12, stars: 450 }],
} as const
export type PromoTier = { hours: number; stars: number }

export const MAX_PHOTOS = 4
/** опросы как в Telegram */
export const POLL = { minOptions: 2, maxOptions: 10, maxLen: 100 } as const
export const VIEW_CAP = 5000

export const BURN_TIERS = [
  { minutes: 30, stars: 10 },
  { minutes: 45, stars: 15 },
  { minutes: 50, stars: 20 },
] as const

/** Свободные реакции: личные и анонимные посты. Каналам — нельзя. */
export const FREE_REACTIONS = ['❤️', '🔥', '😂', '👍', '👎', '🤡', '💩'] as const
export type FreeReaction = (typeof FREE_REACTIONS)[number]

/** Платные реакции за Stars — только посты каналов. */
export const STAR_REACTIONS = [
  { emoji: '⭐', stars: 1 },
  { emoji: '🔥', stars: 5 },
  { emoji: '💎', stars: 15 },
] as const
export type StarReaction = (typeof STAR_REACTIONS)[number]['emoji']

export type EtherComment = {
  id: string
  authorId: number
  text: string
  at: number
  anon?: boolean
}

export type EtherAuthor =
  | { kind: 'user'; id: number }
  | { kind: 'anon'; id: number }
  | { kind: 'channel'; channelId: number }

export type EtherPost = {
  id: string
  text: string
  createdAt: number
  lifetimeHours: LifetimeHours
  /** дополнительные часы от чаевых */
  extraHours: number
  expiresAt: number
  author: EtherAuthor
  likes: number[]
  stars: number
  reports: number[]
  comments?: EtherComment[]
  photo?: string
  /** свободные реакции: emoji → user ids */
  reactions?: Record<string, number[]>
  /** платные реакции за Stars: emoji → user ids */
  starReactions?: Record<string, number[]>
  /** сожжённые миллисекунды жизни */
  burnMs?: number
  /** кто уже сжигал этот пост (один раз с человека) */
  burnedBy?: number[]
  /** буст: до этого момента пост закреплён выше в «Ленте» и «Топе» */
  promoUntil?: number
  /** альбом: до 4 фото (первое дублируется в photo для старых клиентов) */
  photos?: string[]
  /** опрос (только анонимные посты): варианты и голоса userId → индекс; кто как голосовал, никому не отдаём */
  poll?: { options: string[]; votes: Record<string, number> }
  /** просмотры: уникальные зрители (до VIEW_CAP id) и общий счётчик */
  views?: number
  viewedBy?: number[]
  /** подарок времени от реакций: u:<id> → мс; выдаётся один раз и не забирается */
  reactMs?: Record<string, number>
  /** последний порог реакций, о котором уже уведомили */
  reactionGoal?: number
  expireNotified?: boolean
}

export type EtherChannel = {
  id: number
  title: string
  username?: string
  ownerId: number
  connectedAt: number
  botAdmin: boolean
}

export type EtherTip = {
  payload: string
  userId: number
  postId: string
  stars: number
  status: 'created' | 'paid'
  at: number
  kind?: 'boost' | 'react' | 'burn' | 'credit' | 'promo' | 'promoall'
  emoji?: string
  /** уровень сжигания, минут */
  minutes?: number
  /** буст: на сколько часов */
  hours?: number
}

export type EtherHall = {
  post: EtherPost
  extraHours: number
  crownedAt: number
  until: number
  day: string
}

export type EtherNotice = {
  id: string
  userId: number
  kind: 'expire' | 'extend' | 'burn' | 'reactions' | 'comment'
  text: string
  postId?: string
  at: number
  read?: boolean
  dm?: boolean
}

export type EtherEvent = {
  id: string
  postId: string
  kind: 'extend' | 'burn'
  at: number
  hours?: number
  minutes?: number
  by?: number
}

export type EtherPick = {
  id: string
  channelId: number
  userId: number
  messageId?: number
  kind: 'photo' | 'text'
  text: string
  photo?: string
  date: number
  source: 'forward' | 'channel_post'
  link?: string
}

export type EtherData = {
  posts: EtherPost[]
  channels: Record<string, EtherChannel>
  tips: EtherTip[]
  hall: EtherHall | null
  notices: EtherNotice[]
  events: EtherEvent[]
  follows: Record<string, number[]>
  credits: Record<string, number>
  picks: Record<string, EtherPick[]>
  reportLog: EtherReport[]
}

export const EMPTY: EtherData = { posts: [], channels: {}, tips: [], hall: null, notices: [], events: [], follows: {}, credits: {}, picks: {}, reportLog: [] }
