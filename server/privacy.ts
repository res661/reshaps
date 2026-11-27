/**
 * «Что хранит Reshaps о тебе» — выдача и удаление всех данных пользователя.
 * Отдаём записи из базы как есть, без пересказа: что лежит в data/db.json, то и видно.
 */
import { db, save } from './db.ts'
import { forgetAvatar } from './cards/avatars.ts'

type AnyRec = Record<string, unknown>

function draftOwner(d: { data: unknown }): number | undefined {
  const x = d.data as { order?: { ownerId: number }; project?: { ownerId: number }; deal?: { creator: { id: number } } } | undefined
  return x?.order?.ownerId ?? x?.project?.ownerId ?? x?.deal?.creator.id
}

export function myData(uid: number) {
  const key = String(uid)
  const owner = db.owners[key] as AnyRec | undefined
  return {
    profile: owner ?? null,
    user: db.users[key] ?? null,
    reminders: db.reminders.filter((r) => r.ownerId === uid),
    orders: Object.values(db.orders).filter((o) => o.ownerId === uid),
    projects: Object.values(db.projects).filter((p) => p.ownerId === uid),
    deals: Object.values(db.deals).filter((d) => d.creator.id === uid || d.partner?.id === uid),
    notes: Object.values(db.notes).filter((n) => n.ownerId === uid),
    reviews: Object.values(db.reviews).filter((r) => r.ownerId === uid),
    reviewsGiven: Object.values(db.reviews).filter((r) => r.authorId === uid),
    // живые карточки: свои целиком, в чужих — только твоё имя и ответ
    liveCards: Object.values(db.live ?? {}).filter((c) => c.ownerId === uid),
    liveAnswers: Object.values(db.live ?? {})
      .filter((c) => c.ownerId !== uid && c.people.some((p) => p.id === uid))
      .map((c) => ({ card: c.id, kind: c.kind, you: c.people.find((p) => p.id === uid) })),
    // аватарка в базу не пишется: она живёт в памяти сервера до 24 часов только чтобы нарисовать карточку
    // метаданные «Неотвеченных»: только id, имя и время — без текста
    threads: Object.values(db.threads).filter((t) => t.ownerId === uid),
    pending: Object.entries(db.forwards)
      .filter(([k]) => k.startsWith(`${uid}:`))
      .map(([k, v]) => ({ key: k, ...v })),
    drafts: Object.entries(db.drafts)
      .filter(([, d]) => draftOwner(d) === uid)
      .map(([k, d]) => ({ key: k, ...d })),
    connections: Object.entries(db.connections)
      .filter(([, id]) => id === uid)
      .map(([k]) => k),
  }
}

/** Удаляет всё, что связано с пользователем. Сделки, где он лишь вторая сторона, обезличиваются */
export function wipeMyData(uid: number) {
  const key = String(uid)
  delete db.owners[key]
  delete db.users[key]
  db.reminders = db.reminders.filter((r) => r.ownerId !== uid)
  for (const [k, o] of Object.entries(db.orders)) {
    if (o.ownerId === uid) delete db.orders[k]
    else if (o.watchers?.includes(uid)) o.watchers = o.watchers.filter((w) => w !== uid)
  }
  for (const [k, p] of Object.entries(db.projects)) {
    if (p.ownerId === uid) delete db.projects[k]
    else
      for (const it of p.items) {
        if (it.takenBy?.id === uid) it.takenBy = { id: 0, name: 'Участник' }
        if (it.doneBy?.id === uid) it.doneBy = { id: 0, name: 'Участник' }
      }
  }
  for (const [k, d] of Object.entries(db.deals)) {
    if (d.creator.id === uid) delete db.deals[k]
    else if (d.partner?.id === uid) d.partner = { id: 0, name: 'Собеседник', confirmed: d.partner.confirmed }
  }
  for (const [k, n] of Object.entries(db.notes)) if (n.ownerId === uid) delete db.notes[k]
  for (const [k, r] of Object.entries(db.reviews)) {
    if (r.ownerId === uid) delete db.reviews[k]
    else if (r.authorId === uid) {
      r.authorId = 0
      r.authorName = 'Клиент'
    }
  }
  for (const [k, r] of Object.entries(db.reviewRequests)) if (r.ownerId === uid) delete db.reviewRequests[k]
  for (const [k, t] of Object.entries(db.threads)) if (t.ownerId === uid || t.contactId === uid) delete db.threads[k]
  for (const k of Object.keys(db.forwards)) if (k.startsWith(`${uid}:`)) delete db.forwards[k]
  for (const [k, d] of Object.entries(db.drafts)) if (draftOwner(d) === uid) delete db.drafts[k]
  for (const [k, p] of Object.entries(db.prepared)) if (p.userId === uid) delete db.prepared[k]
  for (const [k, id] of Object.entries(db.connections)) if (id === uid) delete db.connections[k]
  for (const [k, c] of Object.entries(db.live ?? {})) {
    if (c.ownerId === uid) delete db.live[k]
    else c.people = c.people.filter((p) => p.id !== uid)
  }
  forgetAvatar(uid)
  save()
}
