/**
 * «Что хранит Reshaps о тебе» — выдача и удаление всех данных пользователя.
 * Отдаём записи из базы как есть, без пересказа: что лежит в data/db.json, то и видно.
 */
import { db, save } from './db.ts'

export function myData(uid: number) {
  const key = String(uid)
  return {
    profile: db.owners[key] ?? null,
    user: db.users[key] ?? null,
    reminders: db.reminders.filter((r) => r.ownerId === uid),
    notes: Object.values(db.notes).filter((n) => n.ownerId === uid),
    reviews: Object.values(db.reviews).filter((r) => r.ownerId === uid),
    reviewsGiven: Object.values(db.reviews).filter((r) => r.authorId === uid),
    requests: Object.values(db.reviewRequests).filter((r) => r.ownerId === uid),
    pending: Object.entries(db.forwards)
      .filter(([k]) => k.startsWith(`${uid}:`))
      .map(([k, v]) => ({ key: k, ...v })),
  }
}

/** Удаляет всё, что связано с пользователем. Отзывы, которые он оставил другим, обезличиваются */
export function wipeMyData(uid: number) {
  const key = String(uid)
  delete db.owners[key]
  delete db.users[key]
  db.reminders = db.reminders.filter((r) => r.ownerId !== uid)
  for (const [k, n] of Object.entries(db.notes)) if (n.ownerId === uid) delete db.notes[k]
  for (const [k, r] of Object.entries(db.reviews)) {
    if (r.ownerId === uid) delete db.reviews[k]
    else if (r.authorId === uid) {
      r.authorId = 0
      r.authorName = 'Клиент'
    }
  }
  for (const [k, r] of Object.entries(db.reviewRequests)) if (r.ownerId === uid) delete db.reviewRequests[k]
  for (const k of Object.keys(db.forwards)) if (k.startsWith(`${uid}:`)) delete db.forwards[k]
  save()
}
