/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Бот — только свой чат: /start, кнопка приложения, оценка по ссылке «Оценить»,
 * напоминания и «Сохранённое» из пересланных боту сообщений. В чужие чаты бот не пишет.
 */
import { countTap, db, getOwner, newId, save, touchUser } from '../db.ts'
import { formatWhen, parseNatural, parseWhen } from '../parse.ts'
import { esc, tg, tgSafe } from '../tg.ts'
import { onReviewCallback, onReviewStart, onReviewText, onReviewsStart } from './reviews.ts'
import { onLiveCallback, onChosen, onInlineQuery, onLiveStart, onLiveText, onSpaceCommand, onTestCallback } from '../live/bot.ts'
import { addReminder, appRow, describe, nameOf, rows, short, snoozeTarget, state } from './core.ts'

type Fwd = { text: string; name: string; id: number; username?: string; at?: number }
/** Хранится в db.json сутки — кнопки под сообщением работают и после перезапуска */
const forwards = {
  get: (k: string): Fwd | undefined => db.forwards[k],
  set(k: string, v: Fwd) {
    db.forwards[k] = { ...v, at: Date.now() }
    const keys = Object.keys(db.forwards)
    if (keys.length > 300) for (const old of keys.sort((a, b) => (db.forwards[a].at ?? 0) - (db.forwards[b].at ?? 0)).slice(0, 100)) delete db.forwards[old]
    save()
  },
  delete(k: string) {
    delete db.forwards[k]
    save()
  },
}
const awaitingTime = new Map<number, string>()

const TIME_HINT = 'Напиши время: <code>18:30</code>, <code>45м</code>, <code>3ч</code>, <code>завтра 9:00</code>, <code>пт 12:00</code>'

function onboardingText() {
  return [
    '<b>Reshaps</b> — больше жизни в Telegram.',
    '',
    '✨ Настрой в приложении живую карточку — список дел, «Шпион», викторину, опрос дня, тест «насколько знаешь меня» или настроение — и нажми «Отправить в чат». Кнопки работают у всех, карточка обновляется на глазах.',
    '⭐ Отзывы о работе одной ссылкой.',
    '⏰ Перешли сюда любое сообщение — напомню о нём или сохраню.',
  ].join('\n')
}

/** Одна строка быстрых времён — напоминание в одно касание */
function quickRow(key: string) {
  return [
    { text: '15м', callback_data: `f:15:${key}` },
    { text: '1ч', callback_data: `f:60:${key}` },
    { text: '3ч', callback_data: `f:180:${key}` },
    { text: 'Вечер', callback_data: `f:ev:${key}` },
    { text: 'Завтра', callback_data: `f:tm:${key}` },
  ]
}

function quickMenu(key: string) {
  return rows(quickRow(key), [
    { text: '✏️ Своё время', callback_data: `f:c:${key}` },
    { text: '📌 Сохранить', callback_data: `fm:s:${key}` },
  ])
}

function reminderSetMarkup(remId: string) {
  return rows([
    { text: '↩ Отменить', callback_data: `ru:x:${remId}` },
    { text: '🕐 Время', callback_data: `ru:c:${remId}` },
  ])
}

function reminderSetText(due: number, text: string) {
  return `⏰ <b>${formatWhen(due)}</b> · ${esc(short(text, 120))}`
}

const TAGS: Array<[string, string]> = [
  ['важное', '⭐ Важное'],
  ['идеи', '💡 Идеи'],
  ['ссылки', '🔗 Ссылки'],
  ['покупки', '🛒 Покупки'],
]

