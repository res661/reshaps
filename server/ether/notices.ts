/** Уведомления Рестайма и пачка бот-сообщений. В тестах ДМ не отправляем. */
import { randomBytes } from 'node:crypto'
import { notifyHooks } from '../pulse/logic.ts'
import { ether, save } from './store.ts'
import type { EtherNotice } from './types.ts'

const TEST = () => process.env.RESHAPS_ETHER_TEST === '1' || process.env.RESHAPS_PULSE_TEST === '1'
const DM_DEBOUNCE_MS = 15_000
const DM_GAP_MS = 60_000

const waiters = new Map<number, ReturnType<typeof setTimeout>>()
const lastSent = new Map<number, number>()

export const noticeHooks = {
  now: () => Date.now(),
}

function newId(at: number) {
  return `n:${at.toString(36)}:${randomBytes(3).toString('hex')}`
}

export function pushNotice(
  userId: number,
  kind: EtherNotice['kind'],
  text: string,
  postId: string | undefined,
  at = noticeHooks.now(),
): EtherNotice | null {
  if (!userId) return null
  const dup = ether.notices.some(
    (n) => n.userId === userId && n.kind === kind && n.postId === postId && at - n.at < 30_000 && (kind === 'expire' || kind === 'reactions' ? true : at - n.at < 8_000),
  )
  if (kind === 'expire') {
    const had = ether.notices.some((n) => n.userId === userId && n.kind === 'expire' && n.postId === postId)
    if (had) return null
  }
  if (dup && kind !== 'expire') return null
  const n: EtherNotice = { id: newId(at), userId, kind, text, postId, at, read: false, dm: false }
  ether.notices = [...(ether.notices ?? []), n].slice(-400)
  save()
  scheduleDm(userId, at)
  return n
}

export function noticesFor(userId: number) {
  return (ether.notices ?? []).filter((n) => n.userId === userId).sort((a, b) => b.at - a.at).slice(0, 50)
}

export function unreadCount(userId: number) {
  return (ether.notices ?? []).filter((n) => n.userId === userId && !n.read).length
}

export function markNoticesRead(userId: number) {
  let changed = false
  for (const n of ether.notices ?? []) {
    if (n.userId === userId && !n.read) {
      n.read = true
      changed = true
    }
  }
  if (changed) save()
}

export function scheduleDm(userId: number, at = noticeHooks.now()) {
  if (TEST()) return
  const prev = waiters.get(userId)
  if (prev) clearTimeout(prev)
  const since = at - (lastSent.get(userId) ?? 0)
  const delay = Math.max(DM_DEBOUNCE_MS, DM_GAP_MS - since)
  const t = setTimeout(() => {
    void flushDm(userId)
  }, delay)
  waiters.set(userId, t)
}

export async function flushDm(userId: number) {
  waiters.delete(userId)
  const pending = (ether.notices ?? []).filter((n) => n.userId === userId && !n.dm)
  if (!pending.length) return
  const lines = pending.map((n) => `• ${n.text}`)
  const text = pending.length === 1 ? pending[0]!.text : `Рестайм:\n${lines.join('\n')}`
  await notifyHooks.send(userId, text, true)
  for (const n of pending) n.dm = true
  lastSent.set(userId, noticeHooks.now())
  save()
}

/** Для тестов: сбросить таймеры пачки. */
export function resetNoticeQueue() {
  for (const t of waiters.values()) clearTimeout(t)
  waiters.clear()
  lastSent.clear()
}
