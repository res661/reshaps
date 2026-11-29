/**
 * Бизнес-логика Общего огонька. Единственный источник правды и для Mini App, и для виджета в чате.
 * Всё проверяется здесь: участник ли, не третий ли, не второй ли раз за день. Клиенту не доверяем.
 */
import { randomBytes } from 'node:crypto'
import { flameDb, saveFlame } from './store.ts'
import {
  ENERGY_JOINT, ENERGY_SUPPORT, HISTORY_MAX, LEVELS, MAX_FLAMES_PER_USER, MAX_PENDING_PER_USER, MILESTONES, MOODS,
  SPARK_MAX_PER_WINDOW, SPARK_MIN_GAP_MS, SPARK_NOTIFY_GAP_MS, SPARK_WINDOW_MS, TOUCH_COOLDOWN_MS, TOUCH_WINDOW_MS, WARMTH_COOLDOWN_MS,
  type Flame, type FlameEvent, type FlameEventKind, type FlameVisual, type Mood,
} from './types.ts'

export class FlameError extends Error {
  status: number
  constructor(code: string, status = 400) {
    super(code)
    this.status = status
  }
}

export type Notice = { to: number; text: string; flameId: string }

/** Внешние зависимости: время, уведомления, синхронизация виджетов. В тестах подменяются. */
export const flameHooks = {
  now: () => Date.now(),
  notify: (_n: Notice) => {},
  changed: (_f: Flame) => {},
}
const now = () => flameHooks.now()

const rid = (n = 6) => randomBytes(n).toString('base64url').replace(/[-_]/g, 'x').slice(0, n + 2)

// ---------- день огонька ----------

export function validTz(tz?: string | null): string {
  if (!tz) return 'UTC'
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz })
    return tz
  } catch {
    return 'UTC'
  }
}

/** YYYY-MM-DD в поясе огонька */
export function dayKey(ts: number, tz: string): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ts))
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '00'
  return `${g('year')}-${g('month')}-${g('day')}`
}

export function shiftDay(day: string, delta: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y!, m! - 1, d! + delta)).toISOString().slice(0, 10)
}

/** Когда кончается текущий день огонька (для «до конца дня») */
export function dayEndsAt(ts: number, tz: string): number {
  const today = dayKey(ts, tz)
  let lo = ts
  let hi = ts + 26 * 3600_000
  while (hi - lo > 60_000) {
    const mid = Math.floor((lo + hi) / 2)
    if (dayKey(mid, tz) === today) lo = mid
    else hi = mid
  }
  return hi
}

// ---------- производные ----------

export function levelOf(energy: number) {
  let lv = 1
  LEVELS.forEach((t, i) => { if (energy >= t) lv = i + 1 })
  return lv
}

export function streakOf(f: Flame, at = now()): number {
  if (!f.lastJoint) return 0
  const today = dayKey(at, f.tz)
  return f.lastJoint >= shiftDay(today, -1) ? f.jointDays : 0
}

export function isWeak(f: Flame, at = now()): boolean {
  return f.status === 'active' && Boolean(f.lastJoint) && streakOf(f, at) === 0
}

/** Сколько этапов открыто: 0…7. Определяет окружение огонька. */
export function tierOf(f: Pick<Flame, 'total'>): number {
  return MILESTONES.filter((m) => f.total >= m).length
}

export function nextMilestone(total: number): { prev: number; next: number | null; progress: number } {
  const next = MILESTONES.find((m) => m > total) ?? null
  const prev = [...MILESTONES].reverse().find((m) => m <= total) ?? 0
  if (next === null) return { prev, next, progress: 1 }
  return { prev, next, progress: (total - prev) / (next - prev) }
}

export function visualOf(f: Flame, at = now()): FlameVisual {
  if (f.status === 'pending') return 'small'
  if (f.burstAt && at - f.burstAt < 20_000) return 'special'
  if (isWeak(f, at)) return 'weak'
  const today = dayKey(at, f.tz)
  const ms = f.history.findLast?.((e) => e.kind === 'milestone')
  if (ms && dayKey(ms.at, f.tz) === today) return 'special'
  const s = streakOf(f, at)
  if (s >= 7 || f.total >= 14) return 'big'
  if (s >= 2 || f.total >= 3) return 'steady'
  return 'small'
}

