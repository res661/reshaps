/**
 * «Что хранит Reshaps о тебе» — выдача и удаление всех данных пользователя.
 * Отдаём записи из базы как есть, без пересказа: что лежит в data/db.json, то и видно.
 */
import { db, save } from './db.ts'
import { wipeSwipe } from './swipe/store.ts'
import { wipePulse, pulse } from './pulse/store.ts'
import { wipeEther, ether } from './ether/store.ts'
import { forgetAvatar } from './cards/avatars.ts'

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
    cards: Object.values(db.cards).filter((c) => c.ownerId === uid),
    cardsJoined: Object.values(db.cards)
      .filter((c) => c.ownerId !== uid && c.members.some((m) => m.id === uid))
      .map((c) => ({ id: c.id, title: c.title, kind: c.kind, mood: c.moods?.[uid] ?? null, answers: c.answers?.[uid] ?? null })),
    spaces: Object.values(db.spaces).filter((s) => s.members.some((m) => m.id === uid)).map((s) => ({ id: s.id, title: s.title, own: s.ownerId === uid })),
    pulse: {
      friends: (pulse.friends ?? []).filter((f) => f.a === uid || f.b === uid).length,
    },
    ether: {
      posts: (ether.posts ?? []).filter((p) => p.author.kind !== 'channel' && p.author.id === uid).length,
      channels: Object.values(ether.channels ?? {}).filter((c) => c.ownerId === uid).length,
    },
    pending: Object.entries(db.forwards)
      .filter(([k]) => k.startsWith(`${uid}:`))
      .map(([k, v]) => ({ key: k, ...v })),
  }
}

/** Удаляет всё, что связано с пользователем. Отзывы, которые он оставил другим, обезличиваются */
export function wipeMyData(uid: number) {
  wipeSwipe(uid)
  wipePulse(uid)
  wipeEther(uid)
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
  // живые карточки: свои удаляем, из чужих убираем себя (имя, голос, ответы, настроение)
  for (const [k, c] of Object.entries(db.cards)) {
    if (c.ownerId === uid) {
      delete db.cards[k]
      continue
    }
    c.members = c.members.filter((m) => m.id !== uid)
    if (c.votes) delete c.votes[uid]
    if (c.answers) delete c.answers[uid]
    if (c.moods) delete c.moods[uid]
    for (const it of c.items ?? []) if (it.by?.id === uid) it.by = undefined
  }
  for (const [k, s] of Object.entries(db.spaces)) {
    if (s.ownerId === uid) delete db.spaces[k]
    else s.members = s.members.filter((m) => m.id !== uid)
  }
  for (const c of Object.values(db.cards)) {
    if (c.followers) c.followers = c.followers.filter((x) => x !== uid)
    if (c.joined) delete c.joined[uid]
    if (c.spaceId && !db.spaces[c.spaceId]) c.spaceId = undefined
  }
  forgetAvatar(uid)
  save()
}
