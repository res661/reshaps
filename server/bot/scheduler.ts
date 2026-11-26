import { db, save } from '../db.ts'
import { esc } from '../tg.ts'
import { expireStatuses } from './status.ts'
import { fireReminder, nudge, pendingThreads, remindDeal, sendOwner, unansweredThreshold } from './core.ts'

let busy = false

export async function tick(now = Date.now()) {
  if (busy) return
  busy = true
  try {
    await expireStatuses(now)
    for (const rem of db.reminders.filter((r) => r.status === 'active' && r.dueAt <= now)) await fireReminder(rem)
    // старые завершённые напоминания не храним вечно
    const before = db.reminders.length
    // приватность: завершённые напоминания (с цитатами) удаляем через сутки
    db.reminders = db.reminders.filter((r) => r.status === 'active' || now - r.dueAt < 24 * 3600_000)
    let purged = db.reminders.length !== before
    for (const [k, f] of Object.entries(db.forwards)) if (now - (f.at ?? 0) > 24 * 3600_000) {
      delete db.forwards[k]
      purged = true
    }
    if (purged) save()

    for (const owner of Object.values(db.owners)) {
      if (!owner.connected || !owner.settings.unansweredEnabled) continue
      const limit = unansweredThreshold(owner)
      for (const t of pendingThreads(owner)) {
        if (!t.nudged && now - t.lastIncomingAt >= limit) await nudge(owner, t)
      }
    }

    for (const deal of Object.values(db.deals)) {
      if (deal.status === 'agreed' && deal.deadline && deal.deadline <= now && !deal.remindedAt) await remindDeal(deal)
    }

    for (const order of Object.values(db.orders)) {
      if (order.deadline && order.deadline <= now && order.step < 2 && !order.remindedAt) {
        order.remindedAt = now
        save()
        const owner = db.owners[String(order.ownerId)]
        if (owner)
          await sendOwner(
            owner,
            `📦 Срок заказа наступил: <b>${esc(order.title)}</b>${order.clientName ? ` для ${esc(order.clientName)}` : ''}`,
          )
      }
    }
  } finally {
    busy = false
  }
}
