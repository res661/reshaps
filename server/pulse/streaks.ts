import { pulse, save } from './store.ts'
import { ORBIT_LEVELS, type OrbitLevel, type Streak } from './types.ts'
import { dayKey, graceEnd, now, shiftDay } from './time.ts'

export function pairStreakId(a: number, b: number): string {
  const [x, y] = a < b ? [a, b] : [b, a]
  return `p:${x}:${y}`
}

export function orbitLevel(days: number): OrbitLevel {
  let hit: OrbitLevel = ORBIT_LEVELS[0]
  for (const l of ORBIT_LEVELS) if (days >= l.min) hit = l
  return hit
}

export function ensureStreak(members: number[]): Streak {
  const uniq = [...new Set(members)].sort((a, b) => a - b)
  const id = pairStreakId(uniq[0], uniq[1])
  const existing = pulse.streaks[id]
  if (existing) return existing
  const s: Streak = {
    id,
    kind: 'pair',
    members: uniq,
    days: 0,
    lastDay: '',
    today: [],
    todayDay: '',
    state: 'active',
  }
  pulse.streaks[id] = s
  save()
  return s
}

function rollToday(s: Streak, day: string) {
  if (s.todayDay !== day) {
    s.today = []
    s.todayDay = day
  }
}

/** День орбиты закрывается, когда оба выполнили хотя бы одну миссию. */
export function markOrbitProgress(uid: number, otherId: number, at = now()): Streak {
  const s = ensureStreak([uid, otherId])
  const ev = evaluateStreak(s, at)
  if (ev.state === 'burned') return ev
  const day = dayKey(at)
  rollToday(ev, day)
  if (!ev.today.includes(uid)) ev.today.push(uid)
  if (ev.today.length === ev.members.length) completeDay(ev, day, at)
  save()
  return ev
}

function completeDay(s: Streak, day: string, at: number) {
  if (s.lastDay === day) return
  const prev = s.lastDay
  const yesterday = shiftDay(day, -1)
  if (s.days === 0 || prev === yesterday || prev === day || s.state === 'risk') {
    s.days += 1
  } else if (prev && prev < yesterday) {
    s.days = 1
  } else {
    s.days += 1
  }
  s.lastDay = day
  s.state = 'active'
  s.riskUntil = undefined
  s.burnedAt = undefined
  void at
}

export function evaluateStreak(s: Streak, at = now()): Streak {
  if (s.state === 'burned') return s
  const day = dayKey(at)
  rollToday(s, day)
  if (s.lastDay === day) {
    s.state = 'active'
    s.riskUntil = undefined
    return s
  }
  const yesterday = shiftDay(day, -1)
  if (s.lastDay === yesterday || (s.days === 0 && !s.lastDay)) {
    s.state = 'active'
    s.riskUntil = undefined
    return s
  }
  if (s.days > 0 && s.lastDay && s.lastDay < yesterday) {
    const until = graceEnd(day)
    if (at < until) {
      s.state = 'risk'
      s.riskUntil = until
    } else {
      s.state = 'burned'
      s.burnedAt = at
      s.riskUntil = undefined
    }
    return s
  }
  return s
}

export function evaluateAll(at = now()) {
  for (const s of Object.values(pulse.streaks)) evaluateStreak(s, at)
  save()
}

export function applyShield(streakId: string, at = now()): Streak {
  const s = pulse.streaks[streakId]
  if (!s) throw Object.assign(new Error('streak_not_found'), { code: 404 })
  evaluateStreak(s, at)
  if (s.state !== 'risk' && s.state !== 'burned') throw Object.assign(new Error('shield_not_needed'), { code: 400 })
  const day = dayKey(at)
  const yesterday = shiftDay(day, -1)
  if (s.lastDay < yesterday) s.lastDay = yesterday
  s.state = 'active'
  s.riskUntil = undefined
  s.burnedAt = undefined
  save()
  return s
}
