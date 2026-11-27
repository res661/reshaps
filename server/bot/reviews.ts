/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * «Мои отзывы». Отзыв можно оставить только через настоящую карточку «Оцени работу»:
 * .отзыв в личке, кнопка в готовом заказе, @reshapsbot отзыв. Одна карточка — один отзыв.
 */
import type { Order, Owner, Review, ReviewRequest } from '../db.ts'
import { db, newId, save, touchUser } from '../db.ts'
import { esc, tgSafe } from '../tg.ts'
import { nameOf, rows, short, state } from './core.ts'
import type { Markup } from './core.ts'

export const STARS = ['', '⭐', '⭐⭐', '⭐⭐⭐', '⭐⭐⭐⭐', '⭐⭐⭐⭐⭐']

export function reviewsLink(ownerId: number) {
  return `https://t.me/${state.botUsername}?start=reviews_${ownerId}`
}

export function reviewStats(ownerId: number) {
  const list = Object.values(db.reviews).filter((r) => r.ownerId === ownerId)
  const avg = list.length ? list.reduce((a, r) => a + r.stars, 0) / list.length : 0
  return { count: list.length, rating: Math.round(avg * 10) / 10, list: list.sort((a, b) => b.createdAt - a.createdAt) }
}

export function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

export function newRequest(owner: { id: number; name: string; services?: string[] }, service?: string, orderId?: string): ReviewRequest {
  const services = (owner.services ?? []).slice(0, 6)
  const req: ReviewRequest = {
    id: newId(),
    ownerId: owner.id,
    ownerName: owner.name,
    services,
    service: service?.trim() ? short(service.trim(), 40) : services.length === 1 ? services[0] : undefined,
    orderId,
    status: 'draft',
    createdAt: Date.now(),
  }
  db.reviewRequests[req.id] = req
  // старые неотправленные черновики не копим
  for (const [k, r] of Object.entries(db.reviewRequests)) if (r.status === 'draft' && Date.now() - r.createdAt > 24 * 3600_000) delete db.reviewRequests[k]
  save()
  return req
}

export function renderReview(req: ReviewRequest): { text: string; markup: Markup } {
  const head = `⭐ <b>Оцени работу</b>\n${esc(req.ownerName)} будет рад твоему отзыву`
  if (req.status === 'done' && req.reviewId) {
    const r = db.reviews[req.reviewId]
    const st = reviewStats(req.ownerId)
    const lines = [
      `${STARS[r?.stars ?? 5]} <b>Спасибо за отзыв!</b>`,
      `${esc(req.service ?? r?.service ?? 'Работа')} · ${esc(req.ownerName)}`,
      r?.comment ? `<blockquote>${esc(r.comment)}</blockquote>` : '',
      `<i>Рейтинг ${st.rating.toFixed(1)} · ${st.count} ${plural(st.count, 'отзыв', 'отзыва', 'отзывов')}</i>`,
    ].filter(Boolean)
    const btns: Array<Array<Record<string, unknown>>> = []
    if (r && !r.comment) btns.push([{ text: '💬 Добавить комментарий', url: `https://t.me/${state.botUsername}?start=review_${req.id}` }])
    btns.push([{ text: `Все отзывы ${short(req.ownerName, 18)}`, url: reviewsLink(req.ownerId) }])
    return { text: lines.join('\n'), markup: rows(...btns) }
  }
  if (!req.service && req.services.length > 1) {
    const svc = req.services.map((s, i) => ({ text: short(s, 24), callback_data: `rv:s:${req.id}:${i}` }))
    const btnRows: Array<Array<Record<string, unknown>>> = []
    for (let i = 0; i < svc.length; i += 2) btnRows.push(svc.slice(i, i + 2))
    return { text: `${head}\n<blockquote>Выбери услугу</blockquote>`, markup: rows(...btnRows) }
  }
  return {
    text: `${head}\n<blockquote>${esc(req.service ?? 'Работа')}</blockquote>`,
    markup: rows(
      [1, 2, 3, 4, 5].map((n) => ({ text: `${n}⭐`, callback_data: `rv:r:${req.id}:${n}` })),
      [{ text: '💬 С комментарием', url: `https://t.me/${state.botUsername}?start=review_${req.id}` }],
    ),
  }
}

