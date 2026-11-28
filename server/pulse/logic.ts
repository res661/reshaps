/** Правила Пульса: дружба, статусы, гео, пинги, встречи, корона, опрос, щит. */

import { randomBytes } from 'node:crypto'
import { colorsFor } from '../swipe/logic.ts'
import { type Owner } from '../db.ts'
import { coarseDistance, haversine, isFresh, isTogether, isTransit, speedBetween } from './geo.ts'
import { pulse, save } from './store.ts'
import { applyMeetingBoost, applyShield, ensureStreak, evaluateAll, markDayActivity, milestoneOf, pairStreakId } from './streaks.ts'
import { dayKey, nightQuiet, now } from './time.ts'
import {
  PING_META,
  POLL_QUESTIONS,
  SHIELD_STARS,
  STATUS_META,
  type LatestLocation,
  type PingKind,
  type PulseUser,
  type StatusKind,
} from './types.ts'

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
  if (!u) {
    u = {
      id: owner.id,
      name: owner.name || 'Друг',
      username: owner.username,
      invite: inviteCode(),
      colors: colorsFor(owner.id),
      lastActiveAt: at,
      ghost: false,
      locOptIn: false,
    }
    pulse.users[key] = u
    save()
  } else {
    if (owner.name && u.name !== owner.name) u.name = owner.name
    if (owner.username && u.username !== owner.username) u.username = owner.username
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
  ensureStreak('pair', [x, y])
  refreshGroupStreaks(x)
  save()
}

