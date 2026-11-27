/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Отзывы. Автор создаёт в приложении ссылку «Оценить» (t.me/<бот>?start=review_<id>) и сам пересылает её клиенту.
 * Клиент ставит звёзды в чате с ботом или в приложении. Одна ссылка — один отзыв.
 */
import type { Review, ReviewCategory, ReviewRequest } from '../db.ts'
import { db, newId, save, touchUser } from '../db.ts'
import { esc, tgSafe } from '../tg.ts'
import type { Markup } from './core.ts'
import { nameOf, rows, short, state } from './core.ts'

export const STARS = ['', '⭐', '⭐⭐', '⭐⭐⭐', '⭐⭐⭐⭐', '⭐⭐⭐⭐⭐']
const LABEL = ['', 'Плохо', 'Так себе', 'Нормально', 'Хорошо', 'Отлично']

/** Быстрые фразы: один тап — и отзыв готов */
export const QUICK_GOOD = ['Быстро', 'Качественно', 'Вежливо', 'Рекомендую', 'Всё чётко', 'Буду ещё']
export const QUICK_BAD = ['Долго', 'Не то, что ждал', 'Плохая связь', 'Дорого']
export function quickPhrases(stars: number) {
  return stars >= 4 ? QUICK_GOOD : stars === 3 ? ['Нормально', 'Могло быть быстрее', 'В целом ок', 'Дорого'] : QUICK_BAD
}

export function reviewsLink(ownerId: number, categoryId?: string) {
  return `https://t.me/${state.botUsername}?start=reviews_${ownerId}${categoryId ? `_${categoryId}` : ''}`
}

export function reviewStartLink(req: ReviewRequest) {
  return `https://t.me/${state.botUsername}?start=review_${req.id}`
}