export async function editReviewCard(req: ReviewRequest) {
  const { text, markup } = renderReview(req)
  const base = { text, parse_mode: 'HTML', reply_markup: markup, link_preview_options: { is_disabled: true } }
  if (req.inlineMessageId) await tgSafe('editMessageText', { inline_message_id: req.inlineMessageId, ...base })
  if (req.business)
    await tgSafe('editMessageText', {
      business_connection_id: req.business.connectionId,
      chat_id: req.business.chatId,
      message_id: req.business.messageId,
      ...base,
    })
  if (req.orderId) {
    const { editOrderCard } = await import('./core.ts')
    const o = db.orders[req.orderId]
    if (o) await editOrderCard(o)
  }
}

/** Инлайн-результат «Попросить отзыв» */
export function reviewArticle(owner: Owner, service?: string) {
  const req = newRequest(owner, service)
  const { text, markup } = renderReview(req)
  return {
    type: 'article',
    id: req.id,
    title: '⭐ Попросить отзыв',
    description: req.service ? `Услуга: ${req.service}` : req.services.length ? `Клиент выберет: ${req.services.join(', ')}` : 'Добавь услуги в «Мои отзывы»',
    input_message_content: { message_text: text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } },
    reply_markup: markup,
  }
}

export function onReviewChosen(resultId: string, inlineMessageId?: string): boolean {
  const req = db.reviewRequests[resultId] ?? db.reviewRequests[resultId.match(/^s_(\w+)_/)?.[1] ?? '']
  if (!req) return false
  req.status = req.status === 'draft' ? 'open' : req.status
  if (inlineMessageId) req.inlineMessageId = inlineMessageId
  save()
  if (inlineMessageId) setTimeout(() => void editReviewCard(req), 1200)
  return true
}

/** Запрос отзыва к готовому заказу: один на заказ */
export function requestForOrder(order: Order): ReviewRequest {
  const existing = Object.values(db.reviewRequests).find((r) => r.orderId === order.id)
  if (existing) return existing
  const owner = db.owners[String(order.ownerId)]
  const req = newRequest({ id: order.ownerId, name: order.ownerName, services: owner?.services }, order.title, order.id)
  req.status = 'open'
  save()
  return req
}

function addReview(req: ReviewRequest, from: any, stars: number): Review | null {
  if (req.status === 'done' || req.reviewId) return null
  const review: Review = {
    id: newId(),
    ownerId: req.ownerId,
    requestId: req.id,
    service: req.service ?? 'Работа',
    stars: Math.max(1, Math.min(5, stars)),
    authorId: from.id,
    authorName: nameOf(from),
    createdAt: Date.now(),
  }
  db.reviews[review.id] = review
  req.reviewId = review.id
  req.status = 'done'
  save()
  return review
}

/** Ждём комментарий от автора отзыва: только в чате с ботом, 15 минут, текст сохраняется как часть отзыва */
const awaitingComment = new Map<number, { requestId: string; until: number }>()

async function notifyOwner(review: Review) {
  const owner = db.owners[String(review.ownerId)]
  if (!owner) return
  await tgSafe('sendMessage', {
    chat_id: owner.userChatId ?? owner.id,
    text: `${STARS[review.stars]} Новый отзыв · ${esc(review.service)}\n<i>${esc(review.authorName)}</i>${review.comment ? `\n<blockquote>${esc(review.comment)}</blockquote>` : ''}`,
    parse_mode: 'HTML',
    disable_notification: true,
  })
}

/** callback rv:… — выбрать услугу, поставить оценку */
export async function onReviewCallback(cq: any, a: string, id: string, arg: string): Promise<string> {
  const req = db.reviewRequests[id]
  if (!req) return 'Карточка устарела'
  if (cq.inline_message_id && !req.inlineMessageId && !req.orderId) req.inlineMessageId = cq.inline_message_id
  if (req.status === 'draft') req.status = 'open'
  if (cq.from.id === req.ownerId) return 'Это твоя карточка — оценку ставит клиент'
  touchUser(cq.from.id, nameOf(cq.from))
  if (a === 's') {
    if (req.status === 'done') return 'Отзыв уже оставлен'
    req.service = req.services[Number(arg)] ?? req.service
    save()
    await editReviewCard(req)
    return req.service ? `Услуга: ${req.service}` : ''
  }
  if (a === 'r') {
    if (!req.service && req.services.length > 1) return 'Сначала выбери услугу'
    const review = addReview(req, cq.from, Number(arg))
    if (!review) return 'Отзыв по этой карточке уже есть'
    await editReviewCard(req)
    await notifyOwner(review)
    return `Спасибо! ${STARS[review.stars]}`
  }
  return ''
}

