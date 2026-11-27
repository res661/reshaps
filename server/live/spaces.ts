// Общие пространства и ссылки-приглашения (t.me/<bot>?startapp=s_<id> / c_<id>)
import type { LiveCard, Member, Space } from '../db.ts'
import { countTap, db, newId, save } from '../db.ts'
import { appLink } from '../bot/core.ts'
import { dayKey } from './streak.ts'

const MAX_MEMBERS = 50
const MAX_CARDS = 60
const clean = (s: unknown, max: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

export const isMember = (s: Space, uid: number) => s.ownerId === uid || s.members.some((m) => m.id === uid)

export function spacesOf(uid: number): Space[] {
  return Object.values(db.spaces)
    .filter((s) => isMember(s, uid))
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

/** Карточку видно человеку: автор, участник, открыл по ссылке или состоит в её пространстве */
export function canSee(c: LiveCard, uid: number) {
  if (c.ownerId === uid || c.members.some((m) => m.id === uid) || c.followers?.includes(uid)) return true
  const s = c.spaceId ? db.spaces[c.spaceId] : undefined
  return Boolean(s && isMember(s, uid))
}

/** Вход по ссылке: человек появляется в карточке (стрик — сразу участник, игра — в лобби) */
export function joinCard(c: LiveCard, m: Member, now = Date.now()): boolean {
  if (c.closed) return false
  let changed = false
  if (c.ownerId !== m.id && !(c.followers ?? []).includes(m.id)) {
    c.followers = [...(c.followers ?? []), m.id].slice(-200)
    changed = true
  }
  const inside = c.members.some((x) => x.id === m.id)
  if (!inside && c.kind === 'streak' && c.members.length < 30) {
    c.members.push(m)
    c.joined = { ...(c.joined ?? {}), [m.id]: dayKey(now, c.tz) }
    changed = true
  }
  if (!inside && (c.kind === 'spy' || c.kind === 'quiz') && (c.phase ?? 'lobby') === 'lobby' && c.members.length < 12) {
    c.members.push(m)
    changed = true
  }
  if (changed) c.updatedAt = now
  return changed
}

/** Выйти из карточки, в которую попал по ссылке */
export function leaveCard(c: LiveCard, uid: number): boolean {
  if (c.ownerId === uid) return false
  const before = JSON.stringify([c.members, c.followers])
  c.followers = (c.followers ?? []).filter((x) => x !== uid)
  if (c.kind === 'streak' || ((c.kind === 'spy' || c.kind === 'quiz') && (c.phase ?? 'lobby') === 'lobby')) {
    c.members = c.members.filter((m) => m.id !== uid)
    if (c.joined) delete c.joined[uid]
  }
  return before !== JSON.stringify([c.members, c.followers])
}

export function createSpace(owner: Member, input: Record<string, unknown>): Space | string {
  if (Object.values(db.spaces).filter((s) => s.ownerId === owner.id).length >= 30) return 'Слишком много пространств — удали старые'
  const kind = input.kind === 'person' ? 'person' : 'group'
  const s: Space = {
    id: newId(),
    ownerId: owner.id,
    title: clean(input.title, 60) || (kind === 'person' ? 'Мы вдвоём' : 'Наша компания'),
    emoji: clean(input.emoji, 8) || (kind === 'person' ? '💞' : '👥'),
    theme: /^[a-z]{3,10}$/.test(String(input.theme ?? '')) ? String(input.theme) : kind === 'person' ? 'pink' : 'purple',
    kind,
    members: [owner],
    cards: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
  db.spaces[s.id] = s
  countTap(`app.space_new.${kind}`)
  save()
  return s
}

/** Вступить в пространство + во все его стрики */
export function joinSpace(s: Space, m: Member): boolean {
  if (isMember(s, m.id)) return false
  if (s.members.length >= MAX_MEMBERS) return false
  s.members.push(m)
  s.updatedAt = Date.now()
  for (const id of s.cards) {
    const c = db.cards[id]
    if (c?.kind === 'streak' && !c.members.some((x) => x.id === m.id)) {
      c.members.push(m)
      c.joined = { ...(c.joined ?? {}), [m.id]: dayKey(Date.now(), c.tz) }
    }
  }
  countTap('app.space_join')
  return true
}

export function leaveSpace(s: Space, uid: number) {
  s.members = s.members.filter((m) => m.id !== uid)
  for (const id of s.cards) {
    const c = db.cards[id]
    if (c?.kind === 'streak' && c.ownerId !== uid) {
      c.members = c.members.filter((m) => m.id !== uid)
      if (c.joined) delete c.joined[uid]
    }
  }
}

/** Новая карточка внутри пространства: стрик сразу на всех участников */
export function attachCard(s: Space, c: LiveCard) {
  if (s.cards.length >= MAX_CARDS) return false
  c.spaceId = s.id
  if (!s.cards.includes(c.id)) s.cards.unshift(c.id)
  if (c.kind === 'streak') {
    const today = c.startDay ?? dayKey(Date.now(), c.tz)
    for (const m of s.members)
      if (!c.members.some((x) => x.id === m.id)) {
        c.members.push(m)
        c.joined = { ...(c.joined ?? {}), [m.id]: today }
      }
  }
  s.updatedAt = Date.now()
  return true
}

export const spaceLink = (s: Space) => appLink(`s_${s.id}`)
export const cardLink = (c: LiveCard) => appLink(`c_${c.id}`)

export function shareText(kind: 'space' | 'card', title: string, emoji: string) {
  return kind === 'space' ? `${emoji} Залетай в наше пространство «${title}» в Reshaps — стрики, списки и игры вместе` : `${emoji} «${title}» — открой в Reshaps`
}
