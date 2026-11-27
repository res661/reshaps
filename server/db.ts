import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

export type AutoreplyStatus = 'busy' | 'sleep' | 'road' | 'custom'

export type Settings = {
  unansweredEnabled: boolean
  unansweredHours: number
  testMode: boolean
  autoreply: {
    enabled: boolean
    status: AutoreplyStatus
    customText: string
    cooldownHours: number
    scheduleEnabled: boolean
    from: string
    to: string
  }
}

export type Rights = { canReply: boolean; canDeleteAll: boolean; canRead: boolean; canDeleteSent?: boolean; canEditName?: boolean }

/** Статус внутри Reshaps (для автоответа). Имя в Telegram не меняется */
export type NameStatus = { emoji: string; text: string; until?: number; setAt: number }

export type Owner = {
  id: number
  name: string
  username?: string
  connectionId?: string
  userChatId?: number
  connected: boolean
  rights: Rights
  settings: Settings
  autoreplySent: Record<string, number>
  urgentSent: Record<string, number>
  status?: NameStatus
  /** Устарело: список услуг до категорий (мигрируется в categories) */
  services?: string[]
  /** Категории отзывов автора: у каждой свой рейтинг, список и ссылка */
  categories?: ReviewCategory[]
  /** Прошлая версия могла дописать статус в фамилию — вернули ли настоящее имя */
  nameRestored?: boolean
  /** Недавние свои статусы — плитки для повторного выбора */
  recentStatuses?: Array<{ emoji: string; text: string }>
  /** Закреплённый «Виджет дня» в чате с ботом */
  widget?: { chatId: number; messageId: number; mode: 'widget' | 'message'; last?: string; rev?: number }
}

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
  source: 'business' | 'forward' | 'unanswered' | 'inline' | 'group'
  link?: string
  where?: string
}

export type Thread = {
  ownerId: number
  contactId: number
  name: string
  username?: string
  lastIncomingAt: number
  lastOutgoingAt: number
  nudged: boolean
  muted: boolean
}

export type Party = { id: number; name: string; confirmed: boolean }

export type Deal = {
  id: string
  text: string
  deadline?: number
  deadlineLabel?: string
  inlineMessageId?: string
  creator: Party
  partner?: Party
  status: 'pending' | 'agreed' | 'due' | 'done'
  remindedAt?: number
  createdAt: number
  shares?: string[]
  business?: { connectionId: string; chatId: number; messageId: number }
}

export const ORDER_STEPS = ['Принят', 'В работе', 'Готово', 'Сдано'] as const
export const TASK_STEPS = ['Новое', 'В работе', 'Готово'] as const

export function stepsOf(order: { kind?: 'order' | 'task' }): readonly string[] {
  return order.kind === 'task' ? TASK_STEPS : ORDER_STEPS
}

export type ProjectItem = { text: string; takenBy?: { id: number; name: string }; doneBy?: { id: number; name: string } }

export type Project = {
  id: string
  ownerId: number
  ownerName: string
  title: string
  items: ProjectItem[]
  inlineMessageId?: string
  shares?: string[]
  business?: { connectionId: string; chatId: number; messageId: number }
  createdAt: number
  updatedAt: number
}

export type Note = { id: string; ownerId: number; text: string; tag: string; from?: string; createdAt: number }

export type Order = {
  id: string
  kind?: 'order' | 'task'
  note?: string
  shares?: string[]
  watchers?: number[]
  control?: { chatId: number; messageId: number }
  ownerId: number
  ownerName: string
  title: string
  price?: string
  deadline?: number
  deadlineLabel?: string
  step: number
  clientName?: string
  inlineMessageId?: string
  business?: { connectionId: string; chatId: number; messageId: number }
  remindedAt?: number
  createdAt: number
  updatedAt: number
}

export type ReviewCategory = { id: string; name: string; emoji: string; createdAt: number }

