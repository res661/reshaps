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

/** Черновик для инлайна/приложения: переиспользуем неотправленный, чтобы не плодить записи на каждую букву */
export function draftRequest(owner: { id: number; name: string }, categoryId?: string): ReviewRequest {
  const d = Object.values(db.reviewRequests).find((r) => r.ownerId === owner.id && r.status === 'draft' && !r.inlineMessageId && !r.business && (r.categoryId ?? '') === (categoryId ?? '') && !r.orderId && Date.now() - r.createdAt < 3600_000)
  return d ?? newRequest(owner, undefined, undefined, categoryId)
}

/** Для приложения: что показать клиенту на экране оценки */
export function rateInfo(id: string, userId: number) {
  const req = db.reviewRequests[id]
  if (!req) return null
  const review = req.reviewId ? db.reviews[req.reviewId] : null
  const cats = categoriesOf(req.ownerId)
  const choices = (req.categoryIds ?? []).map((cid) => cats.find((c) => c.id === cid)).filter(Boolean) as ReviewCategory[]
  const cat = req.categoryId ? cats.find((c) => c.id === req.categoryId) : undefined
  const st = reviewStats(req.ownerId)
  const cs = cat ? reviewStats(req.ownerId, cat.id) : null
  return {
    id: req.id,
    own: req.ownerId === userId,
    owner: { id: req.ownerId, name: req.ownerName },
    category: cat ? { id: cat.id, name: cat.name, emoji: cat.emoji, rating: cs!.rating, count: cs!.count } : req.service ? { id: '', name: req.service, emoji: '⭐', rating: 0, count: 0 } : null,
    choices: !req.service ? choices.map((c) => ({ id: c.id, name: c.name, emoji: c.emoji })) : [],
    rating: st.rating,
    count: st.count,
    done: Boolean(review),
    mine: review ? review.authorId === userId : false,
    review: review && review.authorId === userId ? { stars: review.stars, comment: review.comment ?? null } : null,
    quick: { good: QUICK_GOOD, bad: QUICK_BAD },
    link: reviewsLink(req.ownerId),
  }
}