export function categoriesOf(ownerId: number): ReviewCategory[] {
  return db.owners[String(ownerId)]?.categories ?? []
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

const firstName = (n: string) => n.split(' ')[0] || n

/** Новая ссылка «Оценить»: за конкретную категорию или клиент выберет сам */
export function newRequest(owner: { id: number; name: string }, categoryId?: string): ReviewRequest {
  const cats = categoriesOf(owner.id)
  const cat = (categoryId ? cats.find((c) => c.id === categoryId) : undefined) ?? (cats.length === 1 ? cats[0] : undefined)
  const req: ReviewRequest = {
    id: newId(),
    ownerId: owner.id,
    ownerName: owner.name,
    categoryId: cat?.id,
    categoryIds: !cat && cats.length > 1 ? cats.slice(0, 8).map((c) => c.id) : undefined,
    service: cat ? cat.name : cats.length ? undefined : 'Работа',
    status: 'open',
    createdAt: Date.now(),
  }
  db.reviewRequests[req.id] = req
  save()
  return req
}

function pickCategory(req: ReviewRequest, categoryId: string | undefined): ReviewCategory | undefined {
  if (req.service || !categoryId) return undefined
  const cat = categoriesOf(req.ownerId).find((c) => c.id === categoryId && (req.categoryIds ?? []).includes(c.id))
  if (cat) {
    req.categoryId = cat.id
    req.service = cat.name
    save()
  }
  return cat
}

function addReview(req: ReviewRequest, from: any, stars: number): Review | null {
  if (req.status === 'done' || req.reviewId) return null
  const review: Review = {
    id: newId(),
    ownerId: req.ownerId,
    requestId: req.id,
    categoryId: req.categoryId,
    service: req.service ?? 'Работа',
    stars: Math.max(1, Math.min(5, Math.round(stars))),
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

function catLabel(req: ReviewRequest) {
  const cat = req.categoryId ? categoriesOf(req.ownerId).find((c) => c.id === req.categoryId) : undefined
  return cat ? `${cat.emoji} ${cat.name}` : (req.service ?? 'Работа')
}

function statsLine(ownerId: number) {
  const st = reviewStats(ownerId)
  return st.count ? `Сейчас ${st.rating.toFixed(1)} ⭐ · ${st.count} ${plural(st.count, 'отзыв', 'отзыва', 'отзывов')}` : 'Пока без отзывов — твой будет первым'
}

/** Автору — в чат с ботом: новый отзыв или дописанный комментарий */
async function notifyOwner(review: Review, commentOnly = false) {
  if (!db.owners[String(review.ownerId)]) return
  const catName = review.categoryId ? (categoriesOf(review.ownerId).find((c) => c.id === review.categoryId)?.name ?? review.service) : review.service
  const st = reviewStats(review.ownerId)
  const text = commentOnly
    ? `💬 <b>${esc(firstName(review.authorName))}</b> дописал(а) к отзыву ${STARS[review.stars]}\n<blockquote>${esc(review.comment ?? '')}</blockquote>`
    : [
        `${STARS[review.stars]} <b>Новый отзыв</b> · ${esc(catName)}`,
        `от ${esc(firstName(review.authorName))}`,
        review.comment ? `<blockquote>${esc(review.comment)}</blockquote>` : '',
        `<i>Рейтинг ${st.rating.toFixed(1)} ⭐ · ${st.count} ${plural(st.count, 'отзыв', 'отзыва', 'отзывов')}</i>`,
      ]
        .filter(Boolean)
        .join('\n')
  const url = state.webappUrl ? `${state.webappUrl.replace(/\/$/, '')}/?screen=myreviews` : ''
  await tgSafe('sendMessage', {
    chat_id: review.ownerId,
    text,
    parse_mode: 'HTML',
    disable_notification: commentOnly,
    reply_markup: rows(url ? [{ text: '⭐ Мои отзывы', web_app: { url } }] : [{ text: '⭐ Мои отзывы', url: reviewsLink(review.ownerId) }]),
  })
}

// ---------- для приложения ----------

/** Что показать клиенту на экране оценки */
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
  pickCategory(req, categoryId)
  if (!req.service && (req.categoryIds ?? []).length > 1) return { ok: false, error: 'category' }
  const review = addReview(req, from, stars)
  if (!review) return { ok: false, error: 'done' }
  const c = comment?.trim()
  if (c) {
    review.comment = short(c, 300)
    save()
  }
  awaitingComment.delete(from.id)
  await notifyOwner(review)
  return { ok: true }
}

// ---------- экран отзыва в чате с ботом ----------

/** Ждём комментарий от автора отзыва: 15 минут, текст сохраняется как часть отзыва */
const awaitingComment = new Map<number, { requestId: string; until: number; chatId?: number; messageId?: number }>()

function screenHead(req: ReviewRequest) {
  const cs = req.categoryId ? reviewStats(req.ownerId, req.categoryId) : null
  const cat = req.service || req.categoryId ? `\n${esc(catLabel(req))}${cs?.count ? ` · ${cs.rating.toFixed(1)} ⭐ (${cs.count})` : ''}` : ''
  return `⭐ <b>Отзыв · ${esc(req.ownerName)}</b>${cat}\n<i>${statsLine(req.ownerId)}</i>`
}

/** Выбор категории → звёзды (+ «Оценить в приложении») */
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

/** /start review_<id> — экран отзыва в чате с ботом */
export async function onReviewStart(chatId: number, from: any, id: string) {
  const req = db.reviewRequests[id]
  if (!req) return tgSafe('sendMessage', { chat_id: chatId, text: 'Ссылка на отзыв устарела — попроси новую 🙏' })
  if (from.id === req.ownerId) return tgSafe('sendMessage', { chat_id: chatId, text: 'Это твоя ссылка на отзыв — отправь её клиенту 🙂\nСебе оценку поставить нельзя' })
  const review = req.reviewId ? db.reviews[req.reviewId] : null
  if (review && review.authorId !== from.id) return tgSafe('sendMessage', { chat_id: chatId, text: 'По этой ссылке отзыв уже оставлен', reply_markup: rows([{ text: '⭐ Все отзывы', url: reviewsLink(req.ownerId) }]) })
  touchUser(from.id, nameOf(from))
  const r = review ? (review.comment ? thanksScreen(req, review) : commentScreen(req, review)) : reviewScreen(req)
  const sent = await tgSafe<any>('sendMessage', { chat_id: chatId, text: r.text, parse_mode: 'HTML', reply_markup: r.markup, link_preview_options: { is_disabled: true } })
  if (review && !review.comment && sent) awaitingComment.set(from.id, { requestId: req.id, until: Date.now() + 15 * 60_000, chatId, messageId: sent.message_id })
  return sent
}

/** callback rv:<bs|br|bq|bk>:<id>:<arg> — нажатия на экране отзыва */
export async function onReviewCallback(cq: any, a: string, id: string, arg: string): Promise<string> {
  const req = db.reviewRequests[id]
  const m = cq.message
  if (!req || !m) return 'Ссылка устарела'
  if (cq.from.id === req.ownerId) return 'Оценку ставит клиент'
  touchUser(cq.from.id, nameOf(cq.from))
  const chatId = m.chat.id as number
  const review = req.reviewId ? db.reviews[req.reviewId] : null
  if (a === 'bs') {
    if (req.status === 'done') return 'Отзыв уже оставлен'
    const cat = pickCategory(req, req.categoryIds?.[Number(arg)])
    await editScreen(chatId, m.message_id, reviewScreen(req))
    return cat ? `${cat.emoji} ${cat.name}` : ''
  }
  if (a === 'br') {
    if (review) return review.authorId === cq.from.id ? 'Оценка уже стоит' : 'По этой ссылке отзыв уже оставлен'
    if (!req.service && (req.categoryIds ?? []).length > 1) return 'Сначала выбери, за что оценка'
    const r = addReview(req, cq.from, Number(arg))
    if (!r) return 'Отзыв уже есть'
    awaitingComment.set(cq.from.id, { requestId: req.id, until: Date.now() + 15 * 60_000, chatId, messageId: m.message_id })
    await editScreen(chatId, m.message_id, commentScreen(req, r))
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
  await notifyOwner(review, true)
  return true
}

const MON = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']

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