export const VISUAL_LABEL: Record<FlameVisual, string> = {
  small: 'Маленькое пламя',
  steady: 'Устойчивое пламя',
  big: 'Большое пламя',
  special: 'Особое пламя',
  weak: 'Ослабленное пламя',
}

// ---------- доступ ----------

export function getFlame(id: string): Flame {
  const f = flameDb.flames[String(id)]
  if (!f) throw new FlameError('not_found', 404)
  return f
}

function memberOf(f: Flame, uid: number) {
  return f.members.find((m) => m.id === uid)
}

export function requireMember(id: string, uid: number): Flame {
  const f = getFlame(id)
  if (!memberOf(f, uid)) throw new FlameError('forbidden', 403)
  return f
}

export function partnerOf(f: Flame, uid: number) {
  return f.members.find((m) => m.id !== uid) ?? null
}

export function myFlames(uid: number): Flame[] {
  return Object.values(flameDb.flames)
    .filter((f) => memberOf(f, uid))
    .sort((a, b) => (b.status === 'active' ? 1 : 0) - (a.status === 'active' ? 1 : 0) || b.createdAt - a.createdAt)
}

function push(f: Flame, kind: FlameEventKind, extra: Partial<FlameEvent> = {}) {
  const e: FlameEvent = { id: rid(5), at: now(), kind, ...extra }
  f.history.push(e)
  if (f.history.length > HISTORY_MAX) {
    // «рождение» и этапы держим всегда, остальное — самое свежее
    const keep = f.history.filter((x) => x.kind === 'born' || x.kind === 'joined' || x.kind === 'first_joint' || x.kind === 'milestone')
    const rest = f.history.filter((x) => !keep.includes(x)).slice(-(HISTORY_MAX - keep.length))
    f.history = [...keep, ...rest].sort((a, b) => a.at - b.at)
  }
  return e
}

function touch(f: Flame) {
  f.rev += 1
  saveFlame()
  flameHooks.changed(f)
}

/** Ленивая проверка ослабления: событие пишется один раз на каждый разрыв серии. */
export function settle(f: Flame, at = now()) {
  if (isWeak(f, at) && f.weakFor !== f.lastJoint) {
    f.weakFor = f.lastJoint
    push(f, 'weak', { at })
    f.rev += 1
    saveFlame()
  }
  // старые дни не нужны
  const keys = Object.keys(f.days).sort()
  if (keys.length > 4) for (const k of keys.slice(0, keys.length - 4)) delete f.days[k]
}

function notifyOnce(f: Flame, key: string, n: Notice, gapMs = Infinity) {
  if (f.notify[String(n.to)] === false) return
  const last = f.notified[key]
  if (last !== undefined && now() - last < gapMs) return
  f.notified[key] = now()
  const ks = Object.keys(f.notified)
  if (ks.length > 60) for (const k of ks.sort((a, b) => f.notified[a]! - f.notified[b]!).slice(0, ks.length - 60)) delete f.notified[k]
  flameHooks.notify(n)
}

// ---------- идемпотентность ----------

function idemGet(f: Flame, uid: number, key?: string) {
  if (!key) return null
  const k = `${uid}:${String(key).slice(0, 40)}`
  return f.idem[k] ?? null
}
function idemSet(f: Flame, uid: number, key: string | undefined, res: unknown) {
  if (!key) return
  const t = now()
  for (const [k, v] of Object.entries(f.idem)) if (t - v.at > 15 * 60_000) delete f.idem[k]
  f.idem[`${uid}:${String(key).slice(0, 40)}`] = { at: t, res: JSON.stringify(res) }
}

// ---------- действия ----------

