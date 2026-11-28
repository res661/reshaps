import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { EMPTY, type PulseData } from './types.ts'

function roots() {
  const dir = process.env.RESHAPS_PULSE_DATA
    ? resolve(process.env.RESHAPS_PULSE_DATA)
    : resolve(process.env.RESHAPS_SWIPE_DATA || resolve(process.cwd(), 'data'))
  return { dir, file: resolve(dir, 'pulse.json') }
}

function load(): PulseData {
  try {
    const raw = JSON.parse(readFileSync(roots().file, 'utf8')) as PulseData
    if (!raw || typeof raw !== 'object') return structuredClone(EMPTY)
    return {
      users: raw.users ?? {},
      friends: raw.friends ?? [],
      pings: raw.pings ?? [],
      streaks: raw.streaks ?? {},
      meetings: raw.meetings ?? [],
      polls: raw.polls ?? {},
      payments: raw.payments ?? [],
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
  pulse.meetings = data.meetings
  pulse.polls = data.polls
  pulse.payments = data.payments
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
  pulse.meetings = pulse.meetings.filter((m) => m.a !== uid && m.b !== uid)
  for (const poll of Object.values(pulse.polls)) {
    delete poll.votes[key]
    poll.notified = poll.notified.filter((id) => id !== uid)
  }
  pulse.payments = pulse.payments.filter((p) => p.userId !== uid)
  save()
}

if (!existsSync(roots().dir)) mkdirSync(roots().dir, { recursive: true })