async function onMessage(msg: any) {
  if (msg.chat?.type !== 'private' || !msg.from) return
  const text: string = msg.text ?? ''
  const chat = msg.chat
  touchUser(msg.from.id, nameOf(msg.from), true)
  getOwner(msg.from.id, nameOf(msg.from), msg.from.username)

  const start = text.match(/^\/start(?:\s+(\S+))?/)
  if (!start && text && !text.startsWith('/') && !msg.forward_origin && (await onLiveText(msg))) return
  if (!start && text && !text.startsWith('/') && (await onReviewText(msg))) return
  if (start) {
    awaitingTime.delete(chat.id)
    const param = start[1] ?? ''
    if (param.startsWith('review_')) {
      countTap('bot.review_start')
      await onReviewStart(chat.id, msg.from, param.slice(7))
      return
    }
    if (await onLiveStart(chat.id, msg.from, param)) {
      countTap(`bot.live_${param.split('_')[0]}`)
      return
    }
    if (param.startsWith('reviews_')) {
      countTap('bot.reviews_page')
      await onReviewsStart(chat.id, param.slice(8))
      return
    }
    await tg('sendMessage', {
      chat_id: chat.id,
      text: onboardingText(),
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: rows(appRow('✨ Создать карточку'), appRow('⭐ Попросить отзыв', 'screen=askreview')),
    })
    return
  }
  const sp = text.match(/^\/space(?:@\w+)?(?:\s+([\s\S]+))?$/)
  if (sp) {
    countTap('bot.space')
    await onSpaceCommand(chat.id, msg.from, sp[1] ?? '')
    return
  }
  if (/^\/(help|app|reshaps)/.test(text)) {
    await tg('sendMessage', { chat_id: chat.id, text: onboardingText(), parse_mode: 'HTML', reply_markup: rows(appRow()) })
    return
  }

  // Ждём «своё время» для предыдущего сообщения
  const waitingKey = awaitingTime.get(chat.id)
  if (waitingKey && text && !msg.forward_origin) {
    const f = forwards.get(waitingKey)
    const due = parseWhen(text)
    if (!f) awaitingTime.delete(chat.id)
    else if (!due || due <= Date.now()) {
      await tg('sendMessage', { chat_id: chat.id, text: `Не понял время. ${TIME_HINT}`, parse_mode: 'HTML' })
      return
    } else {
      awaitingTime.delete(chat.id)
      forwards.delete(waitingKey)
      const rem = addReminder({ ownerId: msg.from.id, contactId: f.id, contactName: f.name, contactUsername: f.username, text: f.text, dueAt: due, source: 'forward' })
      await tg('sendMessage', { chat_id: chat.id, text: reminderSetText(rem.dueAt, rem.text), parse_mode: 'HTML', reply_markup: reminderSetMarkup(rem.id) })
      return
    }
  }
  awaitingTime.delete(chat.id)

  // Пересланное или своё сообщение — напомнить или сохранить
  if (text.startsWith('/') && !msg.forward_origin) return
  const origin = msg.forward_origin
  const fromUser = origin?.sender_user
  const key = String(msg.message_id)
  forwards.set(`${chat.id}:${key}`, {
    text: describe(msg),
    name: fromUser ? nameOf(fromUser) : (origin?.sender_user_name ?? origin?.chat?.title ?? 'Заметка'),
    id: fromUser?.id ?? 0,
    username: fromUser?.username ?? origin?.chat?.username,
  })
  const f = forwards.get(`${chat.id}:${key}`)!
  // Время прямо в тексте — ставим сразу, с кнопкой отмены
  const natural = parseNatural(f.text)
  if (natural) {
    const rem = addReminder({ ownerId: msg.from.id, contactId: f.id, contactName: f.name, contactUsername: f.username, text: natural.text, dueAt: natural.when, source: 'forward' })
    await tg('sendMessage', {
      chat_id: chat.id,
      text: reminderSetText(rem.dueAt, rem.text),
      parse_mode: 'HTML',
      reply_parameters: { message_id: msg.message_id },
      reply_markup: rows([
        { text: '↩ Отменить', callback_data: `ru:x:${rem.id}` },
        { text: '🕐 Время', callback_data: `ru:c:${rem.id}` },
        { text: '📌', callback_data: `ru:s:${rem.id}:${key}` },
      ]),
    })
    return
  }
  await tg('sendMessage', { chat_id: chat.id, text: '⏰ Когда напомнить?', reply_parameters: { message_id: msg.message_id }, reply_markup: quickMenu(key) })
}

// ---------- Кнопки ----------

async function answer(id: string, text = '', alert = false) {
  await tgSafe('answerCallbackQuery', { callback_query_id: id, text, show_alert: alert })
}