/** Оценка из приложения: звёзды + (необязательно) комментарий одним запросом */
export async function submitFromApp(id: string, from: { id: number; first_name?: string; last_name?: string }, stars: number, comment?: string, categoryId?: string): Promise<{ ok: boolean; error?: string }> {
  const req = db.reviewRequests[id]
  if (!req) return { ok: false, error: 'not_found' }
  if (from.id === req.ownerId) return { ok: false, error: 'own' }
  if (!req.service && categoryId) {
    const cat = categoriesOf(req.ownerId).find((c) => c.id === categoryId && (req.categoryIds ?? []).includes(c.id))
    if (cat) {
      req.categoryId = cat.id
      req.service = cat.name
    }
  }
  if (!req.service && (req.categoryIds ?? []).length > 1) return { ok: false, error: 'category' }
  if (req.status === 'draft') req.status = 'open'
  const review = addReview(req, from, stars)
  if (!review) return { ok: false, error: 'done' }
  const c = comment?.trim()
  if (c) {
    review.comment = short(c, 300)
    save()
  }
  awaitingComment.delete(from.id)
  await editReviewCard(req)
  await notifyOwner(review)
  return { ok: true }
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

function statsLine(ownerId: number, categoryId?: string, prefix = 'Сейчас') {
  const st = reviewStats(ownerId, categoryId)
  return st.count ? `${prefix} ${st.rating.toFixed(1)} ⭐ · ${st.count} ${plural(st.count, 'отзыв', 'отзыва', 'отзывов')}` : 'Пока без отзывов — твой будет первым'
}

function firstName(n: string) {
  return n.split(' ')[0] || n
}

export function reviewStartLink(req: ReviewRequest) {
  return `https://t.me/${state.botUsername}?start=review_${req.id}`
}

/**
 * Карточка для чата/лички: обычный текст, главное — ссылка «⭐ Оценить» (работает без кнопок).
 * Кнопки — бонус там, где клиент их видит.
 */
export function renderReview(req: ReviewRequest): { text: string; markup: Markup } {
  const name = esc(firstName(req.ownerName))
  if (req.status === 'done' && req.reviewId) {
    const r = db.reviews[req.reviewId]
    const lines = [
      `✅ <b>Спасибо за отзыв!</b>`,
      `${STARS[r?.stars ?? 5]} · ${esc(catLabel(req))} · ${name}`,
      r?.comment ? `<blockquote>${esc(r.comment)}</blockquote>` : '',
      `<i>${statsLine(req.ownerId, undefined, 'Теперь')}</i>`,
      '',
      [r && !r.comment ? `<a href="${reviewStartLink(req)}">💬 Добавить комментарий</a>` : '', `<a href="${reviewsLink(req.ownerId)}">Все отзывы ${name}</a>`].filter(Boolean).join(' · '),
    ].filter((l, i) => l !== '' || i === 4)
    return { text: lines.join('\n'), markup: { inline_keyboard: [] } }
  }
  const choice = (req.categoryIds ?? []).map((id) => categoriesOf(req.ownerId).find((c) => c.id === id)).filter(Boolean) as ReviewCategory[]
  const needChoice = !req.service && choice.length > 1
  const text = [
    `🙏 Оцени, пожалуйста, сделку с <b>${name}</b>`,
    needChoice ? '' : esc(catLabel(req)),
    `<i>${statsLine(req.ownerId)}</i>`,
    '',
    `👉 <a href="${reviewStartLink(req)}"><b>⭐ Оценить</b></a> — это 10 секунд`,
  ].filter((l, i) => l !== '' || i === 3)
  if (needChoice) {
    const svc = choice.map((c, i) => ({ text: short(`${c.emoji} ${c.name}`, 26), callback_data: `rv:s:${req.id}:${i}` }))
    const btnRows: Array<Array<Record<string, unknown>>> = []
    for (let i = 0; i < svc.length; i += 2) btnRows.push(svc.slice(i, i + 2))
    return { text: text.join('\n'), markup: rows(...btnRows) }
  }
  return { text: text.join('\n'), markup: rows([1, 2, 3, 4, 5].map((n) => ({ text: `${n}⭐`, callback_data: `rv:r:${req.id}:${n}` }))) }
}

// ---------- экран отзыва в чате с ботом ----------

const LABEL = ['', 'Плохо', 'Так себе', 'Нормально', 'Хорошо', 'Отлично']

function screenHead(req: ReviewRequest) {
  const cs = req.categoryId ? reviewStats(req.ownerId, req.categoryId) : null
  const cat = req.service || req.categoryId ? `\n${esc(catLabel(req))}${cs?.count ? ` · ${cs.rating.toFixed(1)} ⭐ (${cs.count})` : ''}` : ''
  return `⭐ <b>Отзыв · ${esc(req.ownerName)}</b>${cat}\n<i>${statsLine(req.ownerId)}</i>`
}

/** Экран в чате с ботом: выбор категории → звёзды */
export function reviewScreen(req: ReviewRequest): { text: string; markup: Markup } {
  const choice = (req.categoryIds ?? []).map((id) => categoriesOf(req.ownerId).find((c) => c.id === id)).filter(Boolean) as ReviewCategory[]
  if (!req.service && choice.length > 1) {
    return {
      text: `${screenHead(req)}\n\nЗа что оценка? 👇`,
      markup: rows(...choice.map((c, i) => [{ text: `${c.emoji} ${c.name}`, callback_data: `rv:bs:${req.id}:${i}` }])),
    }
  }
  return {
    text: `${screenHead(req)}\n\nКак всё прошло? Выбери оценку 👇`,
    markup: rows(
      ...[5, 4, 3, 2, 1].map((n) => [{ text: `${STARS[n]}  ${LABEL[n]}`, callback_data: `rv:br:${req.id}:${n}` }]),
      ...(state.webappUrl ? [[{ text: '📱 Оценить в приложении', web_app: { url: `${state.webappUrl.replace(/\/$/, '')}/?rate=${req.id}` } }]] : []),
    ),
  }
}

/** Быстрые фразы: один тап — и отзыв готов */
export const QUICK_GOOD = ['Быстро', 'Качественно', 'Вежливо', 'Рекомендую', 'Всё чётко', 'Буду ещё']
export const QUICK_BAD = ['Долго', 'Не то, что ждал', 'Плохая связь', 'Дорого']
export function quickPhrases(stars: number) {
  return stars >= 4 ? QUICK_GOOD : stars === 3 ? ['Нормально', 'Могло быть быстрее', 'В целом ок', 'Дорого'] : QUICK_BAD
}

function commentScreen(req: ReviewRequest, review: Review, withSkip = true) {
  const q = quickPhrases(review.stars)
  const chips: Array<Array<Record<string, unknown>>> = []
  for (let i = 0; i < q.length; i += 2) chips.push(q.slice(i, i + 2).map((t, j) => ({ text: t, callback_data: `rv:bq:${req.id}:${i + j}` })))
  return {
    text: `${screenHead(req)}\n\nТвоя оценка: ${STARS[review.stars]} ${LABEL[review.stars]}${withSkip ? '\n\n💬 Пару слов? Нажми фразу или напиши своё сообщением' : ''}`,
    markup: withSkip ? rows(...chips, [{ text: 'Пропустить', callback_data: `rv:bk:${req.id}` }]) : { inline_keyboard: [] },
  }
}

function thanksScreen(req: ReviewRequest, review: Review) {
  const st = reviewStats(req.ownerId)
  const cat = req.categoryId ? reviewStats(req.ownerId, req.categoryId) : null
  const text = [
    `✅ <b>Спасибо! Отзыв сохранён</b>`,
    `${STARS[review.stars]} · ${esc(catLabel(req))}`,
    review.comment ? `<blockquote>${esc(review.comment)}</blockquote>` : '',
    '',
    `Теперь у ${esc(req.ownerName)}: <b>${st.rating.toFixed(1)} ⭐</b> · ${st.count} ${plural(st.count, 'отзыв', 'отзыва', 'отзывов')}`,
    cat ? `${esc(catLabel(req))}: ${cat.rating.toFixed(1)} ⭐ · ${cat.count}` : '',
  ].filter((l, i) => l !== '' || i === 3)
  const btns: Array<Array<Record<string, unknown>>> = [[{ text: `⭐ Все отзывы · ${short(req.ownerName, 20)}`, url: reviewsLink(req.ownerId) }]]
  if (req.categoryId) btns.push([{ text: short(`${catLabel(req)} · отзывы`, 30), url: reviewsLink(req.ownerId, req.categoryId) }])
  return { text: text.join('\n'), markup: rows(...btns) }
}

async function editScreen(chatId: number, messageId: number, r: { text: string; markup: Markup }) {
  return tgSafe('editMessageText', { chat_id: chatId, message_id: messageId, text: r.text, parse_mode: 'HTML', reply_markup: r.markup, link_preview_options: { is_disabled: true } })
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
  const found = findCategory(owner.id, query)
  const req = found ? draftRequest(owner, found.id) : newRequest(owner, query)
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
    title: found ? `⭐ Отзыв · ${found.emoji} ${found.name}` : req.service ? `⭐ Отзыв · ${req.service}` : '⭐ Попросить отзыв',
    description: req.service ? `${statsLine(owner.id, req.categoryId)} · клиент оценит за 10 секунд` : `Клиент выберет: ${(req.categoryIds ?? []).map((id) => categoriesOf(owner.id).find((c) => c.id === id)?.name).filter(Boolean).join(', ')}`,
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
const awaitingComment = new Map<number, { requestId: string; until: number; chatId?: number; messageId?: number }>()

async function notifyOwner(review: Review, commentOnly = false) {
  const owner = db.owners[String(review.ownerId)]
  if (!owner) return
  const catName = review.categoryId ? (categoriesOf(review.ownerId).find((c) => c.id === review.categoryId)?.name ?? review.service) : review.service
  const st = reviewStats(review.ownerId)
  const cs = review.categoryId ? reviewStats(review.ownerId, review.categoryId) : null
  const text = commentOnly
    ? `💬 <b>${esc(firstName(review.authorName))}</b> дописал(а) к отзыву ${STARS[review.stars]}\n<blockquote>${esc(review.comment ?? '')}</blockquote>`
    : [
        `${STARS[review.stars]} <b>Новый отзыв</b> · ${esc(catName)}`,
        `от ${esc(firstName(review.authorName))}`,
        review.comment ? `<blockquote>${esc(review.comment)}</blockquote>` : '',
        `<i>Рейтинг ${st.rating.toFixed(1)} ⭐ · ${st.count} ${plural(st.count, 'отзыв', 'отзыва', 'отзывов')}${cs ? ` · ${esc(catName)} ${cs.rating.toFixed(1)} (${cs.count})` : ''}</i>`,
      ].filter(Boolean).join('\n')
  await tgSafe('sendMessage', {
    chat_id: owner.userChatId ?? owner.id,
    text,
    parse_mode: 'HTML',
    disable_notification: commentOnly,
    reply_markup: rows([{ text: '⭐ Мои отзывы', url: reviewsLink(review.ownerId) }]),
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
  if (a === 'bs' || a === 'br' || a === 'bk' || a === 'bq') return onScreenCallback(cq, req, a, arg)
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

/** Нажатия на экране отзыва в чате с ботом */
async function onScreenCallback(cq: any, req: ReviewRequest, a: string, arg: string): Promise<string> {
  const m = cq.message
  if (!m) return ''
  const chatId = m.chat.id as number
  const review = req.reviewId ? db.reviews[req.reviewId] : null
  if (a === 'bs') {
    if (req.status === 'done') return 'Отзыв уже оставлен'
    const cid = req.categoryIds?.[Number(arg)]
    const cat = cid ? categoriesOf(req.ownerId).find((c) => c.id === cid) : undefined
    if (cat) {
      req.categoryId = cat.id
      req.service = cat.name
      save()
    }
    await editScreen(chatId, m.message_id, reviewScreen(req))
    void editReviewCard(req)
    return cat ? `${cat.emoji} ${cat.name}` : ''
  }
  if (a === 'br') {
    if (review) return review.authorId === cq.from.id ? 'Оценка уже стоит' : 'По этой карточке отзыв уже оставлен'
    const r = addReview(req, cq.from, Number(arg))
    if (!r) return 'Отзыв по этой карточке уже есть'
    awaitingComment.set(cq.from.id, { requestId: req.id, until: Date.now() + 15 * 60_000, chatId, messageId: m.message_id })
    await editScreen(chatId, m.message_id, commentScreen(req, r))
    void editReviewCard(req)
    void notifyOwner(r)
    return `${STARS[r.stars]} ${LABEL[r.stars]}`
  }
  if (a === 'bq') {
    if (!review || review.authorId !== cq.from.id || review.comment) return review?.comment ? 'Комментарий уже есть' : ''
    const phrase = quickPhrases(review.stars)[Number(arg)]
    if (!phrase) return ''
    awaitingComment.delete(cq.from.id)
    review.comment = phrase
    save()
    await editScreen(chatId, m.message_id, thanksScreen(req, review))
    void editReviewCard(req)
    void notifyOwner(review, true)
    return 'Спасибо!'
  }
  if (a === 'bk') {
    if (!review || review.authorId !== cq.from.id) return ''
    awaitingComment.delete(cq.from.id)
    await editScreen(chatId, m.message_id, thanksScreen(req, review))
    return 'Готово'
  }
  return ''
}

/** /start review_<id> — экран отзыва в чате с ботом */
export async function onReviewStart(chatId: number, from: any, id: string) {
  const req = db.reviewRequests[id]
  if (!req) return tgSafe('sendMessage', { chat_id: chatId, text: 'Ссылка на отзыв устарела — попроси новую 🙏' })
  if (from.id === req.ownerId) return tgSafe('sendMessage', { chat_id: chatId, text: 'Это твоя ссылка на отзыв — отправь её клиенту 🙂\nСебе оценку поставить нельзя' })
  const review = req.reviewId ? db.reviews[req.reviewId] : null
  if (review && review.authorId !== from.id) return tgSafe('sendMessage', { chat_id: chatId, text: 'По этой ссылке отзыв уже оставлен', reply_markup: rows([{ text: '⭐ Все отзывы', url: reviewsLink(req.ownerId) }]) })
  touchUser(from.id, nameOf(from))
  if (req.status === 'draft') req.status = 'open'
  save()
  const r = review ? (review.comment ? thanksScreen(req, review) : commentScreen(req, review)) : reviewScreen(req)
  const sent = await tgSafe<any>('sendMessage', { chat_id: chatId, text: r.text, parse_mode: 'HTML', reply_markup: r.markup, link_preview_options: { is_disabled: true } })
  if (review && !review.comment && sent) awaitingComment.set(from.id, { requestId: req.id, until: Date.now() + 15 * 60_000, chatId, messageId: sent.message_id })
  return sent
}

/** После оценки бонус-кнопкой из старого экрана — тоже ждём комментарий */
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
  if (w.chatId && w.messageId) await editScreen(w.chatId, w.messageId, commentScreen(req, review, false))
  const t = thanksScreen(req, review)
  await tgSafe('sendMessage', { chat_id: msg.chat.id, text: t.text, parse_mode: 'HTML', reply_markup: t.markup, link_preview_options: { is_disabled: true } })
  void editReviewCard(req)
  await notifyOwner(review, true)
  return true
}

/** /start reviews_<uid>[_<cat>] — страница отзывов (всех или одной категории) */
export async function onReviewsStart(chatId: number, param: string) {
  const [uid, catId] = param.split('_')
  const owner = db.owners[uid]
  if (!owner) return tgSafe('sendMessage', { chat_id: chatId, text: 'Отзывов пока нет' })
  const cat = catId ? owner.categories?.find((c) => c.id === catId) : undefined
  const st = reviewStats(Number(uid), cat?.id)
  const title = cat ? `${cat.emoji} <b>${esc(cat.name)}</b> · ${esc(owner.name)}` : `⭐ <b>Отзывы · ${esc(owner.name)}</b>`
  const lines = [title]
  if (!st.count) lines.push('Отзывов пока нет')
  else {
    lines.push(`<b>${st.rating.toFixed(1)} ⭐</b> · ${st.count} ${plural(st.count, 'отзыв', 'отзыва', 'отзывов')}`)
    if (!cat) {
      const cats = (owner.categories ?? []).map((c) => ({ c, s: reviewStats(Number(uid), c.id) })).filter((x) => x.s.count)
      if (cats.length) lines.push('', ...cats.map(({ c, s }) => `${c.emoji} <a href="${reviewsLink(Number(uid), c.id)}">${esc(c.name)}</a> — ${s.rating.toFixed(1)} ⭐ · ${s.count}`))
    }
    const top = st.list.slice(0, 5).map((r) => {
      const d = new Date(r.createdAt)
      return `${STARS[r.stars]}${cat ? '' : ` · ${esc(r.service)}`} · <i>${d.getDate()} ${MON[d.getMonth()]}</i>${r.comment ? `\n«${esc(short(r.comment, 120))}»` : ''}`
    })
    lines.push('', `<blockquote>${top.join('\n\n')}</blockquote>`)
    if (cat) lines.push(`<a href="${reviewsLink(Number(uid))}">Все отзывы ${esc(owner.name)}</a>`)
  }
  const url = state.webappUrl ? `${state.webappUrl.replace(/\/$/, '')}/?reviews=${uid}${cat ? `&cat=${cat.id}` : ''}` : ''
  return tgSafe('sendMessage', {
    chat_id: chatId,
    text: lines.join('\n'),
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    reply_markup: rows(url ? [{ text: 'Открыть все отзывы', web_app: { url } }] : []),
  })
}
