/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Живые карточки-картинки для друзей и работы: «Собираемся?», «Скинулись» / «Скинь», профиль-карта.
 * Храним минимум: кто нажал (id + имя) и его ответ. Текст переписки не храним.
 */
import type { LiveCard, LivePerson, Owner } from '../db.ts'
import { countTap, db, getOwner, newId, save, stepsOf, touchUser } from '../db.ts'
import { parseWhen } from '../parse.ts'
import { esc, tgSafe } from '../tg.ts'
import type { CardView, ChipView, MeetView, Person, ProfileView } from '../cards/render.ts'
import { plural } from '../cards/render.ts'
import { cardUrl, debounce, editPhotoCard, editPreviewCard, ensureButtons, prepare, previewOptions, sendPhotoCard, sendPreviewCard } from '../cards/send.ts'
import type { Markup } from './core.ts'
import { isStarted, nameOf, rows, short, state } from './core.ts'
import { categoriesOf, reviewStats, reviewsLink } from './reviews.ts'

const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']
const MON = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const first = (name: string) => name.trim().split(/\s+/)[0] || name
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
const money = (n: number) => Math.round(n).toLocaleString('ru-RU').replace(/\u00a0/g, ' ')

export function whenLabel(ts: number, now = Date.now()) {
  const d = new Date(ts)
  const hh = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const today = new Date(now).toDateString() === d.toDateString()
  const tomorrow = new Date(now + 86400_000).toDateString() === d.toDateString()
  const day = today ? 'Сегодня' : tomorrow ? 'Завтра' : `${cap(WD[d.getDay()])}, ${d.getDate()} ${MON[d.getMonth()]}`
  return `${day} · ${hh}`
}

function dueLabel(ts: number, now = Date.now()) {
  const d = new Date(ts)
  const today = new Date(now).toDateString() === d.toDateString()
  const tomorrow = new Date(now + 86400_000).toDateString() === d.toDateString()
  return today ? 'до вечера' : tomorrow ? 'до завтра' : `до ${WD[d.getDay()]}, ${d.getDate()} ${MON[d.getMonth()]}`
}

// ---------- разбор ----------

const MEET_TAGS: Array<[RegExp, string, string]> = [
  [/кино|фильм|сеанс/i, '🎬', 'Кино'],
  [/бар|пив|паб|выпить/i, '🍻', 'Бар'],
  [/кофе|кофейн/i, '☕', 'Кофе'],
  [/футбол/i, '⚽', 'Футбол'],
  [/баскет/i, '🏀', 'Баскетбол'],
  [/шашлык|пикник|мангал/i, '🔥', 'Пикник'],
  [/настолк|мафи/i, '🎲', 'Настолки'],
  [/приставк|плойк|игр|катк|дота|кс\b/i, '🎮', 'Игры'],
  [/днюх|день рожд|др\b/i, '🎂', 'Днюха'],
  [/концерт/i, '🎤', 'Концерт'],
  [/спорт|зал|трениров/i, '🏋️', 'Спорт'],
  [/гуля|прогул/i, '🚶', 'Прогулка'],
  [/ужин|ресторан|поесть|обед/i, '🍽️', 'Ужин'],
  [/пицц/i, '🍕', 'Пицца'],
  [/созвон|звонок|встреча по/i, '📞', 'Созвон'],
]

const CHIP_TAGS: Array<[RegExp, string]> = [
  [/пицц/i, '🍕'], [/суши|ролл/i, '🍣'], [/такси/i, '🚕'], [/кино/i, '🎬'], [/билет|концерт/i, '🎟️'], [/подар/i, '🎁'],
  [/бар|пив/i, '🍻'], [/продукт|магазин|еда/i, '🛒'], [/ужин|ресторан|кафе/i, '🍽️'], [/бензин|заправ/i, '⛽'], [/кварт|аренд/i, '🏠'],
]

const TIME_HINT = /\d:\d|\d{1,2}\s?(ч|час)|сегодня|завтра|послезавтра|^(пн|вт|ср|чт|пт|сб|вс)$|понед|вторн|сред|четв|пятн|суббот|воскр|утр|вечер|днём|днем|ночь/i

