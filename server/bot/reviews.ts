/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * «Мои отзывы». Отзыв можно оставить только через настоящую карточку «Оцени работу»:
 * .отзыв в личке, кнопка в готовом заказе, @reshapsbot отзыв. Одна карточка — один отзыв.
 */
import type { Order, Owner, Review, ReviewCategory, ReviewRequest } from '../db.ts'
import { db, newId, save, touchUser } from '../db.ts'
import { esc, tgSafe } from '../tg.ts'
import { nameOf, rows, short, state } from './core.ts'
import type { Markup } from './core.ts'
import type { ReviewView } from '../cards/render.ts'
import { cardUrl, editPhotoCard, editPreviewCard, ensureButtons, prepare, previewOptions, sendPreviewCard } from '../cards/send.ts'

const MON = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']

/** Карточка-картинка отзыва: просьба оценить, выбор категории или готовый отзыв */
export function reviewView(req: ReviewRequest): ReviewView {
  const cats = categoriesOf(req.ownerId)
  const cat = req.categoryId ? cats.find((c) => c.id === req.categoryId) : undefined
  const st = reviewStats(req.ownerId, req.categoryId)
  const r = req.reviewId ? db.reviews[req.reviewId] : undefined
  const choices = (req.categoryIds ?? []).map((id) => cats.find((c) => c.id === id)).filter(Boolean) as ReviewCategory[]
  const d = r ? new Date(r.createdAt) : null
  return {
    kind: 'review',
    state: req.status === 'done' && r ? 'done' : !req.service && choices.length > 1 ? 'choose' : 'ask',
    cat: cat ? { emoji: cat.emoji, name: cat.name } : req.service ? { emoji: '⭐', name: req.service } : undefined,
    choices: choices.map((c) => ({ emoji: c.emoji, name: c.name })),
    owner: { id: req.ownerId, name: req.ownerName.split(' ')[0] },
    stars: r?.stars,
    comment: r?.comment,
    author: r ? { id: r.authorId, name: r.authorName.split(' ')[0] } : undefined,
    date: d ? `${d.getDate()} ${MON[d.getMonth()]}` : undefined,
    rating: st.rating,
    count: st.count,
  }
}

function reviewCaption(req: ReviewRequest, withLink = false) {
  const { text } = renderReview(req)
  const link = withLink && req.status !== 'done' ? `\n<a href="https://t.me/${state.botUsername}?start=review_${req.id}">Открыть в Reshaps</a>` : ''
  return `${text}${link}`
}

/** В личку от имени владельца картинкой. null — не вышло (тогда шлём текстом) */
export async function sendReviewPhoto(req: ReviewRequest, connectionId: string, chatId: number) {
  const { markup } = renderReview(req)
  const sent = await sendPreviewCard({ chatId, connectionId }, reviewView(req), reviewCaption(req, true), markup)
  if (!sent) return null
  await ensureButtons('review', { business_connection_id: connectionId, chat_id: chatId, message_id: sent.message_id }, sent, markup)
  return { connectionId, chatId, messageId: sent.message_id as number }
}

export const STARS = ['', '⭐', '⭐⭐', '⭐⭐⭐', '⭐⭐⭐⭐', '⭐⭐⭐⭐⭐']

export function reviewsLink(ownerId: number, categoryId?: string) {
  return `https://t.me/${state.botUsername}?start=reviews_${ownerId}${categoryId ? `_${categoryId}` : ''}`
}

export function categoriesOf(ownerId: number): ReviewCategory[] {
  return db.owners[String(ownerId)]?.categories ?? []
}

export function findCategory(ownerId: number, text?: string): ReviewCategory | undefined {
  const q = text?.trim().toLowerCase()
  if (!q) return undefined
  const cats = categoriesOf(ownerId)
  return cats.find((c) => c.name.toLowerCase() === q) ?? cats.find((c) => c.name.toLowerCase().startsWith(q) || q.startsWith(c.name.toLowerCase()))
}

