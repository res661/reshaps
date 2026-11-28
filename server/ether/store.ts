import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { EMPTY, type EtherData } from './types.ts'

function roots() {
  const dir = process.env.RESHAPS_ETHER_DATA
    ? resolve(process.env.RESHAPS_ETHER_DATA)
    : process.env.RESHAPS_PULSE_DATA
      ? resolve(process.env.RESHAPS_PULSE_DATA)
      : resolve(process.env.RESHAPS_SWIPE_DATA || resolve(process.cwd(), 'data'))
  return { dir, file: resolve(dir, 'ether.json') }
}

function load(): EtherData {
  try {
    const raw = JSON.parse(readFileSync(roots().file, 'utf8')) as Partial<EtherData>
    if (!raw || typeof raw !== 'object') return structuredClone(EMPTY)
    return {
      posts: (raw.posts ?? []).map((p) => ({ ...p, comments: p.comments ?? [], reactions: p.reactions ?? {}, starReactions: p.starReactions ?? {}, burnMs: p.burnMs ?? 0, burnedBy: p.burnedBy ?? [] })),
      channels: raw.channels ?? {},
      tips: raw.tips ?? [],
      hall: raw.hall ?? null,
      notices: raw.notices ?? [],
      events: raw.events ?? [],
      follows: raw.follows ?? {},
      credits: raw.credits ?? {},
      picks: raw.picks ?? {},
      reportLog: raw.reportLog ?? [],
    }
  } catch {
    return structuredClone(EMPTY)
  }
}

export const ether: EtherData = load()

let timer: ReturnType<typeof setTimeout> | undefined
export function save() {
  clearTimeout(timer)
  timer = setTimeout(flushEther, 80)
}

export function flushEther() {
  clearTimeout(timer)
  const FILE = roots().file
  mkdirSync(dirname(FILE), { recursive: true })
  const tmp = FILE + '.tmp'
  writeFileSync(tmp, JSON.stringify(ether, null, 2))
  renameSync(tmp, FILE)
}

export function resetEther(data: EtherData = structuredClone(EMPTY)) {
  ether.posts = data.posts
  ether.channels = data.channels
  ether.tips = data.tips
  ether.hall = data.hall ?? null
  ether.notices = data.notices ?? []
  ether.events = data.events ?? []
  ether.follows = data.follows ?? {}
  ether.credits = data.credits ?? {}
  ether.picks = data.picks ?? {}
  ether.reportLog = data.reportLog ?? []
  flushEther()
}

export function wipeEther(uid: number) {
  ether.posts = ether.posts.filter((p) => {
    if (p.author.kind === 'channel') {
      const ch = ether.channels[String(p.author.channelId)]
      return !ch || ch.ownerId !== uid
    }
    return p.author.id !== uid
  })
  for (const p of ether.posts) {
    p.likes = p.likes.filter((id) => id !== uid)
    p.reports = p.reports.filter((id) => id !== uid)
    p.comments = (p.comments ?? []).filter((c) => c.authorId !== uid)
    for (const rec of [p.reactions, p.starReactions]) {
      if (!rec) continue
      for (const k of Object.keys(rec)) rec[k] = rec[k].filter((id) => id !== uid)
    }
  }
  if (ether.hall) {
    const hp = ether.hall.post
    const mine =
      (hp.author.kind !== 'channel' && 'id' in hp.author && hp.author.id === uid) ||
      (hp.author.kind === 'channel' && ether.channels[String(hp.author.channelId)]?.ownerId === uid)
    if (mine) ether.hall = null
  }
  for (const [id, ch] of Object.entries(ether.channels)) {
    if (ch.ownerId === uid) delete ether.channels[id]
  }
  ether.tips = ether.tips.filter((t) => t.userId !== uid)
  ether.notices = (ether.notices ?? []).filter((n) => n.userId !== uid)
  delete (ether.follows ?? {})[String(uid)]
  delete (ether.credits ?? {})[String(uid)]
  delete (ether.picks ?? {})[String(uid)]
  ether.reportLog = (ether.reportLog ?? []).filter((r) => r.reporterId !== uid)
  for (const p of ether.posts) {
    p.burnedBy = (p.burnedBy ?? []).filter((id) => id !== uid)
  }
  save()
}

if (!existsSync(roots().dir)) mkdirSync(roots().dir, { recursive: true })