/** «кино пт 19:00 · Синема Парк» → время, место, название */
export function parseMeet(raw: string, now = Date.now()) {
  let text = raw.trim()
  let place: string | undefined
  const sep = text.match(/\s[·@|]\s?|,\s/)
  if (sep && sep.index !== undefined) {
    place = text.slice(sep.index + sep[0].length).trim() || undefined
    text = text.slice(0, sep.index).trim()
  }
  let when: number | undefined
  // «5 дек 19:00», «12 января»
  const dm = text.match(/(?:^|\s)(\d{1,2})\s?(янв|фев|мар|апр|ма[йя]|июн|июл|авг|сен|окт|ноя|дек)\S*(?:\s+(?:в\s+)?(\d{1,2})[:.](\d{2}))?(?=\s|$)/i)
  if (dm) {
    const month = ['янв', 'фев', 'мар', 'апр', 'ма', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'].findIndex((m) => dm[2].toLowerCase().startsWith(m))
    const d = new Date(now)
    d.setMonth(month, Number(dm[1]))
    d.setHours(dm[3] ? Number(dm[3]) : 19, dm[4] ? Number(dm[4]) : 0, 0, 0)
    if (d.getTime() < now - 86400_000) d.setFullYear(d.getFullYear() + 1)
    when = d.getTime()
    text = text.replace(dm[0], ' ').replace(/\s+/g, ' ').trim()
  }
  const words = text.split(/\s+/).filter(Boolean)
  let rest = words
  outer: for (let i = 0; i < (when ? 0 : words.length); i++) {
    for (let len = Math.min(3, words.length - i); len >= 1; len--) {
      const phrase = words.slice(i, i + len).join(' ').replace(/^(в|во|на)\s+/i, '')
      if (!TIME_HINT.test(phrase)) continue
      let t = parseWhen(phrase, now)
      // «пт 19:00» в саму пятницу до 19:00 — это сегодня, а не через неделю
      if (t !== null && t - now > 6.5 * 86400_000 && t - 7 * 86400_000 > now) t -= 7 * 86400_000
      if (t !== null && t > now - 3600_000) {
        when = t
        rest = [...words.slice(0, i), ...words.slice(i + len)].filter((w, j, arr) => !(j === arr.length - 1 && /^(в|во|на)$/i.test(w)))
        break outer
      }
    }
  }
  const title = rest.join(' ').replace(/^[,.\-–\s]+|[,.\-–\s]+$/g, '')
  const tag = MEET_TAGS.find(([re]) => re.test(`${title} ${place ?? ''}`))
  return { title: cap(title), when, place, emoji: tag?.[1] ?? '📍', tag: tag?.[2] ?? 'Встреча' }
}

const CUR: Array<[RegExp, string]> = [[/^(₽|р\.?|руб\.?|рублей|рубля)$/i, '₽'], [/^(грн|₴|uah|гривен|гривны)$/i, '₴'], [/^(\$|usd|долл\S*)$/i, '$'], [/^(€|eur|евро)$/i, '€'], [/^(zł|zl|pln|злот\S*)$/i, 'zł']]

/** «2400 на 4 пицца», «500 за билеты до пт» */
export function parseChip(raw: string, now = Date.now()) {
  let text = ` ${raw.trim()} `
  let currency = '₽'
  const m = text.match(/\s(\d[\d\s]*(?:[.,]\d+)?)\s?(к|тыс\.?)?\s?(₽|р\.?|руб\.?|рублей|рубля|грн|₴|uah|\$|usd|€|eur|евро|zł|zl|pln)?(?=\s)/i)
  if (!m) return null
  let total = Number(m[1].replace(/\s/g, '').replace(',', '.'))
  if (m[2]) total *= 1000
  if (m[3]) currency = CUR.find(([re]) => re.test(m[3]))?.[1] ?? currency
  if (!Number.isFinite(total) || total <= 0 || total > 10_000_000) return null
  text = text.replace(m[0], ' ')
  let n = 1
  const nm = text.match(/\s(?:на|делим на|÷|\/)\s?(\d{1,2})(?:\s?(?:чел\S*|человек\S*|друз\S*))?(?=\s)/i)
  if (nm) {
    n = Math.max(1, Math.min(30, Number(nm[1])))
    text = text.replace(nm[0], ' ')
  }
  let dueAt: number | undefined
  const dm = text.match(/\s(до|к)\s(\S+(?:\s\d{1,2}:\d{2})?)(?=\s)/i)
  if (dm) {
    const t = parseWhen(dm[2], now)
    if (t !== null) {
      const d = new Date(t)
      if (!/\d:\d/.test(dm[2])) d.setHours(20, 0, 0, 0)
      dueAt = d.getTime()
      text = text.replace(dm[0], ' ')
    }
  }
  const title = text.replace(/\s(за|на)\s*$/i, ' ').replace(/^\s*(за)\s/i, ' ').replace(/\s+/g, ' ').trim()
  const emoji = CHIP_TAGS.find(([re]) => re.test(title))?.[1] ?? '💸'
  return { total, n, currency, dueAt, title: cap(title) || (n > 1 ? 'Скинемся' : 'Перевод'), emoji }
}

export function newLive(kind: 'meet' | 'chip', owner: { id: number; name: string }, raw: string): LiveCard | null {
  const now = Date.now()
  const base = { id: newId(), ownerId: owner.id, ownerName: owner.name, people: [] as LivePerson[], status: 'draft' as const, inline: [], msgs: [], createdAt: now, updatedAt: now }
  let card: LiveCard
  if (kind === 'meet') {
    const p = parseMeet(raw, now)
    card = { ...base, kind, title: p.title, emoji: p.emoji, tag: p.tag, when: p.when, place: p.place, people: [{ id: owner.id, name: first(owner.name), at: now, ans: 'yes' }] }
  } else {
    const p = parseChip(raw, now)
    if (!p) return null
    card = { ...base, kind, title: p.title, emoji: p.emoji, total: p.total, n: p.n, currency: p.currency, dueAt: p.dueAt }
  }
  db.live[card.id] = card
  // черновики из инлайна (по одному на каждую букву запроса) не копим: сутки и не больше 20 на человека
  const mine = Object.values(db.live).filter((c) => c.status === 'draft' && c.ownerId === owner.id).sort((a, b) => b.createdAt - a.createdAt)
  for (const c of mine.slice(20)) delete db.live[c.id]
  for (const [k, c] of Object.entries(db.live)) if (c.status === 'draft' && now - c.createdAt > 24 * 3600_000) delete db.live[k]
  save()
  return card
}

// ---------- вид ----------

const person = (p: { id: number; name: string }): Person => ({ id: p.id, name: first(p.name) })

export function viewOf(c: LiveCard): MeetView | ChipView {
  if (c.kind === 'meet')
    return {
      kind: 'meet',
      emoji: c.emoji,
      tag: c.tag ?? 'Встреча',
      title: c.title,
      when: c.when ? whenLabel(c.when) : undefined,
      place: c.place,
      yes: c.people.filter((p) => p.ans === 'yes').map(person),
      late: c.people.filter((p) => p.ans === 'late').map(person),
      no: c.people.filter((p) => p.ans === 'no').map(person),
    }
  return {
    kind: 'chip',
    emoji: c.emoji,
    title: c.title,
    total: c.total ?? 0,
    n: c.n ?? 1,
    currency: c.currency ?? '₽',
    payer: person({ id: c.ownerId, name: c.ownerName }),
    paid: c.people.map(person),
    due: c.dueAt ? dueLabel(c.dueAt) : undefined,
    done: c.status === 'done',
  }
}

function per(c: LiveCard) {
  return (c.total ?? 0) / Math.max(1, c.n ?? 1)
}

export function markupOf(c: LiveCard): Markup {
  if (c.kind === 'meet')
    return rows([
      { text: '✅ Иду', callback_data: `lv:y:${c.id}` },
      { text: '⏱ Опоздаю', callback_data: `lv:l:${c.id}` },
      { text: '❌ Не иду', callback_data: `lv:n:${c.id}` },
    ])
  if (c.status === 'done') return rows()
  if ((c.n ?? 1) > 1) return rows([{ text: `💸 Я скинул · ${money(per(c))} ${c.currency}`, callback_data: `lv:p:${c.id}` }])
  if (!c.people.length)
    return rows([
      { text: '💸 Скинул', callback_data: `lv:p:${c.id}` },
      { text: `✓ ${short(first(c.ownerName), 12)}: получил`, callback_data: `lv:ok:${c.id}` },
    ])
  return rows([
    { text: '✓ Получил', callback_data: `lv:ok:${c.id}` },
    { text: '↩ Ещё не скинул', callback_data: `lv:p:${c.id}` },
  ])
}

export function captionOf(c: LiveCard, withLink = false): string {
  const link = withLink ? `\n<a href="https://t.me/${state.botUsername}?start=lv_${c.id}">Открыть в Reshaps</a>` : ''
  if (c.kind === 'meet') {
    const v = viewOf(c) as MeetView
    const head = `${c.emoji} <b>Собираемся?</b> ${esc(short(c.title || c.tag || 'Встреча', 60))}${v.when ? ` · ${esc(v.when)}` : ''}`
    return `${head}\nИдут ${v.yes.length} · опоздают ${v.late.length} · не идут ${v.no.length}${link}`
  }
  const total = `${money(c.total ?? 0)} ${c.currency}`
  if ((c.n ?? 1) > 1) {
    const done = c.status === 'done'
    return `${c.emoji} <b>${done ? 'Все скинулись ✓' : 'Скинулись'}</b> · ${esc(short(c.title, 60))}\n${total} на ${c.n} · по ${money(per(c))} ${c.currency} · скинули ${c.people.length} из ${(c.n ?? 1) - 1}${link}`
  }
  const who = c.people[0]
  const st = c.status === 'done' ? 'Получено ✓' : who ? `${esc(who.name)} скинул(а), ждём «Получил»` : `Скинь ${esc(first(c.ownerName))}${c.dueAt ? ` · ${dueLabel(c.dueAt)}` : ''}`
  return `${c.emoji} <b>${total}</b> · ${esc(short(c.title, 60))}\n${st}${link}`
}

/** Текстовая карточка — если картинку нарисовать не вышло */
export function textOf(c: LiveCard): { text: string; markup: Markup } {
  const names = (list: LivePerson[]) => list.map((p) => esc(p.name)).join(', ') || '—'
  if (c.kind === 'meet') {
    const by = (a: string) => c.people.filter((p) => p.ans === a)
    const text = [
      `${c.emoji} <b>Собираемся?</b> ${esc(c.title || c.tag || '')}`,
      [c.when ? whenLabel(c.when) : '', c.place ? esc(c.place) : ''].filter(Boolean).join(' · '),
      `<blockquote>✅ Идут (${by('yes').length}): ${names(by('yes'))}\n⏱ Опоздают (${by('late').length}): ${names(by('late'))}\n❌ Не идут (${by('no').length}): ${names(by('no'))}</blockquote>`,
    ].filter(Boolean)
    return { text: text.join('\n'), markup: markupOf(c) }
  }
  return { text: `${captionOf(c)}${c.people.length ? `\n<blockquote>💸 ${names(c.people)}</blockquote>` : ''}`, markup: markupOf(c) }
}

// ---------- инлайн ----------

/** Как отправлять карточки в чаты: text — обычный текст с кнопками (как до картинок), preview — текст + картинка-превью */
export const CARD_STYLE = process.env.CARD_STYLE === 'preview' ? 'preview' : 'text'

function titles(c: LiveCard) {
  const t = c.kind === 'meet' ? `${c.emoji} Собираемся? ${c.title || c.tag}` : `${c.emoji} ${(c.n ?? 1) > 1 ? 'Скинулись' : 'Скинь'}: ${money(c.total ?? 0)} ${c.currency}`
  const d =
    c.kind === 'meet'
      ? [c.when ? whenLabel(c.when) : 'Время можно дописать: пт 19:00', c.place].filter(Boolean).join(' · ')
      : (c.n ?? 1) > 1
        ? `На ${c.n} · по ${money(per(c))} ${c.currency} · ${c.title}`
        : `${c.title}${c.dueAt ? ` · ${dueLabel(c.dueAt)}` : ''} · жмут «Скинул»`
  return { t, d }
}

/** Кнопки текстовой карточки: действия + «Картинка» (открывает живую картинку в чате с ботом) */
function textMarkup(c: LiveCard): Markup {
  if (c.status === 'done') return markupOf(c)
  return { inline_keyboard: [...markupOf(c).inline_keyboard, [{ text: '🖼 Картинка', url: `https://t.me/${state.botUsername}?start=lv_${c.id}` }]] }
}

/**
 * Инлайн-результат: обычная текстовая карточка с кнопками и запасной ссылкой «Нет кнопок?».
 */
/** Инлайн: собеседник может не видеть кнопки (у него тоже Reshaps) — маленькая ссылка-запаска */
function inlineText(c: LiveCard, text: string) {
  return c.status === 'done' ? text : `${text}\n<i><a href="https://t.me/${state.botUsername}?start=lv_${c.id}">Нет кнопок? Открой карточку</a></i>`
}

export async function liveInlineResults(c: LiveCard, share = ''): Promise<any[]> {
  const { t, d } = titles(c)
  const r = textOf(c)
  c.photo = false
  const out: any[] = [
    { type: 'article', id: `${share}${c.id}`, title: t, description: d, input_message_content: { message_text: inlineText(c, r.text), parse_mode: 'HTML', link_preview_options: { is_disabled: true } }, reply_markup: textMarkup(c) },
  ]
  return out
}

export function onLiveChosen(resultId: string, inlineMessageId?: string): boolean {
  const m = resultId.match(/^(p_)?(?:s_)?([a-z0-9]+)/i)
  const c = m ? db.live[m[2]] : undefined
  if (!c || !m) return false
  if (c.status === 'draft') c.status = 'open'
  if (inlineMessageId && !c.inline.includes(inlineMessageId)) c.inline = [...c.inline, inlineMessageId].slice(-30)
  if (inlineMessageId && m[1]) c.previewIds = [...new Set([...(c.previewIds ?? []), inlineMessageId])].slice(-30)
  c.updatedAt = Date.now()
  save()
  countTap(`live.${c.kind}.sent${m[1] ? '.preview' : ''}`)
  console.log(`[live] sent ${c.kind} style=${m[1] ? 'preview' : 'text'} inline=${inlineMessageId ? 'yes' : 'no'}`)
  // как у заказов: через секунду правим карточку с полной клавиатурой, чтобы она точно дошла до всех
  if (inlineMessageId) setTimeout(() => refreshLive(c, 0), 1200)
  return true
}

// ---------- правки ----------

export function refreshLive(c: LiveCard, delay = 700) {
  debounce(`lv:${c.id}`, () => editLive(c), delay)
}

async function editLive(c: LiveCard) {
  const view = viewOf(c)
  const markup = markupOf(c)
  const t = textOf(c)
  const editText = (target: Record<string, unknown>, text = t.text) =>
    tgSafe('editMessageText', { ...target, text, parse_mode: 'HTML', reply_markup: markup, link_preview_options: { is_disabled: true } })
  for (const id of c.inline) {
    if (c.previewIds?.includes(id) || c.preview) {
      if (!(await editPreviewCard(id, view, captionOf(c), markup))) await editText({ inline_message_id: id })
    } else if (c.photo) {
      if (!(await editPhotoCard({ inlineMessageId: id }, view, captionOf(c), markup)))
        await tgSafe('editMessageCaption', { inline_message_id: id, caption: captionOf(c), parse_mode: 'HTML', reply_markup: markup })
    } else {
      const ok = await tgSafe('editMessageText', { inline_message_id: id, text: inlineText(c, t.text), parse_mode: 'HTML', reply_markup: textMarkup(c), link_preview_options: { is_disabled: true } })
      console.log(`[live] inline text edit ${ok ? 'ok' : 'failed'} buttons=${textMarkup(c).inline_keyboard.flat().length}`)
    }
  }
  if (c.business && !c.preview && !c.photo) {
    const ok = await tgSafe('editMessageText', { business_connection_id: c.business.connectionId, chat_id: c.business.chatId, message_id: c.business.messageId, text: dmText(c), parse_mode: 'HTML', reply_markup: textMarkup(c), link_preview_options: { is_disabled: true } })
    console.log(`[live] business text edit ${ok ? 'ok' : 'failed'} buttons=${textMarkup(c).inline_keyboard.flat().length}`)
  } else if (c.business) {
    const where = { connectionId: c.business.connectionId, chatId: c.business.chatId, messageId: c.business.messageId }
    const target = { business_connection_id: where.connectionId, chat_id: where.chatId, message_id: where.messageId }
    if (c.preview) {
      if (!(await editPreviewCard(where, view, captionOf(c, true), markup))) await editText(target)
    } else if (c.photo) {
      if (!(await editPhotoCard(where, view, captionOf(c, true), markup)))
        await tgSafe('editMessageCaption', { ...target, caption: captionOf(c, true), parse_mode: 'HTML', reply_markup: markup })
    } else await editText(target)
  }
  for (const m of c.msgs) {
    const target = { chat_id: m.chatId, message_id: m.messageId }
    const mk = m.chatId === c.ownerId ? shareMarkup(c) : markup
    if (m.text) await tgSafe('editMessageText', { ...target, text: t.text, parse_mode: 'HTML', reply_markup: mk })
    else if (!(await editPhotoCard({ chatId: m.chatId, messageId: m.messageId }, view, captionOf(c), mk)))
      await tgSafe('editMessageCaption', { ...target, caption: captionOf(c), parse_mode: 'HTML', reply_markup: mk })
  }
}

/** В чате с ботом у автора — ещё кнопка «Отправить в чат» */
function shareMarkup(c: LiveCard): Markup {
  return { inline_keyboard: [...markupOf(c).inline_keyboard, [{ text: '📤 Отправить в чат', switch_inline_query: `#${c.id}` }]] }
}

// ---------- кнопки ----------

async function notifyOwner(c: LiveCard, text: string, markup?: Markup) {
  const owner = db.owners[String(c.ownerId)]
  if (!isStarted(c.ownerId)) return
  await tgSafe('sendMessage', { chat_id: owner?.userChatId ?? c.ownerId, text, parse_mode: 'HTML', disable_notification: true, reply_markup: markup })
}

/** callback lv:<действие>:<id> → текст ответа на нажатие */
export async function onLiveCallback(cq: any, action: string, id: string, arg?: string): Promise<string> {
  const c = db.live[id]
  if (!c) return 'Карточка устарела'
  const from = cq.from
  touchUser(from.id, nameOf(from))
  if (cq.inline_message_id && !c.inline.includes(cq.inline_message_id)) c.inline = [...c.inline, cq.inline_message_id].slice(-30)
  if (c.status === 'draft') c.status = 'open'
  const me = c.people.find((p) => p.id === from.id)
  const now = Date.now()
  let reply = ''
  if (c.kind === 'meet') {
    const ans = ({ y: 'yes', l: 'late', n: 'no' } as const)[action as 'y' | 'l' | 'n']
    if (!ans) return ''
    if (me?.ans === ans) {
      c.people = c.people.filter((p) => p.id !== from.id)
      reply = 'Убрал твой ответ'
    } else {
      if (me) {
        me.ans = ans
        me.at = now
      } else c.people.push({ id: from.id, name: first(nameOf(from)), at: now, ans })
      c.people = c.people.slice(-60)
      reply = ans === 'yes' ? '✅ Ты идёшь' : ans === 'late' ? '⏱ Отметил: опоздаешь' : '❌ Отметил: не идёшь'
    }
  } else if (action === 'p') {
    if (from.id === c.ownerId) return (c.n ?? 1) > 1 ? 'Это твой сбор — ты платишь за всех' : 'Это твоя карточка — жми «Получил», когда придут деньги'
    if (c.status === 'done') return 'Уже закрыто ✓'
    if (me) {
      c.people = c.people.filter((p) => p.id !== from.id)
      reply = 'Отменил'
    } else {
      if ((c.n ?? 1) === 1 && c.people.length) return `Уже скинул(а) ${c.people[0].name}`
      if ((c.n ?? 1) > 1 && c.people.length >= (c.n ?? 1) - 1) return 'Уже все скинули'
      c.people.push({ id: from.id, name: first(nameOf(from)), at: now })
      reply = `💸 Отметил: ${money(per(c))} ${c.currency}`
      const name = esc(first(nameOf(from)))
      if ((c.n ?? 1) > 1) {
        if (c.people.length >= (c.n ?? 1) - 1) c.status = 'done'
        void notifyOwner(c, `💸 ${name} скинул(а) ${money(per(c))} ${c.currency} · ${esc(c.title)}${c.status === 'done' ? '\n🎉 Все скинулись' : ''}`)
      } else void notifyOwner(c, `💸 ${name} скинул(а) ${money(c.total ?? 0)} ${c.currency} · ${esc(c.title)}\nПроверь и подтверди`, rows([{ text: '✓ Получил', callback_data: `lv:ok:${c.id}` }]))
    }
  } else if (action === 'ok') {
    if (from.id !== c.ownerId) return `Эту кнопку жмёт ${first(c.ownerName)}, когда получит`
    if (c.status === 'done') return 'Уже отмечено ✓'
    c.status = 'done'
    c.confirmed = true
    reply = 'Получено ✓'
  } else return ''
  void arg
  c.updatedAt = now
  save()
  countTap(`live.${c.kind}.${action}`)
  refreshLive(c)
  return reply
}

// ---------- отправка ----------

/** В личку от имени владельца: картинка + только callback/url-кнопки, ссылка «Открыть в Reshaps» в подписи */
export async function sendLiveBusiness(c: LiveCard, connectionId: string, chatId: number, sendText: (r: { text: string; markup: Markup }) => Promise<any | null>) {
  c.status = 'open'
  const markup = markupOf(c)
  let sent = CARD_STYLE === 'preview' ? await sendPreviewCard({ chatId, connectionId }, viewOf(c), captionOf(c, true), markup) : null
  if (sent) {
    c.preview = true
    c.photo = false
    await ensureButtons('live', { business_connection_id: connectionId, chat_id: chatId, message_id: sent.message_id }, sent, markup)
  } else {
    c.photo = false
    c.preview = false
    sent = await sendText({ text: dmText(c), markup: textMarkup(c) })
  }
  if (sent) c.business = { connectionId, chatId, messageId: sent.message_id }
  c.updatedAt = Date.now()
  save()
  countTap(`live.${c.kind}.dm`)
  return sent
}

/** В личке кнопки у собеседника могут не показываться — главное ссылка в тексте */
export function dmText(c: LiveCard) {
  const link = `https://t.me/${state.botUsername}?start=lv_${c.id}`
  const cta = c.status === 'done' ? '' : c.kind === 'meet' ? `\n\n👉 <a href="${link}"><b>Ответить: иду / опоздаю / не иду</b></a>` : `\n\n👉 <a href="${link}"><b>Отметить «Скинул»</b></a>`
  return `${textOf(c).text}${cta}`
}

/** В чате с ботом: карточка + «Отправить в чат» */
export async function sendLivePrivate(c: LiveCard, chatId: number) {
  c.status = 'open'
  const markup = shareMarkup(c)
  const sent = await sendPhotoCard({ chatId }, viewOf(c), captionOf(c), markup)
  if (sent) c.msgs = [...c.msgs, { chatId, messageId: sent.message_id }].slice(-10)
  else {
    const t = textOf(c)
    const m = await tgSafe<any>('sendMessage', { chat_id: chatId, text: t.text, parse_mode: 'HTML', reply_markup: markup })
    if (m) c.msgs = [...c.msgs, { chatId, messageId: m.message_id, text: true }].slice(-10)
  }
  c.updatedAt = Date.now()
  save()
}

/** /start lv_<id>: та же карточка текстом с кнопками — для клиентов, где кнопки под картинкой не видны */
export async function onLiveStart(chatId: number, id: string) {
  const c = db.live[id]
  if (!c) return tgSafe('sendMessage', { chat_id: chatId, text: 'Карточка не найдена или устарела' })
  const markup = chatId === c.ownerId ? shareMarkup(c) : markupOf(c)
  // живая картинка: нажатия здесь обновляют и карточку в чате
  const photo = await sendPhotoCard({ chatId }, viewOf(c), `${captionOf(c)}\n<i>Нажми кнопку — карточка в чате обновится сама</i>`, markup)
  if (photo) {
    c.msgs = [...c.msgs, { chatId, messageId: photo.message_id }].slice(-10)
    save()
    return photo
  }
  const t = textOf(c)
  const m = await tgSafe<any>('sendMessage', { chat_id: chatId, text: `${t.text}\n\n<i>Нажми кнопку — карточка в чате обновится сама</i>`, parse_mode: 'HTML', reply_markup: markup })
  if (m) {
    c.msgs = [...c.msgs, { chatId, messageId: m.message_id, text: true }].slice(-10)
    save()
  }
  return m
}

// ---------- профиль-карта ----------

export function profileView(ownerId: number): ProfileView {
  const owner = db.owners[String(ownerId)]
  const name = owner?.name ?? db.users[String(ownerId)]?.name ?? 'Reshaps'
  const total = reviewStats(ownerId)
  const cats = categoriesOf(ownerId)
    .map((k) => ({ emoji: k.emoji, name: k.name, ...reviewStats(ownerId, k.id) }))
    .sort((a, b) => b.count - a.count)
    .map((k) => ({ emoji: k.emoji, name: k.name, rating: k.rating, count: k.count }))
  const orders = Object.values(db.orders).filter((o) => o.ownerId === ownerId && o.kind !== 'task' && o.step >= stepsOf(o).length - 1).length
  const deals = Object.values(db.deals).filter((d) => d.status === 'done' && (d.creator.id === ownerId || d.partner?.id === ownerId)).length
  const badges: ProfileView['badges'] = []
  if (orders) badges.push({ emoji: '🤝', title: `${orders} ${plural(orders, 'сделка', 'сделки', 'сделок')}`, sub: 'заказы сданы', color: '#0a84ff' })
  if (deals) badges.push({ emoji: '🎯', title: `${deals} ${plural(deals, 'обещание сдержано', 'обещания сдержано', 'обещаний сдержано')}`, sub: 'договорились — сделано', color: '#30d158' })
  if (total.count) badges.push({ emoji: '⭐', title: `${total.count} ${plural(total.count, 'отзыв', 'отзыва', 'отзывов')}`, sub: `средняя ${total.rating.toFixed(1)}`, color: '#ffd60a' })
  if (!badges.length) badges.push({ emoji: '✨', title: 'Новичок в Reshaps', sub: 'первые карточки впереди', color: '#bf5af2' })
  return {
    kind: 'profile',
    owner: { id: ownerId, name, username: owner?.username },
    about: cats.length ? cats.slice(0, 2).map((k) => k.name.toLowerCase()).join(' и ') : undefined,
    rating: total.rating,
    count: total.count,
    cats,
    badges,
  }
}

function profileCaption(v: ProfileView) {
  return `👤 <b>${esc(v.owner.name)}</b>${v.count ? ` · ${v.rating.toFixed(1)} ⭐ · ${v.count} ${plural(v.count, 'отзыв', 'отзыва', 'отзывов')}` : ''}`
}

function profileMarkup(ownerId: number): Markup {
  return rows([{ text: '⭐ Все отзывы', url: reviewsLink(ownerId) }])
}

export async function profileInlineResult(owner: Owner): Promise<any | null> {
  const v = profileView(owner.id)
  const img = state.webappUrl ? await prepare(v) : null
  if (!img) return null
  return {
    type: 'article',
    id: `pf_${owner.id}_${img.hash.slice(0, 8)}`,
    title: '👤 Моя карта',
    description: v.count ? `${v.rating.toFixed(1)} ⭐ · ${v.count} отзывов · категории и значки` : 'Имя, категории и значки',
    thumbnail_url: cardUrl(img.hash),
    input_message_content: { message_text: profileCaption(v), parse_mode: 'HTML', link_preview_options: previewOptions(img.hash) },
    reply_markup: profileMarkup(owner.id),
  }
}

/** Инлайн «Моя карта» текстом: лёгкая, без картинки — работает у всех */
export function profileTextResult(owner: Owner) {
  const v = profileView(owner.id)
  return {
    type: 'article',
    id: `pt_${owner.id}_${Date.now().toString(36)}`,
    title: '👤 Моя карта',
    description: v.count ? `${v.rating.toFixed(1)} ★ · ${v.count} ${plural(v.count, 'отзыв', 'отзыва', 'отзывов')} — ссылка на все отзывы` : 'Имя и ссылка на твои отзывы',
    input_message_content: { message_text: `${profileCaption(v)}\n\n👉 <a href="${reviewsLink(owner.id)}"><b>Мои отзывы</b></a>`, parse_mode: 'HTML', link_preview_options: { is_disabled: true } },
    reply_markup: profileMarkup(owner.id),
  }
}

export async function sendProfile(ownerId: number, to: { chatId: number; connectionId?: string }) {
  const v = profileView(ownerId)
  countTap('live.profile')
  const markup = to.connectionId ? profileMarkup(ownerId) : { inline_keyboard: [...profileMarkup(ownerId).inline_keyboard, [{ text: '📤 Отправить в чат', switch_inline_query: 'карта' }]] }
  if (to.connectionId) {
    // в личке — обычный текст со ссылкой на отзывы
    return tgSafe<any>('sendMessage', {
      business_connection_id: to.connectionId,
      chat_id: to.chatId,
      text: `${profileCaption(v)}\n\n👉 <a href="${reviewsLink(ownerId)}"><b>Мои отзывы</b></a>`,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: markup,
    })
  }
  return sendPhotoCard(to, v as CardView, profileCaption(v), markup)
}

/** Команды текстом (чат с ботом, лички): «собираемся …», «скинь 500 …», «чек 2400 на 4», «карта» */
export function matchLiveCommand(text: string, requireDot = false): { kind: 'meet' | 'chip' | 'profile'; body: string } | null {
  const t = text.trim()
  const dot = requireDot ? '[./]' : '[./]?'
  let m = t.match(new RegExp(`^${dot}(собираемся\\??|встреча|сбор)(?:\\s+([\\s\\S]*))?$`, 'i'))
  if (m) return { kind: 'meet', body: m[2] ?? '' }
  m = t.match(new RegExp(`^${dot}(скинь|скинемся|скинуться|скинулись|чек|сплит)\\s+([\\s\\S]+)$`, 'i'))
  if (m) return { kind: 'chip', body: m[2] }
  if (new RegExp(`^${dot}(карта|моя карта)$`, 'i').test(t)) return { kind: 'profile', body: '' }
  return null
}

export { getOwner }