export function reviewStats(ownerId: number, categoryId?: string) {
  const list = Object.values(db.reviews).filter((r) => r.ownerId === ownerId && (!categoryId || r.categoryId === categoryId))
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

export function newRequest(owner: { id: number; name: string }, text?: string, orderId?: string, categoryId?: string): ReviewRequest {
  const cats = categoriesOf(owner.id)
  const cat = (categoryId ? cats.find((c) => c.id === categoryId) : undefined) ?? findCategory(owner.id, text) ?? (!text?.trim() && cats.length === 1 ? cats[0] : undefined)
  const req: ReviewRequest = {
    id: newId(),
    ownerId: owner.id,
    ownerName: owner.name,
    categoryId: cat?.id,
    categoryIds: !cat && !text?.trim() && cats.length > 1 ? cats.slice(0, 8).map((c) => c.id) : undefined,
    services: [],
    service: cat ? cat.name : text?.trim() ? short(text.trim(), 40) : cats.length ? undefined : 'Работа',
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

function catLabel(req: ReviewRequest) {
  const cat = req.categoryId ? categoriesOf(req.ownerId).find((c) => c.id === req.categoryId) : undefined
  return cat ? `${cat.emoji} ${cat.name}` : (req.service ?? 'Работа')
}

export function renderReview(req: ReviewRequest): { text: string; markup: Markup } {
  const head = `⭐ <b>Оцени работу</b>\n${esc(req.ownerName)} будет рад твоему отзыву`
  if (req.status === 'done' && req.reviewId) {
    const r = db.reviews[req.reviewId]
    const st = reviewStats(req.ownerId, req.categoryId)
    const lines = [
      `${STARS[r?.stars ?? 5]} <b>Спасибо за отзыв!</b>`,
      `${esc(catLabel(req))} · ${esc(req.ownerName)}`,
      r?.comment ? `<blockquote>${esc(r.comment)}</blockquote>` : '',
      `<i>Рейтинг ${st.rating.toFixed(1)} · ${st.count} ${plural(st.count, 'отзыв', 'отзыва', 'отзывов')}</i>`,
    ].filter(Boolean)
    const btns: Array<Array<Record<string, unknown>>> = []
    if (r && !r.comment) btns.push([{ text: '💬 Добавить комментарий', url: `https://t.me/${state.botUsername}?start=review_${req.id}` }])
    btns.push([{ text: `Все отзывы · ${short(req.categoryId ? catLabel(req) : req.ownerName, 22)}`, url: reviewsLink(req.ownerId, req.categoryId) }])
    return { text: lines.join('\n'), markup: rows(...btns) }
  }
  const choice = (req.categoryIds ?? []).map((id) => categoriesOf(req.ownerId).find((c) => c.id === id)).filter(Boolean) as ReviewCategory[]
  if (!req.service && choice.length > 1) {
    const svc = choice.map((c, i) => ({ text: short(`${c.emoji} ${c.name}`, 26), callback_data: `rv:s:${req.id}:${i}` }))
    const btnRows: Array<Array<Record<string, unknown>>> = []
    for (let i = 0; i < svc.length; i += 2) btnRows.push(svc.slice(i, i + 2))
    return { text: `${head}\n<blockquote>Выбери, за что оценка</blockquote>`, markup: rows(...btnRows) }
  }
  return {
    text: `${head}\n<blockquote>${esc(catLabel(req))}</blockquote>`,
    markup: rows(
      [1, 2, 3, 4, 5].map((n) => ({ text: `${n}⭐`, callback_data: `rv:r:${req.id}:${n}` })),
      [{ text: '💬 С комментарием', url: `https://t.me/${state.botUsername}?start=review_${req.id}` }],
    ),
  }
}

export async function editReviewCard(req: ReviewRequest) {
  const { text, markup } = renderReview(req)
  if (req.preview) {
    if (req.inlineMessageId && !(await editPreviewCard(req.inlineMessageId, reviewView(req), reviewCaption(req), markup)))
      await tgSafe('editMessageText', { inline_message_id: req.inlineMessageId, text, parse_mode: 'HTML', reply_markup: markup, link_preview_options: { is_disabled: true } })
    const w = req.business
    if (w && !(await editPreviewCard({ connectionId: w.connectionId, chatId: w.chatId, messageId: w.messageId }, reviewView(req), reviewCaption(req, true), markup)))
      await tgSafe('editMessageText', { business_connection_id: w.connectionId, chat_id: w.chatId, message_id: w.messageId, text: reviewCaption(req, true), parse_mode: 'HTML', reply_markup: markup, link_preview_options: { is_disabled: true } })
    return
  }
  if (req.photo || req.preview) {
    const view = reviewView(req)
    if (req.photo && req.inlineMessageId && !(await editPhotoCard({ inlineMessageId: req.inlineMessageId }, view, reviewCaption(req), markup)))
      await tgSafe('editMessageCaption', { inline_message_id: req.inlineMessageId, caption: reviewCaption(req), parse_mode: 'HTML', reply_markup: markup })
    if (req.business && req.photo) {
      const w = req.business
      if (!(await editPhotoCard({ connectionId: w.connectionId, chatId: w.chatId, messageId: w.messageId }, view, reviewCaption(req, true), markup)))
        await tgSafe('editMessageCaption', { business_connection_id: w.connectionId, chat_id: w.chatId, message_id: w.messageId, caption: reviewCaption(req, true), parse_mode: 'HTML', reply_markup: markup })
    }
    return
  }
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

/** Инлайн-результат «Попросить отзыв»: картинкой, если сервер виден снаружи, иначе текстом */
export async function reviewArticle(owner: Owner, query?: string) {
  const req = newRequest(owner, query)
  const { text, markup } = renderReview(req)
  const img = state.webappUrl && process.env.CARD_STYLE === 'preview' ? await prepare(reviewView(req)) : null
  if (img) {
    req.preview = true
    save()
    return {
      type: 'article',
      id: req.id,
      title: '⭐ Попросить отзыв',
      description: req.service ? catLabel(req) : 'Клиент выберет категорию',
      thumbnail_url: cardUrl(img.hash),
      input_message_content: { message_text: text, parse_mode: 'HTML', link_preview_options: previewOptions(img.hash) },
      reply_markup: markup,
    }
  }
  return {
    type: 'article',
    id: req.id,
    title: '⭐ Попросить отзыв',
    description: req.service ? catLabel(req) : `Клиент выберет: ${(req.categoryIds ?? []).map((id) => categoriesOf(owner.id).find((c) => c.id === id)?.name).filter(Boolean).join(', ')}`,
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
  const req = newRequest({ id: order.ownerId, name: order.ownerName }, order.title, order.id)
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
    categoryId: req.categoryId,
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
    text: `${STARS[review.stars]} Новый отзыв · ${esc(review.categoryId ? (categoriesOf(review.ownerId).find((c) => c.id === review.categoryId)?.name ?? review.service) : review.service)}\n<i>${esc(review.authorName)}</i>${review.comment ? `\n<blockquote>${esc(review.comment)}</blockquote>` : ''}`,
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
    const id = req.categoryIds?.[Number(arg)]
    const cat = id ? categoriesOf(req.ownerId).find((c) => c.id === id) : undefined
    if (cat) {
      req.categoryId = cat.id
      req.service = cat.name
    }
    save()
    await editReviewCard(req)
    return cat ? `${cat.emoji} ${cat.name}` : ''
  }
  if (a === 'r') {
    if (!req.service && (req.categoryIds ?? []).length > 1) return 'Сначала выбери, за что оценка'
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

/** /start reviews_<uid>[_<cat>] — страница отзывов (всех или одной категории) */
export async function onReviewsStart(chatId: number, param: string) {
  const [uid, catId] = param.split('_')
  const owner = db.owners[uid]
  if (!owner) return tgSafe('sendMessage', { chat_id: chatId, text: 'Отзывов пока нет' })
  const cat = catId ? owner.categories?.find((c) => c.id === catId) : undefined
  const st = reviewStats(Number(uid), cat?.id)
  const title = cat ? `${cat.emoji} <b>${esc(cat.name)}</b> · ${esc(owner.name)}` : `<b>${esc(owner.name)}</b>`
  const top = st.list
    .slice(0, 3)
    .map((r) => `${STARS[r.stars]}${cat ? '' : ` ${esc(r.service)}`}${r.comment ? ` — «${esc(short(r.comment, 80))}»` : ''}`)
  const text = st.count
    ? [`${title}\n${st.rating.toFixed(1)} ⭐ · ${st.count} ${plural(st.count, 'отзыв', 'отзыва', 'отзывов')}`, `<blockquote>${top.join('\n')}</blockquote>`].join('\n')
    : `${title}\nОтзывов пока нет`
  const url = state.webappUrl ? `${state.webappUrl.replace(/\/$/, '')}/?reviews=${uid}${cat ? `&cat=${cat.id}` : ''}` : ''
  return tgSafe('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: rows(url ? [{ text: 'Все отзывы', web_app: { url } }] : []),
  })
}
