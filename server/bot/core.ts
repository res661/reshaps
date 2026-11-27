/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Reminder } from '../db.ts'
import { db, newId, save } from '../db.ts'
import { esc, tgSafe } from '../tg.ts'

export const MIN = 60_000
export const HOUR = 60 * MIN

export const state = { botUsername: 'reshapsbot', webappUrl: process.env.WEBAPP_URL ?? '', mainApp: false, shortName: process.env.APP_SHORTNAME ?? '' }

/** Ссылка, которая открывает мини-приложение сразу на нужной странице.
 *  1) t.me/<bot>/<shortname>?startapp= — если в BotFather создан Web App (/newapp) и APP_SHORTNAME задан
 *  2) t.me/<bot>?startapp= — если включено Main Mini App
 *  3) t.me/<bot>?start= — запасной путь: бот пришлёт кнопку «Открыть» */
export function appLink(param: string) {
  const bot = state.botUsername
  if (/^[A-Za-z0-9_]{3,30}$/.test(state.shortName)) return `https://t.me/${bot}/${state.shortName}?startapp=${param}`
  if (state.mainApp) return `https://t.me/${bot}?startapp=${param}`
  return `https://t.me/${bot}?start=${param}`
}

export const linkMode = () => (/^[A-Za-z0-9_]{3,30}$/.test(state.shortName) ? 'shortname' : state.mainApp ? 'main' : 'start')

export type Markup = { inline_keyboard: Array<Array<Record<string, unknown>>> }

export function nameOf(u: any): string {
  if (!u) return 'Кто-то'
  return [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || 'Кто-то'
}

export function mention(id: number, name: string) {
  return `<a href="tg://user?id=${id}">${esc(name)}</a>`
}

/** Кнопка мини-приложения (опционально — сразу на нужный экран) */
export function appRow(text = 'Открыть Reshaps', query = '') {
  if (!state.webappUrl) return []
  const url = query ? `${state.webappUrl.replace(/\/$/, '')}/?${query}` : state.webappUrl
  return [{ text, web_app: { url } }]
}

export function short(text: string, max = 300) {
  const t = text.trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

/** Текст сообщения, присланного боту: для напоминания или «Сохранённого» */
export function describe(msg: any): string {
  if (!msg) return ''
  if (msg.text) return msg.text
  const cap = msg.caption ? ` ${msg.caption}` : ''
  if (msg.photo) return `📷 Фото${cap}`
  if (msg.voice) return '🎤 Голосовое'
  if (msg.video_note) return '⏺ Кружок'
  if (msg.video) return `🎬 Видео${cap}`
  if (msg.sticker) return `${msg.sticker.emoji ?? ''} Стикер`
  if (msg.document) return `📎 ${msg.document.file_name ?? 'Файл'}${cap}`
  if (msg.audio) return '🎵 Аудио'
  if (msg.location) return '📍 Геопозиция'
  if (msg.contact) return '👤 Контакт'
  if (msg.poll) return `📊 ${msg.poll.question}`
  return 'Сообщение'
}

export function rows(...r: Array<Array<Record<string, unknown>>>): Markup {
  return { inline_keyboard: r.filter((x) => x.length > 0) }
}

/** Пишем только в чат с ботом */
export async function sendOwner(ownerId: number, text: string, markup?: Markup, silent = false) {
  return tgSafe('sendMessage', {
    chat_id: ownerId,
    text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    disable_notification: silent,
    reply_markup: markup,
  })
}

export function isStarted(userId: number) {
  return Boolean(db.users[String(userId)]?.started)
}

// ---------- Напоминания ----------

export function addReminder(r: Omit<Reminder, 'id' | 'createdAt' | 'status'>): Reminder {
  const rem: Reminder = { ...r, id: newId(), createdAt: Date.now(), status: 'active' }
  db.reminders.push(rem)
  save()
  return rem
}

export function reminderMarkup(rem: Reminder): Markup {
  return rows(
    [
      { text: '+15м', callback_data: `r:s:${rem.id}:15` },
      { text: '+1ч', callback_data: `r:s:${rem.id}:60` },
      { text: 'Завтра', callback_data: `r:s:${rem.id}:tm` },
      { text: '✓', callback_data: `r:done:${rem.id}` },
    ],
    rem.contactUsername ? [{ text: 'Открыть чат', url: `https://t.me/${rem.contactUsername}` }] : [],
  )
}

export async function fireReminder(rem: Reminder) {
  rem.status = 'sent'
  save()
  if (!db.owners[String(rem.ownerId)]) return
  const who = rem.contactId ? mention(rem.contactId, rem.contactName) : esc(rem.contactName)
  const head = rem.contactName && rem.contactName !== 'Заметка' ? `от ${who}` : ''
  const body = short(rem.text, 700)
  const text =
    body.length <= 80
      ? [`⏰ <b>${esc(body)}</b>`, head ? `<i>${head}</i>` : ''].filter(Boolean).join('\n')
      : [`⏰ <b>Напоминание</b>${head ? ` · <i>${head}</i>` : ''}`, `<blockquote expandable>${esc(body)}</blockquote>`].join('\n')
  await sendOwner(rem.ownerId, text, reminderMarkup(rem))
}

export function snoozeTarget(arg: string): number {
  if (arg === 'ev') {
    const d = new Date()
    d.setHours(19, 0, 0, 0)
    if (d.getTime() <= Date.now() + 5 * MIN) d.setDate(d.getDate() + 1)
    return d.getTime()
  }
  if (arg === 'tm') {
    const d = new Date(Date.now() + 24 * HOUR)
    d.setHours(10, 0, 0, 0)
    return d.getTime()
  }
  return Date.now() + Number(arg) * MIN
}