async function onCallback(cq: any) {
  const data: string = cq.data ?? ''
  const from = cq.from
  const m = cq.message
  // живые карточки: кнопки работают в любых чатах (инлайн-сообщения)
  if (await onLiveCallback(cq)) return
  if (await onTestCallback(cq)) return
  const [kind, a, b, c] = data.split(':')
  countTap(`cb.${kind}${kind === 'rv' ? `.${a}` : ''}`)
  // кнопки работают только в чате с ботом
  if (!m || m.chat?.type !== 'private' || m.chat.id !== from.id) return answer(cq.id)
  const chatId = m.chat.id as number
  const edit = (text: string, markup: ReturnType<typeof rows>) =>
    tgSafe('editMessageText', { chat_id: chatId, message_id: m.message_id, text, parse_mode: 'HTML', reply_markup: markup, link_preview_options: { is_disabled: true } })

  if (kind === 'rv') return answer(cq.id, await onReviewCallback(cq, a, b, c))

  if (kind === 'f') {
    const key = `${chatId}:${b}`
    const f = forwards.get(key)
    if (!f) return answer(cq.id, 'Перешли сообщение ещё раз', true)
    if (a === 'c') {
      awaitingTime.set(chatId, key)
      await edit(TIME_HINT, rows())
      return answer(cq.id)
    }
    const rem = addReminder({ ownerId: from.id, contactId: f.id, contactName: f.name, contactUsername: f.username, text: f.text, dueAt: snoozeTarget(a), source: 'forward' })
    await edit(reminderSetText(rem.dueAt, rem.text), reminderSetMarkup(rem.id))
    return answer(cq.id, 'Поставил')
  }

  if (kind === 'fm' || kind === 'fs') {
    const key = `${chatId}:${b}`
    const f = forwards.get(key)
    if (!f) return answer(cq.id, 'Перешли сообщение ещё раз', true)
    if (kind === 'fs') {
      const tag = a === 'none' ? '' : a
      const note = { id: newId(), ownerId: from.id, text: f.text, tag, from: f.name !== 'Заметка' ? f.name : undefined, createdAt: Date.now() }
      db.notes[note.id] = note
      save()
      forwards.delete(key)
      await edit(`📌 Сохранено${tag ? ` · ${TAGS.find((t) => t[0] === tag)?.[1] ?? '#' + esc(tag)}` : ''}`, rows(appRow('Сохранённое', 'screen=notes')))
      return answer(cq.id, 'Сохранено')
    }
    if (a === 's') {
      const hash = f.text.match(/#([\p{L}\d_]{2,30})/u)?.[1]?.toLowerCase()
      const tagRow = TAGS.map(([id, label]) => ({ text: label, callback_data: `fs:${id}:${b}` }))
      await edit(
        '📌 В какую папку?',
        rows(tagRow.slice(0, 2), tagRow.slice(2), hash && hash.length <= 20 ? [{ text: `#${hash}`, callback_data: `fs:${hash}:${b}` }] : [], [{ text: 'Без папки', callback_data: `fs:none:${b}` }]),
      )
      return answer(cq.id)
    }
    return answer(cq.id)
  }

  if (kind === 'ru' || kind === 'rt') {
    const rem = db.reminders.find((r) => r.id === b && r.ownerId === from.id)
    if (!rem) return answer(cq.id, 'Не нашёл напоминание')
    if (kind === 'rt') {
      rem.dueAt = snoozeTarget(a)
      rem.status = 'active'
      save()
      await edit(reminderSetText(rem.dueAt, rem.text), reminderSetMarkup(rem.id))
      return answer(cq.id, `Напомню ${formatWhen(rem.dueAt)}`)
    }
    if (a === 'x') {
      rem.status = 'done'
      save()
      await edit(`↩ Отменено\n<blockquote>${esc(short(rem.text, 200))}</blockquote>`, rows())
      return answer(cq.id, 'Отменено')
    }
    if (a === 'c') {
      const q = (v: string, t: string) => ({ text: t, callback_data: `rt:${v}:${rem.id}` })
      await edit(
        `🕐 Когда напомнить?\n<blockquote>${esc(short(rem.text, 200))}</blockquote>`,
        rows([q('15', '15м'), q('60', '1ч'), q('180', '3ч'), q('ev', 'Вечер'), q('tm', 'Завтра')], [{ text: '↩ Отменить', callback_data: `ru:x:${rem.id}` }]),
      )
      return answer(cq.id)
    }
    if (a === 's') {
      // не напоминать, а сохранить
      rem.status = 'done'
      save()
      if (!forwards.get(`${chatId}:${c}`)) return answer(cq.id, 'Перешли сообщение ещё раз', true)
      const tagRow = TAGS.map(([id, label]) => ({ text: label, callback_data: `fs:${id}:${c}` }))
      await edit('📌 В какую папку?', rows(tagRow.slice(0, 2), tagRow.slice(2), [{ text: 'Без папки', callback_data: `fs:none:${c}` }]))
      return answer(cq.id, 'Напоминание снято')
    }
    return answer(cq.id)
  }

  if (kind === 'r') {
    const rem = db.reminders.find((r) => r.id === b && r.ownerId === from.id)
    if (!rem) return answer(cq.id, 'Не нашёл напоминание')
    if (a === 'done') {
      rem.status = 'done'
      save()
      await tgSafe('editMessageReplyMarkup', { chat_id: chatId, message_id: m.message_id, reply_markup: rows() })
      return answer(cq.id, '✓ Готово')
    }
    if (a === 's') {
      rem.dueAt = snoozeTarget(c)
      rem.status = 'active'
      save()
      await tgSafe('editMessageReplyMarkup', { chat_id: chatId, message_id: m.message_id, reply_markup: rows() })
      return answer(cq.id, `Напомню ${formatWhen(rem.dueAt)}`)
    }
  }

  return answer(cq.id)
}

export async function handleUpdate(u: any) {
  try {
    if (u.message) await onMessage(u.message)
    else if (u.callback_query) await onCallback(u.callback_query)
    else if (u.inline_query) await onInlineQuery(u.inline_query)
    else if (u.chosen_inline_result) onChosen(u.chosen_inline_result)
  } catch (err) {
    console.error('[update]', (err as Error).message)
  }
}

export { state }
