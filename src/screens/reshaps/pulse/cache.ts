/** Мгновенный первый кадр: последняя лента и выборы пользователя лежат в localStorage. Без событий — их приносит живой запрос. */
import type { EtherState, FeedSort } from '../../../lib/etherApi.ts'
import { getTelegram } from '../../../lib/telegram.ts'

const DAY = 24 * 3600_000

function uid() {
  return getTelegram()?.initDataUnsafe?.user?.id ?? 0
}

function safeGet(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? JSON.parse(raw) : undefined
  } catch {
    return undefined
  }
}

function safeSet(key: string, value: unknown) {
  try {
    if (value === undefined) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* приватный режим / квота */
  }
}

export function readFeedCache(sort: FeedSort): EtherState | null {
  const id = uid()
  if (!id) return null
  const v = safeGet(`reshaps:feed:${id}:${sort}`) as { at: number; state: EtherState } | undefined
  if (!v || Date.now() - v.at > DAY) return null
  const now = Date.now()
  return { ...v.state, posts: v.state.posts.filter((p) => p.expiresAt > now), events: [] }
}

export function writeFeedCache(sort: FeedSort, state: EtherState) {
  const id = uid()
  if (!id) return
  safeSet(`reshaps:feed:${id}:${sort}`, { at: Date.now(), state: { ...state, posts: state.posts.slice(0, 20), events: [] } })
}

export function readPref(name: string): unknown {
  return safeGet(`reshaps:pref:${name}`)
}

export function writePref(name: string, value: unknown) {
  safeSet(`reshaps:pref:${name}`, value)
}
