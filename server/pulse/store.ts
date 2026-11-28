import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { EMPTY, type PulseData, type Streak } from './types.ts'

function roots() {
  const dir = process.env.RESHAPS_PULSE_DATA
    ? resolve(process.env.RESHAPS_PULSE_DATA)
    : resolve(process.env.RESHAPS_SWIPE_DATA || resolve(process.cwd(), 'data'))
  return { dir, file: resolve(dir, 'pulse.json') }
}

function load(): PulseData {
  try {
    const raw = JSON.parse(readFileSync(roots().file, 'utf8')) as Partial<PulseData> & { streaks?: Record<string, Omit<Streak, 'kind'> & { kind?: string }> }
    if (!raw || typeof raw !== 'object') return structuredClone(EMPTY)
    const streaks: Record<string, Streak> = {}
    for (const [id, s] of Object.entries(raw.streaks ?? {})) {
      const kind = (s as { kind?: string } | undefined)?.kind
      if (!s || kind === 'group') continue
      streaks[id] = { ...s, kind: 'pair' }
    }
    return {
      users: raw.users ?? {},
      friends: raw.friends ?? [],
      pings: raw.pings ?? [],
      streaks,
      polls: raw.polls ?? {},
      payments: raw.payments ?? [],
      missions: raw.missions ?? {},
    }
  } catch {
    return structuredClone(EMPTY)
  }
}

export const pulse: PulseData = load()

let timer: ReturnType<typeof setTimeout> | undefined
export function save() {
  clearTimeout(timer)
  timer = setTimeout(flush, 80)
}

export function flush() {
  clearTimeout(timer)
  const FILE = roots().file
  mkdirSync(dirname(FILE), { recursive: true })
  const tmp = FILE + '.tmp'
  writeFileSync(tmp, JSON.stringify(pulse, null, 2))
  renameSync(tmp, FILE)
}

export function resetPulse(data: PulseData = structuredClone(EMPTY)) {
  pulse.users = data.users
  pulse.friends = data.friends
  pulse.pings = data.pings
  pulse.streaks = data.streaks
  pulse.polls = data.polls
  pulse.payments = data.payments
  pulse.missions = data.missions
  flush()
}

export function wipePulse(uid: number) {
  const key = String(uid)
  delete pulse.users[key]
  pulse.friends = pulse.friends.filter((f) => f.a !== uid && f.b !== uid)
  pulse.pings = pulse.pings.filter((p) => p.from !== uid && p.to !== uid)
  for (const [id, s] of Object.entries(pulse.streaks)) {
    if (s.members.includes(uid)) delete pulse.streaks[id]
  }
  for (const poll of Object.values(pulse.polls)) {
    delete poll.votes[key]
    poll.notified = poll.notified.filter((id) => id !== uid)
  }
  pulse.payments = pulse.payments.filter((p) => p.userId !== uid)
  for (const [id, m] of Object.entries(pulse.missions)) {
    const [a, b] = m.pairId.replace(/^p:/, '').split(':').map(Number)
    if (a === uid || b === uid) delete pulse.missions[id]
    else {
      delete m.answers[key]
      delete m.guesses[key]
    }
  }
  save()
}

if (!existsSync(roots().dir)) mkdirSync(roots().dir, { recursive: true })