/** Запрос отзыва — живая карточка. Один отзыв на карточку */
export type ReviewRequest = {
  id: string
  ownerId: number
  ownerName: string
  /** Категории на выбор (если категория не задана заранее) */
  categoryIds?: string[]
  categoryId?: string
  /** Устарело: названия услуг до категорий */
  services: string[]
  service?: string
  orderId?: string
  /** draft — ещё не отправлена (инлайн), open — ждёт оценки, done — оценена */
  status: 'draft' | 'open' | 'done'
  reviewId?: string
  inlineMessageId?: string
  business?: { connectionId: string; chatId: number; messageId: number }
  /** Карточка отправлена картинкой: правим через editMessageMedia */
  photo?: boolean
  /** Инлайн-копия — текст с картинкой-превью */
  preview?: boolean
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

/** Человек на живой карточке: только id и имя (для подписи и аватарки), ответ и время */
export type LivePerson = { id: number; name: string; at: number; ans?: 'yes' | 'late' | 'no' }

/** Живая карточка-картинка: «Собираемся?» или «Скинулись» */
export type LiveCard = {
  id: string
  kind: 'meet' | 'chip'
  ownerId: number
  ownerName: string
  title: string
  emoji: string
  tag?: string
  when?: number
  place?: string
  dueAt?: number
  total?: number
  n?: number
  currency?: string
  people: LivePerson[]
  /** «Скинь» один на один: владелец подтвердил, что получил */
  confirmed?: boolean
  status: 'draft' | 'open' | 'done'
  inline: string[]
  business?: { connectionId: string; chatId: number; messageId: number }
  msgs: Array<{ chatId: number; messageId: number; text?: boolean }>
  /** Карточка отправлена картинкой (иначе — текстом) */
  photo?: boolean
  /** Устарело: весь сбор шёл с картинкой-превью */
  preview?: boolean
  /** Инлайн-копии, отправленные вариантом «с картинкой-превью» (тест) */
  previewIds?: string[]
  createdAt: number
  updatedAt: number
}

type Data = {
  owners: Record<string, Owner>
  connections: Record<string, number>
  reminders: Reminder[]
  threads: Record<string, Thread>
  deals: Record<string, Deal>
  orders: Record<string, Order>
  notes: Record<string, Note>
  projects: Record<string, Project>
  /** Черновики инлайн-карточек: живут до выбора результата, переживают перезапуск */
  drafts: Record<string, { at: number; kind: string; data: unknown }>
  /** Сообщения, присланные боту, ждут выбора действия */
  forwards: Record<string, { text: string; name: string; id: number; username?: string; link?: string; at?: number }>
  /** Подготовленные сообщения для WebApp.shareMessage */
  prepared: Record<string, { itemId: string; userId: number; at: number; expiresAt: number }>
  reviewRequests: Record<string, ReviewRequest>
  reviews: Record<string, Review>
  /** Счётчик нажатий по функциям: только «функция → число», без пользователей и текста */
  taps: Record<string, number>
  users: Record<string, User>
  live: Record<string, LiveCard>
}

const FILE = resolve(process.env.DATA_FILE ?? 'data/db.json')

function empty(): Data {
  return { owners: {}, connections: {}, reminders: [], threads: {}, deals: {}, orders: {}, notes: {}, projects: {}, drafts: {}, prepared: {}, forwards: {}, users: {}, reviewRequests: {}, reviews: {}, taps: {}, live: {} }
}

let purgedOnLoad = false

function load(): Data {
  if (!existsSync(FILE)) return empty()
  try {
    const data = { ...empty(), ...(JSON.parse(readFileSync(FILE, 'utf8')) as Partial<Data>) }
    // Приватность: никакого текста чужих переписок в базе — только время и кто писал последним
    for (const t of Object.values(data.threads)) {
      if ('lastIncomingText' in t) purgedOnLoad = true
      delete (t as Record<string, unknown>).lastIncomingText
    }
    // услуги → категории отзывов (одноразово)
    for (const o of Object.values(data.owners)) {
      if (o.services?.length && !o.categories) {
        o.categories = o.services.map((name, i) => ({ id: `c${Date.now().toString(36)}${i}`, name, emoji: '⭐', createdAt: Date.now() }))
        purgedOnLoad = true
      }
      if (o.services) {
        delete o.services
        purgedOnLoad = true
      }
      for (const r of Object.values(data.reviews ?? {})) {
        if (r.ownerId !== o.id || r.categoryId) continue
        const cat = o.categories?.find((c) => c.name.toLowerCase() === r.service.toLowerCase())
        if (cat) {
          r.categoryId = cat.id
          purgedOnLoad = true
        }
      }
    }
    // живые карточки: неотправленные черновики — сутки, остальные — 60 дней
    for (const [k, c] of Object.entries(data.live ?? {})) {
      const age = Date.now() - c.updatedAt
      if ((c.status === 'draft' && age > 24 * 3600_000) || age > 60 * 24 * 3600_000) {
        delete data.live[k]
        purgedOnLoad = true
      }
    }
    return data
  } catch {
    return empty()
  }
}

export const db: Data = load()
// старые записи с текстом переписок сразу перезаписываем на диске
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

const savedListeners: Array<() => void> = []
/** Подписка на сохранение данных (например, обновить виджет) */
export function onSaved(fn: () => void) {
  savedListeners.push(fn)
}

export function flush() {
  mkdirSync(dirname(FILE), { recursive: true })
  const tmp = `${FILE}.tmp`
  writeFileSync(tmp, JSON.stringify(db, null, 1))
  renameSync(tmp, FILE)
  for (const fn of savedListeners) fn()
}

export function newId(): string {
  return Math.random().toString(36).slice(2, 10)
}

export function defaultSettings(): Settings {
  return {
    unansweredEnabled: true,
    unansweredHours: 24,
    testMode: false,
    autoreply: {
      enabled: false,
      status: 'busy',
      customText: '',
      cooldownHours: 3,
      scheduleEnabled: false,
      from: '23:00',
      to: '08:00',
    },
  }
}

export function getOwner(id: number, name = '', username?: string): Owner {
  const key = String(id)
  let owner = db.owners[key]
  if (!owner) {
    owner = {
      id,
      name,
      username,
      connected: false,
      rights: { canReply: false, canDeleteAll: false, canRead: false },
      settings: defaultSettings(),
      autoreplySent: {},
      urgentSent: {},
    }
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

export function threadKey(ownerId: number, contactId: number) {
  return `${ownerId}:${contactId}`
}