/** Максимальная клика, содержащая ребро user — все общие друзья, попарно связанные. */
function refreshGroupStreaks(uid: number) {
  const all = [uid, ...friendsOf(uid)]
  const clique = all.filter((id) => all.every((other) => other === id || areFriends(id, other)))
  if (clique.length >= 3) ensureStreak('group', clique)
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

export function inviteLink(uid: number, bot: string, startapp = true): string {
  const u = pulse.users[String(uid)]
  const code = u?.invite ?? '----'
  return startapp ? `https://t.me/${bot}?startapp=inv_${code}` : `https://t.me/${bot}?start=inv_${code}`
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
  markDayActivity(u.id, at)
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

export function setStatus(uid: number, kind: StatusKind, emoji?: string, at = now()) {
  const u = pulse.users[String(uid)]
  if (!u) return
  u.status = { kind, emoji: emoji || STATUS_META[kind].emoji, setAt: at }
  u.lastActiveAt = at
  save()
}

export function setGhost(uid: number, on: boolean) {
  const u = pulse.users[String(uid)]
  if (!u) return
  u.ghost = on
  if (on) u.location = undefined
  save()
}

export function setLocOptIn(uid: number, on: boolean) {
  const u = pulse.users[String(uid)]
  if (!u) return
  u.locOptIn = on
  if (!on) u.location = undefined
  save()
}

export function updateLocation(
  uid: number,
  point: { lat: number; lon: number; acc?: number; live?: boolean; speed?: number; source: 'app' | 'live' },
  at = now(),
): { together: number[] } {
  const u = pulse.users[String(uid)]
  if (!u || u.ghost || !u.locOptIn) return { together: [] }
  let speed = point.speed
  if (speed == null && u.location) speed = speedBetween(u.location, { lat: point.lat, lon: point.lon, at })
  const loc: LatestLocation = {
    lat: point.lat,
    lon: point.lon,
    at,
    acc: point.acc,
    live: point.live,
    speed,
    source: point.source,
  }
  u.location = loc
  u.lastActiveAt = at
  const together: number[] = []
  const day = dayKey(at)
  for (const fid of friendsOf(uid)) {
    const f = pulse.users[String(fid)]
    if (!f || f.ghost || !f.locOptIn) continue
    if (!isTogether(loc, f.location, at)) continue
    together.push(fid)
    const exists = pulse.meetings.some((m) => m.day === day && ((m.a === uid && m.b === fid) || (m.a === fid && m.b === uid)))
    if (!exists) {
      pulse.meetings.push({
        id: `m:${day}:${pairStreakId(uid, fid)}`,
        a: Math.min(uid, fid),
        b: Math.max(uid, fid),
        day,
        at,
      })
      applyMeetingBoost(uid, fid, day, at)
      void notifyHooks.send(
        fid,
        `📍 Встреча засчитана с ${u.name}. День огонька ×2.`,
        true,
      )
    }
  }
  markDayActivity(uid, at)
  save()
  return { together }
}

export function resolvedStatus(u: PulseUser, at = now()): { kind: string; emoji: string; label: string; auto: boolean } {
  const manualAge = u.status ? at - u.status.setAt : Infinity
  if (u.status && manualAge < 8 * 3600_000) {
    const meta = STATUS_META[u.status.kind]
    return { kind: u.status.kind, emoji: u.status.emoji || meta.emoji, label: meta.label, auto: false }
  }
  if (isTransit(u.location, at)) return { kind: 'transit', emoji: '🚗', label: 'В пути', auto: true }
  if (nightQuiet(at) && at - u.lastActiveAt > 2 * 3600_000) return { kind: 'sleep', emoji: '😴', label: 'Спит', auto: true }
  if (at - u.lastActiveAt < 15 * 60_000) return { kind: 'online', emoji: '💫', label: 'На связи', auto: true }
  return { kind: 'idle', emoji: '🌙', label: 'Был(а) недавно', auto: true }
}

export async function sendPing(from: Owner, toId: number, kind: PingKind, at = now()) {
  const me = ensureUser(from, at)
  if (!areFriends(me.id, toId)) throw Object.assign(new Error('not_friends'), { code: 403 })
  const ping = { id: `k:${at}:${me.id}:${toId}`, from: me.id, to: toId, kind, at, seen: false }
  pulse.pings.unshift(ping)
  pulse.pings = pulse.pings.slice(0, 200)
  me.lastActiveAt = at
  markDayActivity(me.id, at)
  save()
  const meta = PING_META[kind]
  await notifyHooks.send(toId, `${meta.emoji} ${me.name} ${meta.verb}. Открой Пульс.`, true)
  return ping
}

export function todaysPoll(at = now()) {
  const day = dayKey(at)
  let p = pulse.polls[day]
  if (!p) {
    const idx = Math.abs(Number(day.replace(/-/g, '')) ) % POLL_QUESTIONS.length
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
  markDayActivity(self.id, at)
  save()
  if (!already && !p.notified.includes(pickId)) {
    p.notified.push(pickId)
    save()
    await notifyHooks.send(pickId, `💛 Тебя выбрали в опросе дня: «${p.question}»`, true)
  }
  return p
}

export async function startShield(me: Owner, streakId: string, at = now()) {
  const s = pulse.streaks[streakId]
  if (!s || !s.members.includes(me.id)) throw Object.assign(new Error('not_found'), { code: 404 })
  evaluateAll(at)
  const cur = pulse.streaks[streakId]
  if (cur.state !== 'risk' && cur.state !== 'burned') throw Object.assign(new Error('shield_not_needed'), { code: 400 })
  const payload = `pulse_shield:${streakId}:${me.id}:${at.toString(36)}`.slice(0, 128)
  pulse.payments.push({ payload, userId: me.id, streakId, status: 'created', at })
  save()
  const url = await notifyHooks.invoice(
    me.id,
    payload,
    'Щит восстановления',
    `Вернуть огонёк компании (${cur.days} дн.)`,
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
    await notifyHooks.send(mid, `🔥 ${name} спас общий огонёк компании! Серия ${s.days} дн. на месте.`, true)
  }
  return s
}

export function snapshot(owner: Owner, bot: string, at = now()) {
  const me = ensureUser(owner, at)
  evaluateAll(at)
  const day = dayKey(at)
  const fids = friendsOf(me.id)
  const friends = fids.map((id) => viewFriend(me, id, day, at)).filter((x): x is NonNullable<typeof x> => Boolean(x))
  const streaks = Object.values(pulse.streaks)
    .filter((s) => s.members.includes(me.id))
    .map((s) => ({
      id: s.id,
      kind: s.kind,
      days: s.days,
      state: s.state,
      riskUntil: s.riskUntil,
      boosted: s.boostedDays.includes(day),
      milestone: milestoneOf(s.days),
      members: s.members.map((id) => {
        const u = pulse.users[String(id)]
        return { id, name: id === me.id ? 'Ты' : (u?.name ?? 'Друг'), letter: (id === me.id ? me.name : u?.name ?? '?')[0], colors: u?.colors ?? me.colors }
      }),
    }))
  const poll = todaysPoll(at)
  const meetings = pulse.meetings
    .filter((m) => m.day === day && (m.a === me.id || m.b === me.id))
    .map((m) => {
      const oid = m.a === me.id ? m.b : m.a
      const u = pulse.users[String(oid)]
      return { id: m.id, withId: oid, name: u?.name ?? 'Друг', at: m.at }
    })
  return {
    me: {
      id: me.id,
      name: me.name,
      letter: me.name.trim()[0] ?? '•',
      colors: me.colors,
      ghost: me.ghost,
      locOptIn: me.locOptIn,
      status: resolvedStatus(me, at),
      crown: isCrown(me.id, day, at),
      invite: inviteLink(me.id, bot, true),
    },
    friends,
    streaks,
    meetings,
    poll: {
      day: poll.day,
      question: poll.question,
      myVote: poll.votes[String(me.id)] ?? null,
      tallies: tallies(poll.votes, fids),
    },
    pendingPings: pulse.pings.filter((p) => p.to === me.id && !p.seen).map((p) => ({ id: p.id, from: p.from, kind: p.kind, at: p.at })),
  }
}

function tallies(votes: Record<string, number>, circle: number[]) {
  const counts: Record<string, number> = {}
  for (const [voter, pick] of Object.entries(votes)) {
    if (!circle.includes(Number(voter)) && true) {
      counts[String(pick)] = (counts[String(pick)] ?? 0) + 1
    }
  }
  return counts
}

function viewFriend(me: PulseUser, id: number, day: string, at: number) {
  const u = pulse.users[String(id)]
  if (!u) return null
  const locOk = me.locOptIn && !me.ghost && u.locOptIn && !u.ghost && isFresh(me.location, at) && isFresh(u.location, at)
  const dist = locOk && me.location && u.location ? haversine(me.location.lat, me.location.lon, u.location.lat, u.location.lon) : null
  const together = locOk && isTogether(me.location, u.location, at)
  const met = pulse.meetings.some((m) => m.day === day && m.a === Math.min(me.id, id) && m.b === Math.max(me.id, id))
  const st = pulse.streaks[pairStreakId(me.id, id)]
  return {
    id: u.id,
    name: u.name,
    username: u.username,
    letter: u.name.trim()[0] ?? '•',
    colors: u.colors,
    status: resolvedStatus(u, at),
    crown: isCrown(u.id, day, at),
    together,
    metToday: met,
    distance: dist != null ? coarseDistance(dist) : null,
    streakDays: st?.days ?? 0,
    streakState: st?.state ?? 'active',
    lastActiveAt: u.lastActiveAt,
  }
}

export { evaluateAll }