export function createFlame(uid: number, name: string, tz?: string): Flame {
  const mine = myFlames(uid)
  const pending = mine.find((f) => f.status === 'pending' && f.members[0]?.id === uid)
  // повторное «Создать» отдаёт ту же ссылку, а не плодит огоньки
  if (pending) return pending
  if (mine.filter((f) => f.status === 'pending').length >= MAX_PENDING_PER_USER) throw new FlameError('too_many_pending', 429)
  if (mine.length >= MAX_FLAMES_PER_USER) throw new FlameError('too_many', 429)
  let id = rid(6)
  while (flameDb.flames[id]) id = rid(6)
  let code = rid(8)
  while (flameDb.codes[code]) code = rid(8)
  const f: Flame = {
    id, code, createdAt: now(), tz: validTz(tz),
    members: [{ id: uid, name: cleanName(name), joinedAt: now() }],
    status: 'pending', energy: 0, level: 1, jointDays: 0, best: 0, total: 0, lastJoint: null,
    days: {}, mood: 'calm', notify: { [uid]: true }, taps: {}, burstAt: 0, sparks: {}, warmth: {},
    history: [], milestones: [], weakFor: null, idem: {}, notified: {}, widgets: {}, rev: 1,
  }
  push(f, 'born', { by: uid })
  flameDb.flames[id] = f
  flameDb.codes[code] = id
  saveFlame()
  return f
}

export function cleanName(v: unknown) {
  return String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().replace(/\s+/g, ' ').slice(0, 32) || 'Друг'
}

export type InviteInfo = { state: 'open' | 'self' | 'member' | 'full' | 'gone'; inviter?: string; flameId?: string }

export function inviteInfo(code: string, uid: number): InviteInfo {
  const id = flameDb.codes[String(code)]
  const f = id ? flameDb.flames[id] : undefined
  if (!f) return { state: 'gone' }
  const inviter = f.members[0]?.name
  if (memberOf(f, uid)) return { state: f.members[0]?.id === uid && f.status === 'pending' ? 'self' : 'member', inviter, flameId: f.id }
  if (f.members.length >= 2) return { state: 'full', inviter }
  return { state: 'open', inviter, flameId: f.id }
}

export function joinFlame(code: string, uid: number, name: string): Flame {
  const id = flameDb.codes[String(code)]
  const f = id ? flameDb.flames[id] : undefined
  if (!f) throw new FlameError('invite_gone', 404)
  if (memberOf(f, uid)) {
    if (f.status === 'pending') throw new FlameError('self_join', 409)
    return f // повторное подтверждение — не ошибка
  }
  if (f.members.length >= 2) throw new FlameError('full', 409)
  if (myFlames(uid).length >= MAX_FLAMES_PER_USER) throw new FlameError('too_many', 429)
  f.members.push({ id: uid, name: cleanName(name), joinedAt: now() })
  f.status = 'active'
  f.notify[uid] = true
  push(f, 'joined', { by: uid })
  const creator = f.members[0]!
  notifyOnce(f, `joined`, { to: creator.id, flameId: f.id, text: `${f.members[1]!.name} присоединил(ась) к вашему огоньку. Теперь он общий — поддерживайте его вдвоём.` })
  touch(f)
  return f
}

function requireActive(id: string, uid: number) {
  const f = requireMember(id, uid)
  if (f.status !== 'active') throw new FlameError('not_active', 409)
  settle(f)
  return f
}

export type SupportResult = { already: boolean; joint: boolean; milestone?: number; levelUp?: number; revived?: boolean }

