/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Deal, Order, Owner, Project, Reminder, Thread } from '../db.ts'
import { db, getOwner, newId, save, stepsOf, threadKey, touchUser } from '../db.ts'
import { formatWhen } from '../parse.ts'
import { esc, tg, tgSafe } from '../tg.ts'

export const MIN = 60_000
export const HOUR = 60 * MIN

export const state = { botUsername: 'reshapsbot', webappUrl: process.env.WEBAPP_URL ?? '', hasMainApp: false }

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

export function appRow(text = 'Открыть Reshaps', query = '') {
  if (!state.webappUrl) return []
  const url = query ? `${state.webappUrl.replace(/\/$/, '')}/?${query}` : state.webappUrl
  return [{ text, web_app: { url } }]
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
      { text: '+15м', callback_data: `r:s:${rem.id}:15` },
      { text: '+1ч', callback_data: `r:s:${rem.id}:60` },
      { text: 'Завтра', callback_data: `r:s:${rem.id}:tm` },
      { text: '✓', callback_data: `r:done:${rem.id}` },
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
      ? `переписка с ${who}`
      : rem.source === 'group'
        ? `${who}${rem.where ? ` · ${esc(rem.where)}` : ''}`
        : rem.source === 'inline'
          ? rem.where
            ? esc(rem.where)
            : ''
          : rem.contactName && rem.contactName !== 'Заметка'
            ? `от ${who}`
            : ''
  const body = short(rem.text, 700)
  const text =
    body.length <= 80
      ? [`⏰ <b>${esc(body)}</b>`, head ? `<i>${head}</i>` : ''].filter(Boolean).join('\n')
      : [`⏰ <b>Напоминание</b>${head ? ` · <i>${head}</i>` : ''}`, `<blockquote expandable>${esc(body)}</blockquote>`].join('\n')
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
    `💬 ${mention(t.contactId, t.name)} ждёт ответа · ${ago} ${unit}`,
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
  const st = owner.status
  const STATUS_REPLY: Record<string, string> = {
    'в дороге': 'Отвечу, как доберусь',
    'сплю': 'Отвечу утром',
    'играю': 'Отвечу после катки',
    'работаю': 'Отвечу, как освобожусь',
  }
  // активный статус в имени задаёт текст автоответа
  const base = st
    ? `${st.emoji ? `${st.emoji} ` : ''}${st.text.charAt(0).toUpperCase()}${st.text.slice(1)}. ${STATUS_REPLY[st.text.toLowerCase()] ?? 'Отвечу чуть позже'}`
    : a.status === 'custom'
      ? a.customText.trim() || AUTOREPLY_TEXT.busy
      : AUTOREPLY_TEXT[a.status]
  return `${base}\n\n<i>Если срочно — нажмите «Срочно»</i>`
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

type Draft = { kind: 'deal'; deal: Deal } | { kind: 'order'; order: Order } | { kind: 'project'; project: Project }
/** Черновики хранятся в db.json, чтобы карточка, отправленная до перезапуска, не «устаревала» */
export const drafts = {
  get(id: string): Draft | undefined {
    return db.drafts[id]?.data as Draft | undefined
  },
  set(id: string, d: Draft) {
    db.drafts[id] = { at: Date.now(), kind: d.kind, data: d }
    const keys = Object.keys(db.drafts)
    if (keys.length > 400) {
      const old = keys.sort((a, b) => db.drafts[a].at - db.drafts[b].at).slice(0, keys.length - 300)
      for (const k of old) delete db.drafts[k]
    }
    save()
  },
  delete(id: string) {
    delete db.drafts[id]
  },
  get size() {
    return Object.keys(db.drafts).length
  },
}

export function dealPartiesStarted(deal: Deal) {
  const a = db.users[String(deal.creator.id)]?.started
  const b = deal.partner ? db.users[String(deal.partner.id)]?.started : false
  return Boolean(a && b)
}

export function renderDeal(deal: Deal): { text: string; markup: Markup } {
  const status = {
    pending: '🟡 <b>Ждём подтверждения</b>',
    agreed: '🟢 <b>Договорились</b>',
    due: '🔴 <b>Срок наступил</b>',
    done: '✔️ <b>Выполнено</b>',
  }[deal.status]
  const party = (p?: { name: string; confirmed: boolean }) =>
    p ? `${p.confirmed ? '✅' : '⏳'} ${esc(p.name)}${p.confirmed ? '' : ' — ждём'}` : '⏳ Вторая сторона — ждём'
  const lines = [
    `🤝 <b>${esc(deal.text)}</b>`,
    deal.deadline ? `⏰ до ${formatWhen(deal.deadline)}` : '',
    `<blockquote>${party(deal.creator)}\n${party(deal.partner)}</blockquote>`,
    status,
  ].filter(Boolean)
  let markup: Markup
  if (deal.status === 'pending') markup = rows([{ text: '✅ Подтверждаю', callback_data: `d:ok:${deal.id}` }, ...openRow(deal.id)])
  else if (deal.status === 'done') markup = rows(openRow(deal.id))
  else markup = rows([{ text: '✔️ Выполнено', callback_data: `d:done:${deal.id}` }, ...openRow(deal.id)])
  return { text: lines.join('\n'), markup }
}

export function dealControlMarkup(deal: Deal): Markup {
  return rows(
    deal.status !== 'done' && deal.status !== 'pending' ? [{ text: '✔️ Выполнено', callback_data: `d:done:${deal.id}` }] : [],
    [{ text: '📤 Отправить в чат', switch_inline_query: `#${deal.id}` }],
  )
}

export async function editDealCard(deal: Deal) {
  const { text, markup } = renderDeal(deal)
  if (deal.business)
    await tgSafe('editMessageText', {
      business_connection_id: deal.business.connectionId,
      chat_id: deal.business.chatId,
      message_id: deal.business.messageId,
      text,
      parse_mode: 'HTML',
      reply_markup: markup,
      link_preview_options: { is_disabled: true },
    })
  const ids = [deal.inlineMessageId, ...(deal.shares ?? [])].filter(Boolean) as string[]
  for (const id of [...new Set(ids)]) {
    await tgSafe('editMessageText', {
      inline_message_id: id,
      text,
      parse_mode: 'HTML',
      reply_markup: markup,
      link_preview_options: { is_disabled: true },
    })
  }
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

export type CardMode = 'control' | 'share' | 'inline'

function hhmm(ts: number) {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function openUrl(id: string) {
  return state.hasMainApp
    ? `https://t.me/${state.botUsername}?startapp=c_${id}`
    : `https://t.me/${state.botUsername}?start=c_${id}`
}

export function openRow(id: string) {
  return [{ text: 'Открыть', url: openUrl(id) }]
}

const ORDER_ICONS = ['📥', '🛠', '✅', '🏁']
const TASK_ICONS = ['🆕', '🛠', '✅']

/** «создано» пока карточку никуда не отправили, потом «обновлено» — так первая правка после отправки всегда меняет текст */
function stamp(x: { updatedAt: number; inlineMessageId?: string; shares?: string[]; business?: unknown }) {
  const sent = Boolean(x.inlineMessageId || x.business || (x.shares ?? []).length)
  return `${sent ? 'обновлено' : 'создано'} ${hhmm(x.updatedAt)}`
}

function bar(done: number, total: number) {
  return `${'▰'.repeat(done)}${'▱'.repeat(Math.max(0, total - done))}`
}

export function renderOrder(order: Order, mode: CardMode = 'inline'): { text: string; markup: Markup } {
  const steps = stepsOf(order)
  const isTask = order.kind === 'task'
  const icon = (isTask ? TASK_ICONS : ORDER_ICONS)[order.step] ?? '•'
  const last = order.step === steps.length - 1
  const path = steps.map((st, i) => (i < order.step ? `✓ ${st}` : i === order.step ? `<b>${st}</b>` : st)).join('  ›  ')
  const lines = [`${isTask ? '📋' : '📦'} <b>${esc(order.title)}</b>`, `${icon} <b>${steps[order.step]}</b> · ${order.step + 1} из ${steps.length}`, `<blockquote>${path}</blockquote>`]
  if (order.note) lines.push(`📝 ${esc(order.note)}`)
  const meta = [order.price ? `💰 ${esc(order.price)}` : '', order.deadline ? `⏰ до ${formatWhen(order.deadline)}` : ''].filter(Boolean)
  if (meta.length) lines.push(meta.join('  ·  '))
  // отзыв по готовому заказу: звёзды прямо в карточке, один отзыв на заказ
  const req = Object.values(db.reviewRequests).find((r) => r.orderId === order.id)
  const review = req?.reviewId ? db.reviews[req.reviewId] : undefined
  if (review) lines.push(`${'⭐'.repeat(review.stars)} <b>Оценка клиента</b>${review.comment ? `\n<blockquote>${esc(review.comment)}</blockquote>` : ''}`)
  lines.push(`<i>${esc(order.ownerName)} · ${stamp(order)}</i>`)
  const rate = !isTask && last && !review && mode !== 'control' ? [1, 2, 3, 4, 5].map((n) => ({ text: `${n}⭐`, callback_data: `rv:or:${order.id}:${n}` })) : []
  const nav: Array<Record<string, unknown>> = []
  if (order.step > 0) nav.push({ text: '↩', callback_data: `o:b:${order.id}` })
  if (!last) nav.push({ text: `▶️ ${steps[order.step + 1]}`, callback_data: `o:n:${order.id}` })
  let markup: Markup
  if (mode === 'share') markup = rows(rate, [{ text: '🔔 Следить', callback_data: `w:${order.id}` }, ...openRow(order.id)])
  else if (mode === 'control')
    markup = rows(nav, [
      { text: '📝 Заметка', callback_data: `o:note:${order.id}` },
      { text: '📤 Отправить в чат', switch_inline_query: `#${order.id}` },
    ])
  else markup = rows(rate, [...nav, ...openRow(order.id)])
  if (rate.length) lines.splice(lines.length - 1, 0, '⭐ <b>Оцени работу</b> — нажми на звёзды')
  return { text: lines.join('\n'), markup }
}

export async function editOrderCard(order: Order) {
  const edit = async (params: Record<string, unknown>, mode: CardMode) => {
    const { text, markup } = renderOrder(order, mode)
    return tgSafe('editMessageText', { ...params, text, parse_mode: 'HTML', reply_markup: markup, link_preview_options: { is_disabled: true } })
  }
  if (order.inlineMessageId) await edit({ inline_message_id: order.inlineMessageId }, 'inline')
  if (order.business)
    await edit(
      { business_connection_id: order.business.connectionId, chat_id: order.business.chatId, message_id: order.business.messageId },
      'inline',
    )
  for (const id of order.shares ?? []) await edit({ inline_message_id: id }, 'share')
  if (order.control) await edit({ chat_id: order.control.chatId, message_id: order.control.messageId }, 'control')
}

async function notifyWatchers(order: Order) {
  const steps = stepsOf(order)
  for (const w of order.watchers ?? []) {
    if (w === order.ownerId || !db.users[String(w)]?.started) continue
    await tgSafe('sendMessage', {
      chat_id: w,
      text: `${order.kind === 'task' ? '📋' : '📦'} <b>${esc(order.title)}</b> → ${steps[order.step]}${order.note ? `\n📝 ${esc(order.note)}` : ''}`,
      parse_mode: 'HTML',
      disable_notification: order.step < steps.length - 1,
      reply_markup: rows(openRow(order.id)),
    })
  }
}

export async function moveOrder(order: Order, dir: 1 | -1) {
  const next = order.step + dir
  if (next < 0 || next >= stepsOf(order).length) return false
  order.step = next
  order.updatedAt = Date.now()
  save()
  await editOrderCard(order)
  await notifyWatchers(order)
  return true
}

export async function setOrderNote(order: Order, note: string) {
  order.note = note.trim().slice(0, 300) || undefined
  order.updatedAt = Date.now()
  save()
  await editOrderCard(order)
  await notifyWatchers(order)
}

// ---------- Проект ----------

export function renderProject(p: Project, withButtons = true): { text: string; markup: Markup } {
  const done = p.items.filter((i) => i.doneBy).length
  const total = p.items.length
  const list = p.items.map((item) => {
    if (item.doneBy) return `✅ <s>${esc(item.text)}</s> — ${esc(item.doneBy.name)}`
    if (item.takenBy) return `🙋 ${esc(item.text)} — <b>${esc(item.takenBy.name)}</b>`
    return `▫️ ${esc(item.text)}`
  })
  const lines = [
    `🗂 <b>${esc(p.title)}</b>`,
    done === total && total ? '🏁 <b>Всё готово</b>' : `<b>${done} из ${total}</b> готово  ${bar(done, total)}`,
    `<blockquote${list.length > 8 ? ' expandable' : ''}>${list.join('\n')}</blockquote>`,
    `<i>${esc(p.ownerName)} · ${stamp(p)}</i>`,
  ]
  const btns: Array<Array<Record<string, unknown>>> = []
  if (withButtons)
    p.items.forEach((item, i) => {
      const name = short(item.text, 18)
      if (item.doneBy) {
        btns.push([{ text: `↩ Вернуть · ${name}`, callback_data: `p:u:${p.id}:${i}` }])
        return
      }
      btns.push([
        { text: item.takenBy ? `🙋 ${short(item.takenBy.name, 10)} · ${name}` : `✋ Беру · ${name}`, callback_data: `p:t:${p.id}:${i}` },
        { text: '✅ Готово', callback_data: `p:d:${p.id}:${i}` },
      ])
    })
  return { text: lines.join('\n'), markup: rows(...btns, openRow(p.id)) }
}

export async function editProjectCard(p: Project) {
  const { text, markup } = renderProject(p)
  if (p.business)
    await tgSafe('editMessageText', {
      business_connection_id: p.business.connectionId,
      chat_id: p.business.chatId,
      message_id: p.business.messageId,
      text,
      parse_mode: 'HTML',
      reply_markup: markup,
      link_preview_options: { is_disabled: true },
    })
  const ids = [p.inlineMessageId, ...(p.shares ?? [])].filter(Boolean) as string[]
  for (const id of [...new Set(ids)])
    await tgSafe('editMessageText', { inline_message_id: id, text, parse_mode: 'HTML', reply_markup: markup, link_preview_options: { is_disabled: true } })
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

export function ensureDraft(id: string, inlineMessageId?: string): Deal | Order | Project | null {
  const deal = db.deals[id]
  if (deal) return deal
  const order = db.orders[id]
  if (order) return order
  const project = db.projects[id]
  if (project) return project
  const draft = drafts.get(id)
  if (!draft) return null
  drafts.delete(id)
  if (draft.kind === 'project') {
    draft.project.inlineMessageId = inlineMessageId ?? draft.project.inlineMessageId
    db.projects[id] = draft.project
    save()
    return draft.project
  }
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
