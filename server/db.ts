import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

export type Owner = {
  id: number
  name: string
  username?: string
  /** Категории отзывов автора: у каждой свой рейтинг, список и ссылка */
  categories?: ReviewCategory[]
  /** Часовой пояс из приложения (Intl), для стриков */
  tz?: string
  /** Вечернее напоминание про стрики (по умолчанию да) */
  streakRemind?: boolean
}

/** Поля прошлых версий (личка, автоответ, статус, виджет) — удаляются при загрузке */
const OBSOLETE_OWNER = ['connectionId', 'userChatId', 'connected', 'rights', 'settings', 'autoreplySent', 'urgentSent', 'status', 'nameRestored', 'recentStatuses', 'widget', 'services']

export type Reminder = {
  id: string
  ownerId: number
  contactId: number
  contactName: string
  contactUsername?: string
  text: string
  dueAt: number
  createdAt: number
  status: 'active' | 'sent' | 'done'
  source: 'forward' | 'app'
}

export type Note = { id: string; ownerId: number; text: string; tag: string; from?: string; createdAt: number }

export type ReviewCategory = { id: string; name: string; emoji: string; createdAt: number }

/** Ссылка «Оценить» (t.me/<бот>?start=review_<id>). Одна ссылка — один отзыв */
export type ReviewRequest = {
  id: string
  ownerId: number
  ownerName: string
  /** Категории на выбор (если категория не задана заранее) */
  categoryIds?: string[]
  categoryId?: string
  service?: string
  /** open — ждёт оценки, done — оценена */
  status: 'open' | 'done'
  reviewId?: string
  createdAt: number
}

export type Review = {
  id: string
  ownerId: number
  requestId: string
  categoryId?: string
  service: string
  stars: number
  comment?: string
  authorId: number
  authorName: string
  createdAt: number
}

export type User = { id: number; name: string; started: boolean }

export type Member = { id: number; name: string }
export type CardKind = 'list' | 'spy' | 'quiz' | 'poll' | 'test' | 'mood' | 'streak'
export type Question = { q: string; options: string[]; correct?: number }
/**
 * Живая карточка. Храним только то, что нужно для отрисовки: имена нажавших, их выбор.
 * Чужих сообщений нет — карточка видит лишь нажатия кнопок.
 */
/** Общее пространство: страница для человека или компании со всеми общими карточками */
export type Space = {
  id: string
  ownerId: number
  title: string
  emoji: string
  theme: string
  kind: 'person' | 'group'
  members: Member[]
  cards: string[]
  createdAt: number
  updatedAt: number
}

export type LiveCard = {
  id: string
  /** пространство, в котором создана карточка */
  spaceId?: string
  /** открыли по ссылке — видят карточку у себя в «Моих» (только id) */
  followers?: number[]
  kind: CardKind
  ownerId: number
  ownerName: string
  title: string
  emoji: string
  theme: string
  /** inline_message_id всех копий карточки в чатах */
  inline: string[]
  /** Как отправлена: картинкой или текстом (все копии одинаковые) */
  media?: 'photo' | 'text'
  createdAt: number
  updatedAt: number
  closed?: boolean
  members: Member[]
  // list
  items?: Array<{ text: string; by?: Member; done?: boolean }>
  // spy / quiz
  phase?: 'lobby' | 'play' | 'vote' | 'end'
  round?: number
  location?: string
  spyId?: number
  /** голоса: кто → за кого/какой вариант (на карточке — только счётчики) */
  votes?: Record<string, number>
  // quiz / test
  questions?: Question[]
  qIndex?: number
  answers?: Record<string, number[]>
  // poll
  question?: string
  pollMode?: 'members' | 'names'
  options?: string[]
  bank?: boolean
  // mood
  presets?: Array<{ emoji: string; text: string }>
  moods?: Record<string, { emoji: string; text: string; at: number }>
  // streak
  tz?: string
  startDay?: string
  joined?: Record<string, string>
  checkins?: Record<string, number[]>
  frozen?: Record<string, boolean>
  rolled?: string
  best?: number
  reminded?: Record<string, string>
  /** день/час последней перерисовки (обратный отсчёт и полночь) */
  drawn?: string
}