export function support(id: string, uid: number, key?: string): SupportResult {
  const f = requireActive(id, uid)
  const cached = idemGet(f, uid, key)
  if (cached) return { ...(JSON.parse(cached.res) as SupportResult), already: true }
  const t = now()
  const today = dayKey(t, f.tz)
  const day = (f.days[today] ??= {})
  if (day[String(uid)]) return { already: true, joint: Object.keys(day).length >= 2 }
  day[String(uid)] = t
  const partner = partnerOf(f, uid)!
  const me = memberOf(f, uid)!
  f.energy += ENERGY_SUPPORT
  push(f, 'support', { by: uid, day: today })
  const res: SupportResult = { already: false, joint: false }
  const visualBefore = visualOf(f, t)
  if (day[String(partner.id)]) {
    res.joint = true
    const wasBroken = Boolean(f.lastJoint) && f.lastJoint! < shiftDay(today, -1)
    f.jointDays = f.lastJoint === shiftDay(today, -1) ? f.jointDays + 1 : 1
    if (wasBroken) {
      res.revived = true
      push(f, 'revived', { day: today })
    }
    f.lastJoint = today
    f.total += 1
    f.best = Math.max(f.best, f.jointDays)
    f.energy += ENERGY_JOINT
    push(f, 'joint', { n: f.jointDays, day: today })
    if (f.total === 1) push(f, 'first_joint', { day: today })
    const ms = MILESTONES.find((m) => m === f.total)
    if (ms && !f.milestones.includes(ms)) {
      f.milestones.push(ms)
      res.milestone = ms
      push(f, 'milestone', { n: ms })
    }
  }
  const lv = levelOf(f.energy)
  if (lv > f.level) {
    f.level = lv
    res.levelUp = lv
    push(f, 'level', { n: lv })
  }
  // мягкое уведомление второму: одно на день, без давления
  const after = visualOf(f, t)
  const extra = [
    res.milestone ? `Открыт этап «${res.milestone} ${daysWord(res.milestone)} вместе» — огонёк изменился.` : '',
    res.levelUp ? `Уровень огонька: ${res.levelUp}.` : '',
    after !== visualBefore && !res.milestone ? `Новое состояние: ${VISUAL_LABEL[after].toLowerCase()}.` : '',
  ].filter(Boolean).join(' ')
  if (res.joint) {
    notifyOnce(f, `joint:${today}`, { to: partner.id, flameId: f.id, text: `${me.name} тоже поддержал(а) огонёк — вы вместе уже ${f.jointDays} ${daysWord(f.jointDays)} подряд. ${extra}`.trim() })
  } else {
    notifyOnce(f, `sup:${today}:${uid}`, { to: partner.id, flameId: f.id, text: `${me.name} поддержал(а) ваш общий огонёк. Загляни, когда будет минутка.` })
  }
  idemSet(f, uid, key, res)
  touch(f)
  return res
}

export type SparkResult = { burst: boolean; limited?: boolean }

export function spark(id: string, uid: number, key?: string): SparkResult {
  const f = requireActive(id, uid)
  const cached = idemGet(f, uid, key)
  if (cached) return JSON.parse(cached.res) as SparkResult
  const t = now()
  const list = (f.sparks[String(uid)] ?? []).filter((x) => t - x < SPARK_WINDOW_MS)
  if (list.length && t - list[list.length - 1]! < SPARK_MIN_GAP_MS) return { burst: false, limited: true }
  if (list.length >= SPARK_MAX_PER_WINDOW) return { burst: false, limited: true }
  list.push(t)
  f.sparks[String(uid)] = list
  // история не спамится: искры одного человека за полчаса — одно событие со счётчиком
  const last = f.history[f.history.length - 1]
  if (last && last.kind === 'spark' && last.by === uid && t - last.at < 30 * 60_000) last.count = (last.count ?? 1) + 1
  else push(f, 'spark', { by: uid, count: 1 })
  // совместное прикосновение: второй нажал в течение окна
  f.taps[String(uid)] = t
  const partner = partnerOf(f, uid)!
  const other = f.taps[String(partner.id)] ?? 0
  let burst = false
  if (t - other <= TOUCH_WINDOW_MS && t - f.burstAt > TOUCH_COOLDOWN_MS) {
    burst = true
    f.burstAt = t
    push(f, 'touch')
  }
  const me = memberOf(f, uid)!
  if (!burst) notifyOnce(f, `spark:${partner.id}`, { to: partner.id, flameId: f.id, text: `${me.name} подбросил(а) искру в ваш огонёк ✦` }, SPARK_NOTIFY_GAP_MS)
  const res = { burst }
  idemSet(f, uid, key, res)
  touch(f)
  return res
}

