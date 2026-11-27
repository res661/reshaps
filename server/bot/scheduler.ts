import { db, save } from '../db.ts'
import { fireReminder, isStarted, rows, appRow, sendOwner } from './core.ts'
import { esc } from '../tg.ts'
import { refresh } from '../live/send.ts'
import { addDays, dayKey, fmtLeft, hourIn, rollover, streakState } from '../live/streak.ts'

const DAY = 24 * 3600_000
let busy = false

export async function tick(now = Date.now()) {
  if (busy) return
  busy = true
  try {
    for (const rem of db.reminders.filter((r) => r.status === 'active' && r.dueAt <= now)) await fireReminder(rem)
    // приватность: завершённые напоминания (с цитатами) удаляем через сутки
    const before = db.reminders.length
    db.reminders = db.reminders.filter((r) => r.status === 'active' || now - r.dueAt < DAY)
    let purged = db.reminders.length !== before
    for (const [k, f] of Object.entries(db.forwards))
      if (now - (f.at ?? 0) > DAY) {
        delete db.forwards[k]
        purged = true
      }
    // неоценённые ссылки «Оценить» живут 60 дней
    for (const [k, r] of Object.entries(db.reviewRequests))
      if (r.status === 'open' && now - r.createdAt > 60 * DAY) {
        delete db.reviewRequests[k]
        purged = true
      }
    for (const [k, c] of Object.entries(db.cards))
      if (now - c.updatedAt > 90 * DAY) {
        delete db.cards[k]
        purged = true
      }
    if (await streaks(now)) purged = true
    if (purged) save()
  } finally {
    busy = false
  }
}

/** Стрики: полночь (круг и «огонь погас»), обратный отсчёт на картинке, вечернее напоминание в чате с ботом */
export async function streaks(now = Date.now()): Promise<boolean> {
  let changed = false
  for (const c of Object.values(db.cards)) {
    if (c.kind !== 'streak' || c.closed) continue
    const tz = c.tz ?? 'Europe/Warsaw'
    if (rollover(c, now)) changed = true
    // перерисовать раз в 2 часа (обратный отсчёт) и сразу после полуночи
    const slot = `${dayKey(now, tz)}:${Math.floor(hourIn(now, tz) / 2)}`
    if (c.drawn !== slot) {
      c.drawn = slot
      changed = true
      if (c.inline.length) refresh(c, 0)
    }
    const st = streakState(c, now)
    const got = new Set(st.checkedToday)
    for (const m of st.need) {
      if (got.has(m.id)) continue
      const own = db.owners[String(m.id)]
      if (own?.streakRemind === false || !isStarted(m.id)) continue
      const mtz = own?.tz ?? tz
      if (hourIn(now, mtz) < 20) continue
      c.reminded ??= {}
      if (c.reminded[m.id] === st.today) continue
      c.reminded[m.id] = st.today
      changed = true
      const lead = st.count > 0 ? `🔥 <b>${st.count}</b> ${st.count === 1 ? 'день' : 'дн.'} подряд — не дай огню погаснуть!` : '🔥 Начните серию сегодня!'
      await sendOwner(
        m.id,
        `${esc(c.emoji)} <b>${esc(c.title)}</b>\n${lead}\n⏳ До полуночи ${fmtLeft(st.leftMs)}. Ты ещё не отметился.`,
        rows([{ text: '🔥 Я тут', callback_data: `L:c:${c.id}:0` }], appRow('Мои стрики', 'screen=streaks')),
      )
    }
    // старые отметки напоминаний чистим
    for (const [u, d] of Object.entries(c.reminded ?? {})) if (d < addDays(st.today, -2)) delete c.reminded![u]
  }
  return changed
}
