import type { Owner } from '../db.ts'
import { db, onSaved, save, stepsOf } from '../db.ts'
import { formatWhen } from '../parse.ts'
import { esc, tg, tgSafe } from '../tg.ts'
import { HOUR, editDealCard, moveOrder, rows, state } from './core.ts'
import { WIDGET_HTML } from './widget-html.ts'

const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']
const MON = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const cut = (s: string, n = 34) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const hhmm = (ts: number) => {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

type DayState = {
  v: number
  d: string
  r: Array<[string, string, string]>
  t: Array<[string, string, number, number]>
  o: Array<[string, string, number, number, string]>
  p: Array<[string, string, number]>
  n: [number, number, number, number]
}

/** Сводка дня владельца: компактно, чтобы влезть в 1024 байта chat_data */
export function dayState(ownerId: number, rev = 0): DayState {
  const now = Date.now()
  const today = new Date(now)
  const rem = db.reminders
    .filter((r) => r.ownerId === ownerId && r.status === 'active' && r.dueAt <= now + 24 * HOUR)
    .sort((a, b) => a.dueAt - b.dueAt)
  const cards = Object.values(db.orders)
    .filter((o) => o.ownerId === ownerId && o.step < stepsOf(o).length - 1)
    .sort((a, b) => b.updatedAt - a.updatedAt)
  const tasks = cards.filter((o) => o.kind === 'task')
  const orders = cards.filter((o) => o.kind !== 'task')
  const deals = Object.values(db.deals)
    .filter((d) => (d.creator.id === ownerId || d.partner?.id === ownerId) && d.status !== 'done')
    .sort((a, b) => b.createdAt - a.createdAt)
  const st: DayState = {
    v: rev,
    d: `${WD[today.getDay()]}, ${today.getDate()} ${MON[today.getMonth()]}`,
    r: rem.slice(0, 4).map((r) => [r.id, cut(r.text), r.dueAt < now + 12 * HOUR && new Date(r.dueAt).getDate() === today.getDate() ? hhmm(r.dueAt) : formatWhen(r.dueAt)]),
    t: tasks.slice(0, 3).map((o) => [o.id, cut(o.title), o.step, stepsOf(o).length]),
    o: orders.slice(0, 3).map((o) => [o.id, cut(o.title, 28), o.step, stepsOf(o).length, stepsOf(o)[o.step]]),
    p: deals.slice(0, 3).map((d) => [d.id, cut(d.text), d.status === 'pending' ? 0 : d.status === 'due' ? 2 : 1]),
    n: [rem.length, tasks.length, orders.length, deals.length],
  }
  // ужимаем, пока не влезет в лимит
  const keys: Array<'r' | 't' | 'o' | 'p'> = ['p', 'o', 't', 'r']
  let i = 0
  while (Buffer.byteLength(JSON.stringify(st)) > 1000 && i < 40) {
    const k = keys[i % 4]
    if (st[k].length > 1) st[k].pop()
    i++
  }
  return st
}

/** Тот же день текстом — запасной вариант, если виджеты недоступны */
function renderFallback(s: DayState) {
  const lines = [`📅 <b>Сегодня</b> · ${esc(s.d)}`]
  const btns: Array<Array<Record<string, unknown>>> = []
  if (s.r.length) {
    lines.push('', '<b>⏰ Напоминания</b>')
    s.r.forEach((r, i) => {
      lines.push(`${i + 1}. ${esc(r[1])} — ${esc(r[2])}`)
      btns.push([
        { text: `✓ ${i + 1}`, callback_data: `wg:rd:${r[0]}` },
        { text: `+1ч ${i + 1}`, callback_data: `wg:rs:${r[0]}` },
      ])
    })
  }
  const bar = (a: number, n: number) => `${'▰'.repeat(a + 1)}${'▱'.repeat(Math.max(0, n - a - 1))}`
  if (s.t.length) {
    lines.push('', '<b>✅ Дела</b>')
    s.t.forEach((t) => lines.push(`${bar(t[2], t[3])}  ${esc(t[1])}`))
    btns.push(s.t.map((t, i) => ({ text: `▶️ Дело ${i + 1}`, callback_data: `wg:on:${t[0]}` })))
  }
  if (s.o.length) {
    lines.push('', '<b>📦 Заказы</b>')
    s.o.forEach((o) => lines.push(`${bar(o[2], o[3])}  ${esc(o[1])} · ${esc(o[4])}`))
    btns.push(s.o.map((o, i) => ({ text: `▶️ Заказ ${i + 1}`, callback_data: `wg:on:${o[0]}` })))
  }
  if (s.p.length) {
    lines.push('', '<b>🤝 Договорились</b>')
    s.p.forEach((p) => lines.push(`${p[2] === 0 ? '⏳' : p[2] === 2 ? '⏰' : '🤝'} ${esc(p[1])}`))
  }
  if (lines.length === 1) lines.push('', 'На сегодня всё чисто ✨', '<i>Перешли сюда сообщение — напомню</i>')
  lines.push('', `<i>обновлено ${hhmm(Date.now())}</i>`)
  return { text: lines.join('\n'), markup: rows(...btns) }
}

/** Отправить и закрепить виджет дня; если HTML-виджеты недоступны — живое сообщение */
export async function sendDayWidget(owner: Owner, chatId: number): Promise<{ mode: 'widget' | 'message'; error?: string }> {
  const old = owner.widget
  const rev = (old?.rev ?? 0) + 1
  const st = dayState(owner.id, rev)
  const data = JSON.stringify(st)
  let mode: 'widget' | 'message' = 'widget'
  let error: string | undefined
  let messageId: number
  try {
    const m = await tg<{ message_id: number }>('sendWidget', { chat_id: chatId, html: WIDGET_HTML, chat_data: data, allow_queries: true, disable_notification: true })
    messageId = m.message_id
  } catch (err) {
    error = (err as Error).message
    console.error('[widget] sendWidget failed:', error)
    mode = 'message'
    const f = renderFallback(st)
    const m = await tg<{ message_id: number }>('sendMessage', { chat_id: chatId, text: f.text, parse_mode: 'HTML', reply_markup: f.markup, disable_notification: true })
    messageId = m.message_id
  }
  await tgSafe('pinChatMessage', { chat_id: chatId, message_id: messageId, disable_notification: true })
  if (old && old.chatId === chatId && old.messageId !== messageId) await tgSafe('deleteMessage', { chat_id: chatId, message_id: old.messageId })
  owner.widget = { chatId, messageId, mode, last: data.replace(/"v":\d+,/, ''), rev }
  save()
  console.log('[widget] sent', mode)
  return { mode, error }
}

/** Обновить закреплённый виджет, если сводка поменялась */
export async function refreshWidget(owner: Owner) {
  const w = owner.widget
  if (!w) return
  const probe = JSON.stringify(dayState(owner.id, 0)).replace(/"v":\d+,/, '')
  if (probe === w.last) return
  const rev = (w.rev ?? 0) + 1
  const st = dayState(owner.id, rev)
  const data = JSON.stringify(st)
  w.last = probe
  w.rev = rev
  if (w.mode === 'widget') await tgSafe('editMessageWidgetData', { chat_id: w.chatId, message_id: w.messageId, chat_data: data })
  else {
    const f = renderFallback(st)
    await tgSafe('editMessageText', { chat_id: w.chatId, message_id: w.messageId, text: f.text, parse_mode: 'HTML', reply_markup: f.markup })
  }
  save()
}

let timer: ReturnType<typeof setTimeout> | null = null
/** После любого сохранения — обновить виджеты (с задержкой, пачкой) */
onSaved(() => {
  if (timer) return
  timer = setTimeout(() => {
    timer = null
    void (async () => {
      for (const o of Object.values(db.owners)) if (o.widget) await refreshWidget(o).catch(() => {})
    })()
  }, 1500)
})
// раз в 5 минут — чтобы «сегодня» и время не устаревали
setInterval(() => {
  for (const o of Object.values(db.owners)) if (o.widget) void refreshWidget(o).catch(() => {})
}, 5 * 60_000).unref?.()

/** Действие из виджета или запасного сообщения. Возвращает текст-подсказку */
export async function widgetAction(userId: number, q: string): Promise<string> {
  const [a, id] = q.split(':')
  if (a === 'rd' || a === 'rs') {
    const r = db.reminders.find((x) => x.id === id && x.ownerId === userId)
    if (!r) return 'Не нашёл'
    if (a === 'rd') r.status = 'done'
    else {
      r.dueAt = Date.now() + HOUR
      r.status = 'active'
    }
    save()
    return a === 'rd' ? 'Готово' : 'Через час'
  }
  if (a === 'on') {
    const o = db.orders[id]
    if (!o || o.ownerId !== userId) return 'Не нашёл'
    await moveOrder(o, 1)
    return stepsOf(o)[o.step]
  }
  if (a === 'dd') {
    const d = db.deals[id]
    if (!d || (d.creator.id !== userId && d.partner?.id !== userId)) return 'Не нашёл'
    d.status = 'done'
    save()
    await editDealCard(d)
    return 'Выполнено'
  }
  return ''
}

/** Запрос от HTML-виджета (update.widget_query) */
export async function onWidgetQuery(wq: any) {
  const userId = wq.from?.id
  const data = String(wq.data ?? '')
  const owner = db.owners[String(userId)]
  if (owner && data !== 'sync') await widgetAction(userId, data)
  const rev = owner?.widget ? (owner.widget.rev ?? 0) + 1 : 0
  const st = owner ? dayState(owner.id, rev) : null
  if (owner?.widget && st) {
    const probe = JSON.stringify(dayState(owner.id, 0)).replace(/"v":\d+,/, '')
    if (probe !== owner.widget.last) {
      owner.widget.rev = rev
      owner.widget.last = probe
      await tgSafe('editMessageWidgetData', { chat_id: owner.widget.chatId, message_id: owner.widget.messageId, chat_data: JSON.stringify(st) })
      save()
    }
  }
  await tgSafe('answerWidgetQuery', { widget_query_id: wq.id, data: st ? JSON.stringify(st) : '' })
}

export { state }