type Data = {
  owners: Record<string, Owner>
  reminders: Reminder[]
  notes: Record<string, Note>
  /** Сообщения, присланные боту, ждут выбора действия (сутки) */
  forwards: Record<string, { text: string; name: string; id: number; username?: string; at?: number }>
  reviewRequests: Record<string, ReviewRequest>
  /** Живые карточки из приложения (списки, игры, опросы, тесты, настроение) */
  cards: Record<string, LiveCard>
  spaces: Record<string, Space>
  reviews: Record<string, Review>
  /** Счётчик нажатий по функциям: только «функция → число», без пользователей и текста */
  taps: Record<string, number>
  users: Record<string, User>
}

const KEYS = ['owners', 'reminders', 'notes', 'forwards', 'reviewRequests', 'reviews', 'taps', 'users', 'cards', 'spaces'] as const

const FILE = resolve(process.env.DATA_FILE ?? 'data/db.json')

function empty(): Data {
  return { owners: {}, reminders: [], notes: {}, forwards: {}, reviewRequests: {}, reviews: {}, taps: {}, users: {}, cards: {}, spaces: {} }
}

let purgedOnLoad = false

function load(): Data {
  if (!existsSync(FILE)) return empty()
  try {
    const raw = JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, unknown>
    const data = empty() as Record<string, unknown>
    for (const k of KEYS) if (raw[k] !== undefined) data[k] = raw[k]
    // Приложение без чатов: старые разделы (лички, карточки в чатах, договорённости) больше не храним
    if (Object.keys(raw).some((k) => !(KEYS as readonly string[]).includes(k))) purgedOnLoad = true
    const d = data as Data
    for (const o of Object.values(d.owners) as Array<Owner & { services?: string[] }>) {
      // услуги → категории отзывов (одноразово)
      if (o.services?.length && !o.categories)
        o.categories = o.services.map((name, i) => ({ id: `c${Date.now().toString(36)}${i}`, name, emoji: '⭐', createdAt: Date.now() }))
      for (const f of OBSOLETE_OWNER)
        if (f in o) {
          delete (o as Record<string, unknown>)[f]
          purgedOnLoad = true
        }
    }
    // напоминания из личек и групп (цитаты чужих сообщений) — удаляем; свои инлайн-напоминания остаются
    const before = d.reminders.length
    d.reminders = d.reminders.filter((r) => ['forward', 'app', 'inline'].includes(r.source as string))
    for (const r of d.reminders as Array<Reminder & Record<string, unknown>>) {
      if ((r.source as string) === 'inline') r.source = 'app'
      delete r.link
      delete r.where
    }
    if (d.reminders.length !== before) purgedOnLoad = true
    for (const [k, r] of Object.entries(d.reviewRequests) as Array<[string, ReviewRequest & Record<string, unknown>]>) {
      if ((r.status as string) === 'draft' && !r.reviewId) {
        delete d.reviewRequests[k]
        purgedOnLoad = true
        continue
      }
      for (const f of ['inlineMessageId', 'business', 'photo', 'preview', 'orderId', 'services'])
        if (f in r) {
          delete r[f]
          purgedOnLoad = true
        }
    }
    return d
  } catch {
    return empty()
  }
}

export const db: Data = load()
// устаревшие разделы сразу убираем с диска
if (purgedOnLoad) setTimeout(() => flush(), 0)

let timer: NodeJS.Timeout | null = null
export function save() {
  if (timer) return
  timer = setTimeout(() => {
    timer = null
    flush()
  }, 300)
}

/** Счётчик нажатий: ключ функции → число. Без id пользователей и текста */
const TAP_KEY = /^[a-z][a-z0-9_.:-]{0,39}$/
export function countTap(key: string) {
  if (!TAP_KEY.test(key)) return
  if (!(key in db.taps) && Object.keys(db.taps).length >= 300) return
  db.taps[key] = (db.taps[key] ?? 0) + 1
  save()
}

export function flush() {
  mkdirSync(dirname(FILE), { recursive: true })
  const tmp = `${FILE}.tmp`
  writeFileSync(tmp, JSON.stringify(db, null, 1))
  renameSync(tmp, FILE)
}

export function newId(): string {
  return Math.random().toString(36).slice(2, 10)
}

export function getOwner(id: number, name = '', username?: string): Owner {
  const key = String(id)
  let owner = db.owners[key]
  if (!owner) {
    owner = { id, name, username }
    db.owners[key] = owner
    save()
  }
  if (name) owner.name = name
  if (username) owner.username = username
  return owner
}

export function touchUser(id: number, name: string, started?: boolean): User {
  const key = String(id)
  const user = db.users[key] ?? { id, name, started: false }
  user.name = name || user.name
  if (started) user.started = true
  db.users[key] = user
  save()
  return user
}
