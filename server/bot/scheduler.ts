import { db, save } from '../db.ts'
import { fireReminder } from './core.ts'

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
    if (purged) save()
  } finally {
    busy = false
  }
}
