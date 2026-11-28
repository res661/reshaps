import { pulse, save } from './store.ts'
import { type Streak } from './types.ts'
import { dayKey, graceEnd, now, shiftDay } from './time.ts'

export function pairStreakId(a: number, b: number): string {
  const [x, y] = a < b ? [a, b] : [b, a]
  return `p:${x}:${y}`
}

export function groupStreakId(members: number[]): string {
  return 'g:' + [...members].sort((a, b) => a - b).join('-')
}

export function ensureStreak(kind: Streak['kind'], members: number[]): Streak {
  const id = kind === 'pair' ? pairStreakId(members[0], members[1]) : groupStreakId(members)
  const uniq = [...new Set(members)].sort((a, b) => a - b)
  const existing = pulse.streaks[id]
  if (existing) return existing
  const s: Streak = {
    id,
    kind,
    members: uniq,
    days: 0,
    lastDay: '',
    today: [],
    todayDay: '',
    boostedDays: [],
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

export function markDayActivity(uid: number, at = now()): void {
  const day = dayKey(at)
  for (const s of Object.values(pulse.streaks)) {
    if (!s.members.includes(uid)) continue
    if (s.state === 'burned') continue
    const ev = evaluateStreak(s, at)
    rollToday(ev, day)
    if (ev.state === 'burned') continue
    if (!s.today.includes(uid)) s.today.push(uid)
    if (s.today.length === s.members.length) completeDay(s, day, at)
  }
  save()
}

export function applyMeetingBoost(a: number, b: number, day: string, at = now()): Streak {
  const s = ensureStreak('pair', [a, b])
  evaluateStreak(s, at)
  if (s.state === 'burned') return s
  if (!s.boostedDays.includes(day)) s.boostedDays.push(day)
  for (const uid of [a, b]) if (!s.today.includes(uid)) s.today.push(uid)
  if (s.today.length === s.members.length) completeDay(s, day, at)
  save()
  return s
}

function completeDay(s: Streak, day: string, at: number) {
  if (s.lastDay === day) return
  const prev = s.lastDay
  const yesterday = shiftDay(day, -1)
  const inc = s.boostedDays.includes(day) ? 2 : 1
  if (s.days === 0 || prev === yesterday || prev === day || s.state === 'risk') {
    s.days += inc
  } else if (prev && prev < yesterday) {
    // разрыв без щита — начнём заново
    s.days = inc
  } else {
    s.days += inc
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
  // ещё сегодня можно закрыть день (или вчерашний в льготном окне)
  if (s.lastDay === yesterday || (s.days === 0 && !s.lastDay)) {
    s.state = 'active'
    s.riskUntil = undefined
    // если today относится к другому дню — сбросить
    // today хранит id, но не день: если lastDay === yesterday, today — это уже сегодняшний набор
    return s
  }
  // lastDay старше вчерашнего — льготное утро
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
  // сброс today при смене дня: если lastDay не сегодня и today заполнен со вчера
  const day = dayKey(at)
  for (const s of Object.values(pulse.streaks)) {
    if (s.lastDay !== day && s.lastDay !== shiftDay(day, -1) && s.state !== 'risk') {
      // ok
    }
    if (s.lastDay !== day && s.today.length && s.lastDay !== '') {
      // today мог остаться с предыдущего незакрытого дня в риск-окне — не чистим в risk
      if (s.state === 'active' && s.lastDay === shiftDay(day, -1)) {
        const user = Object.values(pulse.users)
        const openedToday = s.today.filter((id) => user.find((u) => u.id === id)?.firstOpenDay === day)
        s.today = openedToday
      }
    }
  }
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

export function milestoneOf(days: number): number | null {
  const marks = [7, 30, 100]
  let hit: number | null = null
  for (const m of marks) if (days >= m) hit = m
  return hit
}
