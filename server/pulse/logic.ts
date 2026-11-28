/** Друзья, статусы, сигналы, орбита, миссии, созвездие дня, стабилизатор. Без гео. */

import { randomBytes } from 'node:crypto'
import { colorsFor } from '../swipe/logic.ts'
import { type Owner } from '../db.ts'
import { getInitPhoto, safePhotoUrl } from '../initPhoto.ts'
import { pulse, save } from './store.ts'
import { applyShield, ensureStreak, evaluateAll, orbitLevel, pairStreakId } from './streaks.ts'
import { missionView, noteSignal } from './missions.ts'
import { dayKey, now } from './time.ts'
import { PING_META, POLL_QUESTIONS, SHIELD_STARS, STATUS_META, type PingKind, type PresenceKind, type PulseUser, type StatusKind } from './types.ts'

export const notifyHooks: {
  send: (userId: number, text: string, webApp?: boolean) => Promise<void>
  invoice: (userId: number, payload: string, title: string, description: string, stars: number) => Promise<string>
} = {
  send: async () => {},
  invoice: async () => 'https://t.me/$test-invoice',
}

function inviteCode(): string {
  return randomBytes(4).toString('hex')
}

export function ensureUser(owner: Owner, at = now()): PulseUser {
  const key = String(owner.id)
  let u = pulse.users[key]
  const photo = safePhotoUrl(getInitPhoto(owner.id))
  if (!u) {
    u = {
      id: owner.id,
      name: owner.name || 'Друг',
      username: owner.username,
      photoUrl: photo,
      invite: inviteCode(),
      colors: colorsFor(owner.id),
      lastActiveAt: at,
    }
    pulse.users[key] = u
    save()
  } else {
    if (owner.name && u.name !== owner.name) u.name = owner.name
    if (owner.username && u.username !== owner.username) u.username = owner.username
    if (photo && u.photoUrl !== photo) u.photoUrl = photo
  }
  return u
}

export function friendsOf(uid: number): number[] {
  return pulse.friends.filter((f) => f.a === uid || f.b === uid).map((f) => (f.a === uid ? f.b : f.a))
}

export function areFriends(a: number, b: number): boolean {
  const [x, y] = a < b ? [a, b] : [b, a]
  return pulse.friends.some((f) => f.a === x && f.b === y)
}

function addPair(a: number, b: number, at = now()) {
  if (a === b) return
  const [x, y] = a < b ? [a, b] : [b, a]
  if (pulse.friends.some((f) => f.a === x && f.b === y)) return
  pulse.friends.push({ a: x, b: y, since: at })
  ensureStreak([x, y])
  save()
}

export function acceptInvite(me: Owner, code: string, at = now()): { ok: boolean; friend?: PulseUser; error?: string } {
  const self = ensureUser(me, at)
  const raw = code.replace(/^inv_/, '').trim()
  const from = Object.values(pulse.users).find((u) => u.invite === raw)
  if (!from) return { ok: false, error: 'invite_not_found' }
  if (from.id === self.id) return { ok: false, error: 'self' }
  addPair(self.id, from.id, at)
  return { ok: true, friend: from }
}

export function inviteLink(uid: number, bot: string, startapp = false): string {
  const u = pulse.users[String(uid)]
  const code = u?.invite ?? '----'
  return startapp ? `https://t.me/${bot}?startapp=inv_${code}` : `https://t.me/${bot}?start=inv_${code}`
}

export function inviteShare(uid: number, bot: string): { start: string; startapp: string; share: string; text: string } {
  const start = inviteLink(uid, bot, false)
  const startapp = inviteLink(uid, bot, true)
  const text = 'Открой Reshaps — будем на одной орбите'
  const share = `https://t.me/share/url?url=${encodeURIComponent(start)}&text=${encodeURIComponent(text)}`
  return { start, startapp, share, text }
}


export function inviteCodeOf(uid: number): string {
  return pulse.users[String(uid)]?.invite ?? ''
}

