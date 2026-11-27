/**
 * Стрики: день засчитывается, когда отметились ВСЕ участники (кто был в стрике в этот день).
 * Границы дня — в часовом поясе карточки (по умолчанию Europe/Warsaw).
 * Пропуск → огонь гаснет. Раз в неделю (пн–вс) пропуск закрывает «спасательный круг».
 */
import type { LiveCard, Member } from '../db.ts'

export const DEFAULT_TZ = 'Europe/Warsaw'
export const MILESTONES = [7, 30, 100, 365]
const DAY = 86_400_000

export function validTz(tz: unknown): string | null {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return null
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return tz
  } catch {
    return null
  }
}

function parts(now: number, tz: string) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
  const p: Record<string, string> = {}
  for (const x of f.formatToParts(new Date(now))) p[x.type] = x.value
  return p
}

/** «2026-11-27» в часовом поясе */
export function dayKey(now: number, tz = DEFAULT_TZ): string {
  const p = parts(now, tz)
  return `${p.year}-${p.month}-${p.day}`
}

export function hourIn(now: number, tz = DEFAULT_TZ): number {
  return Number(parts(now, tz).hour)
}

/** Сколько мс до полуночи в поясе */
export function msToMidnight(now: number, tz = DEFAULT_TZ): number {
  const p = parts(now, tz)
  const sec = Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second)
  return Math.max(0, (86400 - sec) * 1000)
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + n * DAY).toISOString().slice(0, 10)
}

/** Понедельник недели дня — ключ «одного круга в неделю» */
export function weekOf(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7
  return addDays(day, -dow)
}

export const weekday = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
}

const tzOf = (c: LiveCard) => c.tz ?? DEFAULT_TZ
const startOf = (c: LiveCard) => c.startDay ?? dayKey(c.createdAt, tzOf(c))

export function required(c: LiveCard, day: string): Member[] {
  return c.members.filter((m) => (c.joined?.[m.id] ?? startOf(c)) <= day)
}

export function complete(c: LiveCard, day: string): boolean {
  const req = required(c, day)
  const got = new Set(c.checkins?.[day] ?? [])
  return req.length > 0 && req.every((m) => got.has(m.id))
}

/** Длина серии, считая с дня `from` назад (замороженные дни держат серию, но не добавляют) */
function chainFrom(c: LiveCard, from: string): number {
  let n = 0
  const start = startOf(c)
  for (let d = from; d >= start; d = addDays(d, -1)) {
    if (complete(c, d)) n++
    else if (c.frozen?.[d]) continue
    else break
  }
  return n
}

/** Применить «спасательный круг» к прошедшим дням (идемпотентно). true — что-то поменялось */
export function rollover(c: LiveCard, now = Date.now()): boolean {
  if (c.kind !== 'streak') return false
  const today = dayKey(now, tzOf(c))
  const yesterday = addDays(today, -1)
  let d = c.rolled ? addDays(c.rolled, 1) : startOf(c)
  let changed = false
  for (; d <= yesterday; d = addDays(d, 1)) {
    const before = !complete(c, d) && !c.frozen?.[d] ? chainFrom(c, addDays(d, -1)) : 0
    if (before > (c.best ?? 0)) c.best = before
    if (before > 0) {
      const wk = weekOf(d)
      const used = Object.keys(c.frozen ?? {}).some((f) => weekOf(f) === wk)
      if (!used) {
        c.frozen ??= {}
        c.frozen[d] = true
        changed = true
      }
    }
  }
  if (c.rolled !== yesterday) {
    c.rolled = yesterday
    changed = true
  }
  const s = streakState(c, now)
  if (s.count > (c.best ?? 0)) {
    c.best = s.count
    changed = true
  }
  return changed
}

