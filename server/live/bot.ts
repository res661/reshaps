import { canSee, createSpace, shareText, spaceLink } from './spaces.ts'
/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Живые карточки в Telegram: инлайн @reshapsbot (только карточки, созданные в приложении),
 * нажатия кнопок в любых чатах, тест и своё настроение — в чате с ботом.
 */
import type { LiveCard, Member } from '../db.ts'
import { countTap, db, save } from '../db.ts'
import { esc, tg, tgSafe } from '../tg.ts'
import { appRow, nameOf, rows, state } from '../bot/core.ts'
import { answerTest, press, setMood } from './model.ts'
import { inlineResult, refresh, remember } from './send.ts'

const member = (u: any): Member => ({ id: u.id, name: nameOf(u) })
const awaitingMood = new Map<number, { cardId: string; at: number }>()

/** Карточки, которые человек может отправить: свои + те, где он участник */
export function cardsOf(uid: number): LiveCard[] {
  return Object.values(db.cards)
    .filter((c) => !c.closed && canSee(c, uid))
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function onInlineQuery(q: any) {
  const query = String(q.query ?? '').trim()
  const uid = q.from.id as number
  let list: LiveCard[]
  const m = query.match(/^card_(\w+)$/)
  if (m) {
    const c = db.cards[m[1]]
    list = c && !c.closed ? [c] : []
  } else if (!query) list = cardsOf(uid).slice(0, 8)
  else list = cardsOf(uid).filter((c) => c.title.toLowerCase().includes(query.toLowerCase())).slice(0, 8)
  const results = []
  for (const c of list) {
    try {
      results.push(await inlineResult(c))
    } catch (err) {
      console.warn('[live] inline result:', (err as Error).message)
    }
  }
  countTap(`inline.${m ? 'card' : 'list'}`)
  await tg('answerInlineQuery', {
    inline_query_id: q.id,
    results,
    cache_time: 0,
    is_personal: true,
    ...(state.webappUrl ? { button: { text: results.length ? '➕ Новая карточка в Reshaps' : 'Создай карточку в Reshaps', web_app: { url: state.webappUrl } } } : {}),
  })
}

/** Карточку выбрали в инлайне — запоминаем копию, чтобы обновлять её у всех */
export function onChosen(r: any) {
  const id = String(r.result_id ?? '').split('.')[0]
  const c = db.cards[id]
  if (c && r.inline_message_id) remember(c, r.inline_message_id)
}

/** Кнопка на карточке в чате: L:<действие>:<id>:<аргумент> */
export async function onLiveCallback(cq: any): Promise<boolean> {
  const data: string = cq.data ?? ''
  if (!data.startsWith('L:')) return false
  const [, act, id, arg] = data.split(':')
  const card = db.cards[id]
  if (!card) {
    await tgSafe('answerCallbackQuery', { callback_query_id: cq.id, text: 'Карточку удалили', show_alert: false })
    return true
  }
  if (cq.inline_message_id) remember(card, cq.inline_message_id)
  const r = press(card, member(cq.from), act, Number(arg) || 0)
  countTap(`live.${card.kind}.${act}`)
  if (r.url === 'test') {
    await tgSafe('answerCallbackQuery', { callback_query_id: cq.id, url: `https://t.me/${state.botUsername}?start=t_${card.id}` })
    return true
  }
  await tgSafe('answerCallbackQuery', { callback_query_id: cq.id, text: r.toast ?? '', show_alert: !!r.alert })
  // «🔥 Я тут» из вечернего напоминания в чате с ботом — меняем сообщение на итог
  if (cq.message && card.kind === 'streak' && act === 'c')
    await tgSafe('editMessageText', { chat_id: cq.message.chat.id, message_id: cq.message.message_id, text: `${esc(card.emoji)} <b>${esc(card.title)}</b>\n${esc(r.toast ?? '')}`, parse_mode: 'HTML', reply_markup: rows(appRow('Мои стрики', 'screen=streaks')) })
  if (r.changed) {
    save()
    refresh(card)
  }
  return true
}

// ---------- тест в чате с ботом ----------

function testQuestion(card: LiveCard, qi: number) {
  const q = card.questions![qi]
  const total = card.questions!.length
  return {
    text: `${esc(card.emoji)} <b>${esc(card.title)}</b>\n\n<b>${qi + 1}/${total}.</b> ${esc(q.q)}\n\n<i>Как ответил(а) бы ${esc(card.ownerName.split(' ')[0])}?</i>`,
    reply_markup: rows(...q.options.map((o, i) => [{ text: o, callback_data: `T:${card.id}:${qi}:${i}` }])),
  }
}

function testResult(card: LiveCard, uid: number) {
  const qs = card.questions ?? []
  const a = card.answers?.[uid] ?? []
  const score = a.filter((x, i) => x === qs[i]?.correct).length
  const verdict = score === qs.length ? 'Идеально! 💞' : score >= qs.length * 0.6 ? 'Хорошо знаешь 😎' : 'Есть что узнать 🙂'
  const lines = qs.map((q, i) => `${a[i] === q.correct ? '✅' : '❌'} ${esc(q.q)} — <b>${esc(q.options[q.correct ?? 0])}</b>`)
  return `${esc(card.emoji)} <b>${score}/${qs.length}</b> · ${verdict}\n\n${lines.join('\n')}\n\nРезультат уже на карточке в чате.`
}

export async function onTestCallback(cq: any): Promise<boolean> {
  const data: string = cq.data ?? ''
  if (!data.startsWith('T:')) return false
  const [, id, qi, oi] = data.split(':')
  const card = db.cards[id]
  const m = cq.message
  if (!card || card.kind !== 'test' || !m) {
    await tgSafe('answerCallbackQuery', { callback_query_id: cq.id, text: 'Тест удалили' })
    return true
  }
  const r = answerTest(card, member(cq.from), Number(qi), Number(oi))
  if (r.error) {
    await tgSafe('answerCallbackQuery', { callback_query_id: cq.id, text: r.error })
    return true
  }
  save()
  await tgSafe('answerCallbackQuery', { callback_query_id: cq.id })
  const target = { chat_id: m.chat.id, message_id: m.message_id }
  if (r.done) {
    await tgSafe('editMessageText', { ...target, text: testResult(card, cq.from.id), parse_mode: 'HTML', reply_markup: rows(appRow('Сделать свой тест', 'new=test')) })
    countTap('live.test.done')
    refresh(card)
  } else await tgSafe('editMessageText', { ...target, ...testQuestion(card, r.next), parse_mode: 'HTML' })
  return true
}

/** /start c_<id> | t_<id> | mo_<id>. true — обработали */
export async function onLiveStart(chatId: number, from: any, param: string): Promise<boolean> {
  const sm = param.match(/^s_(\w+)$/)
  if (sm) {
    const s = db.spaces[sm[1]]
    if (!s) {
      await tg('sendMessage', { chat_id: chatId, text: 'Это пространство уже удалили.', reply_markup: rows(appRow()) })
      return true
    }
    const who = s.members.map((x) => esc(x.name.split(' ')[0])).slice(0, 6).join(', ')
    await tg('sendMessage', {
      chat_id: chatId,
      text: `${esc(s.emoji)} <b>${esc(s.title)}</b>\nОбщее пространство · ${who}\n\nОткрой — и ты в нём: стрики, списки и игры вместе.`,
      parse_mode: 'HTML',
      reply_markup: rows(appRow('Открыть пространство', `space=${s.id}`)),
    })
    return true
  }
  const m = param.match(/^(c|t|mo)_(\w+)$/)
  if (!m) return false
  const card = db.cards[m[2]]
  if (!card) {
    await tg('sendMessage', { chat_id: chatId, text: 'Эту карточку уже удалили.', reply_markup: rows(appRow()) })
    return true
  }
  if (m[1] === 't' && card.kind === 'test') {
    if (from.id === card.ownerId) {
      await tg('sendMessage', { chat_id: chatId, text: 'Это твой тест 🙂 Отправь его друзьям — результаты появятся на карточке.', reply_markup: rows(appRow('Открыть тест', `card=${card.id}`)) })
      return true
    }
    const a = card.answers?.[from.id] ?? []
    const qs = card.questions ?? []
    if (a.length >= qs.length && a.every((x) => x >= 0)) {
      await tg('sendMessage', { chat_id: chatId, text: testResult(card, from.id), parse_mode: 'HTML', reply_markup: rows(appRow('Сделать свой тест', 'new=test')) })
      return true
    }
    const next = Math.max(0, a.findIndex((x) => x < 0))
    await tg('sendMessage', { chat_id: chatId, ...testQuestion(card, a.length ? next : 0), parse_mode: 'HTML' })
    return true
  }
  if (m[1] === 'mo' && card.kind === 'mood') {
    awaitingMood.set(chatId, { cardId: card.id, at: Date.now() })
    await tg('sendMessage', {
      chat_id: chatId,
      text: `${esc(card.emoji)} <b>${esc(card.title)}</b>\n\nНапиши своё настроение одним сообщением — например <code>☕ Пью кофе</code>. Эмодзи в начале станет значком.`,
      parse_mode: 'HTML',
      reply_markup: rows(appRow('Выбрать в приложении', `card=${card.id}`)),
    })
    return true
  }
  await tg('sendMessage', {
    chat_id: chatId,
    text: `${esc(card.emoji)} <b>${esc(card.title)}</b>\nОткрой карточку в приложении:`,
    parse_mode: 'HTML',
    reply_markup: rows(appRow('Открыть карточку', `card=${card.id}`)),
  })
  return true
}

/** Текст после «Своё настроение». true — это было настроение */
export async function onLiveText(msg: any): Promise<boolean> {
  const w = awaitingMood.get(msg.chat.id)
  if (!w || !msg.text || msg.text.startsWith('/')) return false
  awaitingMood.delete(msg.chat.id)
  if (Date.now() - w.at > 30 * 60_000) return false
  const card = db.cards[w.cardId]
  if (!card) return false
  const t = String(msg.text).trim()
  const em = t.match(/^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s*/u)
  setMood(card, member(msg.from), em?.[1] ?? '💬', em ? t.slice(em[0].length) || t : t)
  save()
  refresh(card)
  await tg('sendMessage', { chat_id: msg.chat.id, text: `${esc(card.moods![msg.from.id].emoji)} Готово — «${esc(card.moods![msg.from.id].text)}» уже на карточке.` })
  return true
}

/** /space [название] — создать общее пространство и получить ссылку */
export async function onSpaceCommand(chatId: number, from: any, arg: string) {
  const s = createSpace(member(from), { title: arg, kind: 'group' })
  if (typeof s === 'string') {
    await tg('sendMessage', { chat_id: chatId, text: s })
    return
  }
  const url = spaceLink(s)
  const share = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(shareText('space', s.title, s.emoji))}`
  await tg('sendMessage', {
    chat_id: chatId,
    text: `${esc(s.emoji)} <b>${esc(s.title)}</b> — общее пространство готово.\n\nПерешли ссылку другу или в группу — по ней Reshaps откроется сразу здесь:\n${esc(url)}`,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    reply_markup: rows([{ text: '📤 Отправить ссылку', url: share }], appRow('Открыть пространство', `space=${s.id}`)),
  })
}