export function touchOpen(owner: Owner, at = now()): { crown: boolean; pings: typeof pulse.pings } {
  const u = ensureUser(owner, at)
  const day = dayKey(at)
  const firstInCircle = !u.firstOpenDay || u.firstOpenDay !== day
  u.lastActiveAt = at
  if (firstInCircle) {
    u.firstOpenDay = day
    u.firstOpenAt = at
  }
  evaluateAll(at)
  const pending = pulse.pings.filter((p) => p.to === u.id && !p.seen)
  for (const p of pending) p.seen = true
  save()
  return { crown: isCrown(u.id, day, at), pings: pending }
}

export function isCrown(uid: number, day = dayKey(), at = now()): boolean {
  const circle = [uid, ...friendsOf(uid)]
  const opened = circle
    .map((id) => pulse.users[String(id)])
    .filter((u): u is PulseUser => Boolean(u && u.firstOpenDay === day && u.firstOpenAt))
  if (!opened.length) return false
  const first = opened.reduce((a, b) => ((a.firstOpenAt ?? at) <= (b.firstOpenAt ?? at) ? a : b))
  return first.id === uid
}

export function setPresence(uid: number, kind: PresenceKind, at = now()) {
  const u = pulse.users[String(uid)]
  if (!u) return
  u.presence = kind
  u.lastActiveAt = at
  save()
}

export function setStatus(uid: number, kind: StatusKind, emoji?: string, at = now()) {
  const u = pulse.users[String(uid)]
  if (!u) return
  u.status = { kind, emoji: emoji || STATUS_META[kind].emoji, setAt: at }
  u.lastActiveAt = at
  save()
}

export function resolvedStatus(u: PulseUser) {
  if (u.status) {
    const meta = STATUS_META[u.status.kind]
    return { kind: u.status.kind, emoji: u.status.emoji || meta.emoji, label: meta.label }
  }
  return { kind: 'none', emoji: '✦', label: 'Без статуса' }
}

export async function sendPing(from: Owner, toId: number, kind: PingKind, at = now()) {
  const me = ensureUser(from, at)
  if (!areFriends(me.id, toId)) throw Object.assign(new Error('not_friends'), { code: 403 })
  const ping = { id: `k:${at}:${me.id}:${toId}`, from: me.id, to: toId, kind, at, seen: false }
  pulse.pings.unshift(ping)
  pulse.pings = pulse.pings.slice(0, 200)
  me.lastActiveAt = at
  noteSignal(me.id, toId, at)
  save()
  const meta = PING_META[kind]
  await notifyHooks.send(toId, `${meta.emoji} ${me.name} ${meta.verb}. Открой Друзей в Reshaps.`, true)
  return ping
}

export function todaysPoll(at = now()) {
  const day = dayKey(at)
  let p = pulse.polls[day]
  if (!p) {
    const idx = Math.abs(Number(day.replace(/-/g, ''))) % POLL_QUESTIONS.length
    p = { day, question: POLL_QUESTIONS[idx], votes: {}, notified: [] }
    pulse.polls[day] = p
    save()
  }
  return p
}

export async function votePoll(me: Owner, pickId: number, at = now()) {
  const self = ensureUser(me, at)
  if (pickId === self.id) throw Object.assign(new Error('self'), { code: 400 })
  if (!areFriends(self.id, pickId)) throw Object.assign(new Error('not_friends'), { code: 403 })
  const p = todaysPoll(at)
  const already = p.votes[String(self.id)]
  p.votes[String(self.id)] = pickId
  save()
  if (!already && !p.notified.includes(pickId)) {
    p.notified.push(pickId)
    save()
    await notifyHooks.send(pickId, `✦ Тебя выбрали в созвездии дня: «${p.question}»`, true)
  }
  return p
}

export async function startShield(me: Owner, streakId: string, at = now()) {
  const s = pulse.streaks[streakId]
  if (!s || !s.members.includes(me.id)) throw Object.assign(new Error('not_found'), { code: 404 })
  evaluateAll(at)
  const cur = pulse.streaks[streakId]
  if (cur.state !== 'risk' && cur.state !== 'burned') throw Object.assign(new Error('shield_not_needed'), { code: 400 })
  const payload = `orbit_stab:${streakId}:${me.id}:${at.toString(36)}`.slice(0, 128)
  pulse.payments.push({ payload, userId: me.id, streakId, status: 'created', at })
  save()
  const url = await notifyHooks.invoice(
    me.id,
    payload,
    'Стабилизатор орбиты',
    `Вернуть орбиту (${cur.days} дн., ${orbitLevel(cur.days).name})`,
    SHIELD_STARS,
  )
  return { url, payload, stars: SHIELD_STARS }
}