/** /start review_<id> — оценка с комментарием в чате с ботом */
export async function onReviewStart(chatId: number, from: any, id: string) {
  const req = db.reviewRequests[id]
  if (!req) return tgSafe('sendMessage', { chat_id: chatId, text: 'Карточка отзыва не найдена' })
  if (from.id === req.ownerId) return tgSafe('sendMessage', { chat_id: chatId, text: 'Это твоя карточка — отзыв оставит клиент' })
  const review = req.reviewId ? db.reviews[req.reviewId] : null
  if (review && review.authorId !== from.id) return tgSafe('sendMessage', { chat_id: chatId, text: 'По этой карточке отзыв уже оставлен' })
  if (review?.comment) return tgSafe('sendMessage', { chat_id: chatId, text: 'Спасибо, отзыв с комментарием уже сохранён' })
  if (!review) {
    const r = renderReview(req)
    return tgSafe('sendMessage', {
      chat_id: chatId,
      text: `${r.text}\n\n<i>Поставь оценку — потом попрошу пару слов</i>`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: r.markup.inline_keyboard.filter((row) => !row.some((b) => 'url' in b)) },
    })
  }
  awaitingComment.set(from.id, { requestId: req.id, until: Date.now() + 15 * 60_000 })
  return tgSafe('sendMessage', { chat_id: chatId, text: '💬 Напиши пару слов о работе одним сообщением (до 300 символов)' })
}

/** После оценки в чате с ботом — сразу просим комментарий */
export function askCommentAfterRating(userId: number, requestId: string) {
  awaitingComment.set(userId, { requestId, until: Date.now() + 15 * 60_000 })
}

/** Текст в чате с ботом: если ждём комментарий — это он. Иначе false */
export async function onReviewText(msg: any): Promise<boolean> {
  const w = awaitingComment.get(msg.from.id)
  if (!w) return false
  awaitingComment.delete(msg.from.id)
  if (Date.now() > w.until) return false
  const req = db.reviewRequests[w.requestId]
  const review = req?.reviewId ? db.reviews[req.reviewId] : null
  if (!req || !review || review.authorId !== msg.from.id || review.comment) return false
  review.comment = short(String(msg.text ?? '').trim(), 300)
  save()
  await editReviewCard(req)
  await notifyOwner(review)
  await tgSafe('sendMessage', { chat_id: msg.chat.id, text: '✅ Спасибо! Комментарий добавлен к отзыву' })
  return true
}

/** /start reviews_<uid> — публичная страница отзывов */
export async function onReviewsStart(chatId: number, uid: string) {
  const owner = db.owners[uid]
  const st = reviewStats(Number(uid))
  if (!owner) return tgSafe('sendMessage', { chat_id: chatId, text: 'Отзывов пока нет' })
  const top = st.list
    .slice(0, 3)
    .map((r) => `${STARS[r.stars]} ${esc(r.service)}${r.comment ? ` — «${esc(short(r.comment, 80))}»` : ''}`)
  const text = st.count
    ? [`<b>${esc(owner.name)}</b> · ${st.rating.toFixed(1)} ⭐ · ${st.count} ${plural(st.count, 'отзыв', 'отзыва', 'отзывов')}`, `<blockquote>${top.join('\n')}</blockquote>`].join('\n')
    : `<b>${esc(owner.name)}</b> · отзывов пока нет`
  const url = state.webappUrl ? `${state.webappUrl.replace(/\/$/, '')}/?reviews=${uid}` : ''
  return tgSafe('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: rows(url ? [{ text: 'Все отзывы', web_app: { url } }] : []),
  })
}
