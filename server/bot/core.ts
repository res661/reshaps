/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Deal, Order, Owner, Reminder, Thread } from '../db.ts'
import { ORDER_STEPS, db, getOwner, newId, save, threadKey, touchUser } from '../db.ts'
import { formatWhen } from '../parse.ts'
import { esc, tg, tgSafe } from '../tg.ts'

export const MIN = 60_000
export const HOUR = 60 * MIN

export const state = { botUsername: 'reshapsbot', webappUrl: process.env.WEBAPP_URL ?? '' }

export type Markup = { inline_keyboard: Array<Array<Record<string, unknown>>> }

export function nameOf(u: any): string {
  if (!u) return 'Кто-то'
  return [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || 'Кто-то'
}

export function mention(id: number, name: string) {
  return `<a href="tg://user?id=${id}">${esc(name)}</a>`
}

export function openChatRow(username?: string) {
  return username ? [{ text: 'Открыть чат', url: `https://t.me/${username}` }] : []
}

export function appRow(text = 'Открыть Reshaps') {
  return state.webappUrl ? [{ text, web_app: { url: state.webappUrl } }] : []
}

export function short(text: string, max = 300) {
  const t = text.trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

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

export async function sendOwner(owner: Owner, text: string, markup?: Markup, silent = false) {
  return tgSafe('sendMessage', {
    chat_id: owner.userChatId ?? owner.id,
    text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    disable_notification: silent,
    reply_markup: markup,
  })
}

export function rows(...r: Array<Array<Record<string, unknown>>>): Markup {
  return { inline_keyboard: r.filter((x) => x.length > 0) }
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
      { text: '+1 час', callback_data: `r:s:${rem.id}:60` },
      { text: 'Завтра', callback_data: `r:s:${rem.id}:tm` },
      { text: '✓ Готово', callback_data: `r:done:${rem.id}` },
    ],
    rem.link ? [{ text: 'Открыть сообщение', url: rem.link }] : openChatRow(rem.contactUsername),
  )
}