export function warmth(id: string, uid: number, key?: string): { sent: boolean; waitMs?: number } {
  const f = requireActive(id, uid)
  const cached = idemGet(f, uid, key)
  if (cached) return JSON.parse(cached.res) as { sent: boolean }
  const t = now()
  const partner = partnerOf(f, uid)!
  const prev = f.warmth[String(partner.id)]
  if (prev && prev.from === uid && t - prev.at < WARMTH_COOLDOWN_MS) return { sent: false, waitMs: WARMTH_COOLDOWN_MS - (t - prev.at) }
  f.warmth[String(partner.id)] = { at: t, from: uid }
  push(f, 'warmth', { by: uid })
  const me = memberOf(f, uid)!
  notifyOnce(f, `warm:${partner.id}`, { to: partner.id, flameId: f.id, text: `${me.name} передал(а) тебе немного тепла — частичка света ждёт у огонька.` }, WARMTH_COOLDOWN_MS)
  const res = { sent: true }
  idemSet(f, uid, key, res)
  touch(f)
  return res
}

export function setMood(id: string, uid: number, mood: string) {
  const f = requireActive(id, uid)
  if (!(MOODS as readonly string[]).includes(mood)) throw new FlameError('bad_mood')
  if (f.mood === mood) return f
  f.mood = mood as Mood
  f.moodBy = uid
  const last = f.history[f.history.length - 1]
  if (last && last.kind === 'mood' && now() - last.at < 10 * 60_000) Object.assign(last, { mood, by: uid, at: now() })
  else push(f, 'mood', { by: uid, mood: mood as Mood })
  touch(f)
  return f
}

export function setNotify(id: string, uid: number, on: boolean) {
  const f = requireMember(id, uid)
  f.notify[String(uid)] = Boolean(on)
  f.rev += 1
  saveFlame()
  return f
}

export function daysWord(n: number) {
  const a = Math.abs(n) % 100
  const b = a % 10
  if (a > 10 && a < 20) return 'дней'
  if (b === 1) return 'день'
  if (b >= 2 && b <= 4) return 'дня'
  return 'дней'
}

// ---------- представление для клиента ----------

export function flameView(f: Flame, uid: number, at = now()) {
  settle(f, at)
  const today = dayKey(at, f.tz)
  const day = f.days[today] ?? {}
  const me = memberOf(f, uid)!
  const partner = partnerOf(f, uid)
  const ms = nextMilestone(f.total)
  const warm = f.warmth[String(uid)]
  return {
    id: f.id,
    rev: f.rev,
    status: f.status,
    createdAt: f.createdAt,
    tz: f.tz,
    today,
    dayEndsAt: dayEndsAt(at, f.tz),
    serverNow: at,
    me: { id: me.id, name: me.name, supported: Boolean(day[String(me.id)]) },
    partner: partner ? { id: partner.id, name: partner.name, supported: Boolean(day[String(partner.id)]) } : null,
    visual: visualOf(f, at),
    weak: isWeak(f, at),
    tier: tierOf(f),
    level: f.level,
    energy: f.energy,
    nextLevelAt: LEVELS[f.level] ?? null,
    streak: streakOf(f, at),
    best: f.best,
    total: f.total,
    milestones: f.milestones,
    next: ms.next,
    progress: ms.progress,
    mood: f.mood,
    moodBy: f.moodBy ?? null,
    burstAt: f.burstAt,
    warmthIn: warm && at - warm.at < 6 * 3600_000 ? warm : null,
    notify: f.notify[String(uid)] !== false,
    code: f.status === 'pending' && f.members[0]?.id === uid ? f.code : null,
    history: f.history.slice(-60).reverse().map((e) => ({ ...e, who: e.by === undefined ? null : e.by === uid ? 'me' : 'partner' })),
  }
}
export type FlameView = ReturnType<typeof flameView>