export async function fulfillShield(payload: string, at = now()) {
  const pay = pulse.payments.find((p) => p.payload === payload)
  if (!pay) throw new Error('payment_not_found')
  if (pay.status === 'paid') return pulse.streaks[pay.streakId]
  const s = applyShield(pay.streakId, at)
  pay.status = 'paid'
  save()
  const hero = pulse.users[String(pay.userId)]
  const name = hero?.name ?? 'Друг'
  for (const mid of s.members) {
    await notifyHooks.send(mid, `🛡️ ${name} включил стабилизатор орбиты. Серия ${s.days} дн. на месте.`, true)
  }
  return s
}

function letterOf(name: string) {
  const t = name.trim()
  return t[0]?.toUpperCase() ?? '•'
}

function tallies(votes: Record<string, number>, circle: number[]) {
  const counts: Record<string, number> = {}
  const set = new Set(circle)
  for (const [voter, pick] of Object.entries(votes)) {
    if (!set.has(Number(voter))) continue
    counts[String(pick)] = (counts[String(pick)] ?? 0) + 1
  }
  return counts
}

function viewFriend(me: PulseUser, id: number, day: string, at: number) {
  const u = pulse.users[String(id)]
  if (!u) return null
  const st = pulse.streaks[pairStreakId(me.id, id)]
  const days = st?.days ?? 0
  return {
    id: u.id,
    name: u.name,
    username: u.username,
    photoUrl: u.photoUrl || `/avatar/u/${u.id}`,
    presence: u.presence === 'invisible' ? (id === me.id ? 'invisible' : 'offline') : (u.presence ?? 'online'),
    letter: letterOf(u.name),
    colors: u.colors,
    status: resolvedStatus(u),
    crown: isCrown(u.id, day, at),
    orbitDays: days,
    orbitLevel: orbitLevel(days),
    orbitState: st?.state ?? 'active',
    riskUntil: st?.riskUntil,
    lastActiveAt: u.lastActiveAt,
    mission: missionView(me.id, id, at),
  }
}

export function snapshot(owner: Owner, bot: string, at = now()) {
  const me = ensureUser(owner, at)
  evaluateAll(at)
  const day = dayKey(at)
  const fids = friendsOf(me.id)
  const friends = fids.map((id) => viewFriend(me, id, day, at)).filter((x): x is NonNullable<typeof x> => Boolean(x))
  const streaks = Object.values(pulse.streaks)
    .filter((s) => s.kind === 'pair' && s.members.includes(me.id))
    .map((s) => ({
      id: s.id,
      days: s.days,
      state: s.state,
      riskUntil: s.riskUntil,
      level: orbitLevel(s.days),
      members: s.members.map((id) => {
        const u = pulse.users[String(id)]
        const name = id === me.id ? 'Ты' : (u?.name ?? 'Друг')
        return { id, name, letter: letterOf(id === me.id ? me.name : u?.name ?? '?'), colors: u?.colors ?? me.colors, photoUrl: u?.photoUrl }
      }),
    }))
  const poll = todaysPoll(at)
  return {
    me: {
      id: me.id,
      name: me.name,
      username: me.username,
      photoUrl: me.photoUrl || `/avatar/u/${me.id}`,
      letter: letterOf(me.name),
      colors: me.colors,
      status: resolvedStatus(me),
      presence: me.presence ?? 'online',
      crown: isCrown(me.id, day, at),
      invite: inviteLink(me.id, bot, false),
      inviteStartapp: inviteLink(me.id, bot, true),
      inviteCode: me.invite,
    },
    friends,
    streaks,
    poll: {
      day: poll.day,
      question: poll.question,
      myVote: poll.votes[String(me.id)] ?? null,
      tallies: tallies(poll.votes, fids),
    },
    pendingPings: pulse.pings.filter((p) => p.to === me.id && !p.seen).map((p) => ({ id: p.id, from: p.from, kind: p.kind, at: p.at })),
  }
}

export { evaluateAll }