export async function fireReminder(rem: Reminder) {
  const owner = db.owners[String(rem.ownerId)]
  rem.status = 'sent'
  save()
  if (!owner) return
  const who = rem.contactId ? mention(rem.contactId, rem.contactName) : esc(rem.contactName)
  const head =
    rem.source === 'business' || rem.source === 'unanswered'
      ? `Переписка с ${who}`
      : rem.source === 'group'
        ? `${who}${rem.where ? ` · ${esc(rem.where)}` : ''}`
        : rem.source === 'inline'
          ? rem.where
            ? `Из чата ${esc(rem.where)}`
            : ''
          : rem.contactName && rem.contactName !== 'Заметка'
            ? `От ${who}`
            : ''
  const text = ['⏰ <b>Напоминание</b>', head, `<blockquote>${esc(short(rem.text, 700))}</blockquote>`]
    .filter(Boolean)
    .join('\n')
  await sendOwner(owner, text, reminderMarkup(rem))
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

// ---------- Неотвеченные ----------

export function unansweredThreshold(owner: Owner) {
  return owner.settings.unansweredHours * (owner.settings.testMode ? MIN : HOUR)
}

export function pendingThreads(owner: Owner): Thread[] {
  return Object.values(db.threads).filter(
    (t) => t.ownerId === owner.id && !t.muted && t.lastIncomingAt > t.lastOutgoingAt,
  )
}

export async function nudge(owner: Owner, t: Thread) {
  t.nudged = true
  save()
  const ago = Math.max(1, Math.round((Date.now() - t.lastIncomingAt) / (owner.settings.testMode ? MIN : HOUR)))
  const unit = owner.settings.testMode ? 'мин' : 'ч'
  await sendOwner(
    owner,
    `💬 ${mention(t.contactId, t.name)} ждёт ответа уже ${ago} ${unit}\n<blockquote>${esc(short(t.lastIncomingText, 300))}</blockquote>`,
    rows(
      [
        { text: 'Напомнить через 2 ч', callback_data: `un:r:${t.contactId}` },
        { text: 'Не важно', callback_data: `un:m:${t.contactId}` },
      ],
      openChatRow(t.username),
    ),
  )
}

export function getThread(owner: Owner, chat: any): Thread {
  const key = threadKey(owner.id, chat.id)
  const t = db.threads[key] ?? {
    ownerId: owner.id,
    contactId: chat.id,
    name: nameOf(chat),
    lastIncomingAt: 0,
    lastIncomingText: '',
    lastOutgoingAt: 0,
    nudged: false,
    muted: false,
  }
  t.name = nameOf(chat)
  if (chat.username) t.username = chat.username
  db.threads[key] = t
  return t
}

// ---------- Автоответ ----------

export const AUTOREPLY_TEXT: Record<string, string> = {
  busy: 'Сейчас занят, отвечу чуть позже',
  sleep: 'Сплю 😴 Отвечу утром',
  road: 'В дороге, отвечу как доберусь',
}

export function autoreplyText(owner: Owner) {
  const a = owner.settings.autoreply
  const base = a.status === 'custom' ? a.customText.trim() || AUTOREPLY_TEXT.busy : AUTOREPLY_TEXT[a.status]
  return `${base}\n\nЕсли срочно — нажмите кнопку ниже\n<i>автоответ · @${state.botUsername}</i>`
}

function minutesOf(hhmm: string): number | null {
  const m = hhmm.match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return null
  return Number(m[1]) * 60 + Number(m[2])
}

export function inSchedule(owner: Owner, now = new Date()): boolean {
  const a = owner.settings.autoreply
  if (!a.scheduleEnabled) return true
  const from = minutesOf(a.from)
  const to = minutesOf(a.to)
  if (from === null || to === null || from === to) return true
  const cur = now.getHours() * 60 + now.getMinutes()
  return from < to ? cur >= from && cur < to : cur >= from || cur < to
}

// ---------- Договорились ----------

export const drafts = new Map<string, { kind: 'deal'; deal: Deal } | { kind: 'order'; order: Order }>()

export function dealPartiesStarted(deal: Deal) {
  const a = db.users[String(deal.creator.id)]?.started
  const b = deal.partner ? db.users[String(deal.partner.id)]?.started : false
  return Boolean(a && b)
}

export function renderDeal(deal: Deal): { text: string; markup: Markup } {
  const mark = (ok: boolean) => (ok ? '✅' : '⏳')
  const lines = ['🤝 <b>Договорились</b>', `<blockquote>${esc(deal.text)}</blockquote>`]
  if (deal.deadline) lines.push(`⏰ Срок: ${formatWhen(deal.deadline)}`)
  lines.push('')
  lines.push(`${mark(deal.creator.confirmed)} ${esc(deal.creator.name)}`)
  lines.push(deal.partner ? `${mark(deal.partner.confirmed)} ${esc(deal.partner.name)}` : '⏳ Вторая сторона')
  lines.push('')
  const status = {
    pending: 'Обе стороны жмут ✅, чтобы договориться',
    agreed: deal.deadline ? 'Договорились. Напомню обоим в срок' : 'Договорились',
    due: '⏰ Срок наступил',
    done: '✔️ Выполнено',
  }[deal.status]
  lines.push(`<i>${status}</i>`)
  const bell = dealPartiesStarted(deal)
    ? []
    : [{ text: '🔔 Включить напоминания', url: `https://t.me/${state.botUsername}?start=d_${deal.id}` }]
  let markup: Markup
  if (deal.status === 'pending') markup = rows([{ text: '✅ Подтверждаю', callback_data: `d:ok:${deal.id}` }], bell)
  else if (deal.status === 'done') markup = rows()
  else markup = rows([{ text: '✔️ Выполнено', callback_data: `d:done:${deal.id}` }], deal.deadline ? bell : [])
  return { text: lines.join('\n'), markup }
}

export async function editDealCard(deal: Deal) {
  if (!deal.inlineMessageId) return
  const { text, markup } = renderDeal(deal)
  await tgSafe('editMessageText', {
    inline_message_id: deal.inlineMessageId,
    text,
    parse_mode: 'HTML',
    reply_markup: markup,
    link_preview_options: { is_disabled: true },
  })
}

export async function remindDeal(deal: Deal) {
  deal.remindedAt = Date.now()
  if (deal.status === 'agreed') deal.status = 'due'
  save()
  const text = `⏰ <b>Срок договорённости</b>\n<blockquote>${esc(deal.text)}</blockquote>\nСтороны: ${esc(deal.creator.name)} и ${esc(deal.partner?.name ?? '—')}`
  for (const p of [deal.creator, deal.partner]) {
    if (!p) continue
    if (!db.users[String(p.id)]?.started) continue
    await tgSafe('sendMessage', {
      chat_id: p.id,
      text,
      parse_mode: 'HTML',
      reply_markup: rows([{ text: '✔️ Выполнено', callback_data: `d:done:${deal.id}` }]),
    })
  }
  await editDealCard(deal)
}

// ---------- Заказ ----------

export function renderOrder(order: Order): { text: string; markup: Markup } {
  const lines = [`📦 <b>Заказ</b> · ${esc(order.title)}`]
  if (order.price) lines.push(`💰 ${esc(order.price)}`)
  if (order.deadline) lines.push(`⏰ Срок: ${formatWhen(order.deadline)}`)
  lines.push('')
  ORDER_STEPS.forEach((step, i) => {
    const icon = i < order.step ? '✅' : i === order.step ? (i === ORDER_STEPS.length - 1 ? '🏁' : '🔵') : '⚪'
    lines.push(i === order.step ? `${icon} <b>${step}</b>` : `${icon} ${step}`)
  })
  const d = new Date(order.updatedAt)
  lines.push('')
  lines.push(
    `<i>Обновлено ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} · статус меняет ${esc(order.ownerName)}</i>`,
  )
  const btns: Array<Record<string, unknown>> = []
  if (order.step > 0) btns.push({ text: '↩', callback_data: `o:b:${order.id}` })
  if (order.step < ORDER_STEPS.length - 1)
    btns.push({ text: `▶️ ${ORDER_STEPS[order.step + 1]}`, callback_data: `o:n:${order.id}` })
  return { text: lines.join('\n'), markup: rows(btns) }
}

export async function editOrderCard(order: Order) {
  const { text, markup } = renderOrder(order)
  const common = { text, parse_mode: 'HTML', reply_markup: markup, link_preview_options: { is_disabled: true } }
  if (order.inlineMessageId) await tgSafe('editMessageText', { ...common, inline_message_id: order.inlineMessageId })
  else if (order.business)
    await tgSafe('editMessageText', {
      ...common,
      business_connection_id: order.business.connectionId,
      chat_id: order.business.chatId,
      message_id: order.business.messageId,
    })
}

export async function moveOrder(order: Order, dir: 1 | -1) {
  const next = order.step + dir
  if (next < 0 || next >= ORDER_STEPS.length) return false
  order.step = next
  order.updatedAt = Date.now()
  save()
  await editOrderCard(order)
  return true
}

// ---------- Напоминания из инлайна ----------

export type InlineReminder = { id: string; text: string; dueAt: number; creatorId: number; creatorName: string; created: boolean }
export const inlineReminders = new Map<string, InlineReminder>()

export function isStarted(userId: number) {
  return Boolean(db.users[String(userId)]?.started)
}

export function messageLink(chat: { id: number; username?: string }, messageId: number): string | undefined {
  if (chat.username) return `https://t.me/${chat.username}/${messageId}`
  const id = String(chat.id)
  if (id.startsWith('-100')) return `https://t.me/c/${id.slice(4)}/${messageId}`
  return undefined
}

export function ensureDraft(id: string, inlineMessageId?: string): Deal | Order | null {
  const deal = db.deals[id]
  if (deal) return deal
  const order = db.orders[id]
  if (order) return order
  const draft = drafts.get(id)
  if (!draft) return null
  drafts.delete(id)
  if (draft.kind === 'deal') {
    draft.deal.inlineMessageId = inlineMessageId ?? draft.deal.inlineMessageId
    db.deals[id] = draft.deal
    save()
    return draft.deal
  }
  draft.order.inlineMessageId = inlineMessageId ?? draft.order.inlineMessageId
  db.orders[id] = draft.order
  save()
  return draft.order
}

export { getOwner, touchUser, tg }