export type StreakState = {
  count: number
  best: number
  state: 'lit' | 'risk' | 'out'
  today: string
  todayDone: boolean
  checkedToday: number[]
  need: Member[]
  leftMs: number
  tier: 'none' | 'bronze' | 'silver' | 'gold' | 'legend'
  milestone: number | null
  freezeAvailable: boolean
  frozenRecently: boolean
  week: Array<{ day: string; label: string; status: 'done' | 'frozen' | 'miss' | 'today' | 'future' | 'before' }>
}

export function tierOf(n: number): StreakState['tier'] {
  return n >= 365 ? 'legend' : n >= 100 ? 'gold' : n >= 30 ? 'silver' : n >= 7 ? 'bronze' : 'none'
}

export function dayStatus(c: LiveCard, day: string, today: string): StreakState['week'][number]['status'] {
  if (day > today) return 'future'
  if (day < startOf(c)) return 'before'
  if (complete(c, day)) return 'done'
  if (day === today) return 'today'
  return c.frozen?.[day] ? 'frozen' : 'miss'
}

export function streakState(c: LiveCard, now = Date.now()): StreakState {
  const tz = tzOf(c)
  const today = dayKey(now, tz)
  const yesterday = addDays(today, -1)
  const todayDone = complete(c, today)
  const count = todayDone ? chainFrom(c, today) : chainFrom(c, yesterday)
  // новый стрик (ещё не было ни одного дня) не «погас», а ждёт первого дня
  const state = todayDone ? 'lit' : count > 0 || Math.max(c.best ?? 0, 0) === 0 ? 'risk' : 'out'
  const wk = weekOf(today)
  const freezeAvailable = !Object.keys(c.frozen ?? {}).some((f) => weekOf(f) === wk)
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(today, i - 6)
    return { day, label: weekday(day), status: dayStatus(c, day, today) }
  })
  return {
    count,
    best: Math.max(c.best ?? 0, count),
    state,
    today,
    todayDone,
    checkedToday: c.checkins?.[today] ?? [],
    need: required(c, today),
    leftMs: msToMidnight(now, tz),
    tier: tierOf(count),
    milestone: todayDone && MILESTONES.includes(count) ? count : null,
    freezeAvailable,
    frozenRecently: !!c.frozen?.[yesterday],
    week,
  }
}

export function fmtLeft(ms: number) {
  const m = Math.floor(ms / 60000)
  const h = Math.floor(m / 60)
  return h > 0 ? `${h} ч ${m % 60} мин` : `${m} мин`
}

/** Отметка «🔥 Я тут» */
export function checkIn(c: LiveCard, u: Member, now = Date.now()): { ok: boolean; toast: string } {
  rollover(c, now)
  const tz = tzOf(c)
  const today = dayKey(now, tz)
  if (!c.members.some((m) => m.id === u.id)) {
    if (c.members.length >= 30) return { ok: false, toast: 'В стрике уже 30 человек' }
    c.members.push({ id: u.id, name: u.name })
    c.joined ??= {}
    c.joined[u.id] = today
  }
  c.checkins ??= {}
  const list = (c.checkins[today] ??= [])
  if (list.includes(u.id)) return { ok: false, toast: '🔥 Ты уже отметился сегодня' }
  list.push(u.id)
  // храним не больше 400 дней истории
  const keys = Object.keys(c.checkins).sort()
  for (const k of keys.slice(0, Math.max(0, keys.length - 400))) delete c.checkins[k]
  const s = streakState(c, now)
  if (s.count > (c.best ?? 0)) c.best = s.count
  if (s.todayDone) return { ok: true, toast: s.milestone ? `🏆 ${s.milestone} дней подряд! ${s.milestone === 365 ? 'Легенда 🚀' : 'Новый уровень'}` : `🔥 День засчитан! Серия: ${s.count}` }
  const wait = s.need.filter((m) => !list.includes(m.id)).map((m) => m.name.split(' ')[0])
  return { ok: true, toast: `🔥 Отмечено! Ждём: ${wait.slice(0, 4).join(', ')}` }
}
