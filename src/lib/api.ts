import { getInitData } from './telegram.ts'

export type ReviewCat = { id: string; name: string; emoji: string; rating: number; count: number; link?: string }

export type PublicReviews = {
  id: number
  own: boolean
  name: string
  category: { id: string; name: string; emoji: string } | null
  categories: ReviewCat[]
  rating: number
  count: number
  link: string
  dist?: number[]
  reviews: Array<{ id: string; stars: number; service: string; comment: string | null; author: string; createdAt: number }>
}

/** Счётчик нажатий: только название функции, без данных */
export function track(f: string) {
  void fetch('/api/tap', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `tma ${getInitData()}` },
    body: JSON.stringify({ f }),
  }).catch(() => {})
}

export type AppState = {
  bot: string
  me: { id: number; name: string }
  categories: ReviewCat[]
  reviewSummary: { rating: number; count: number }
  reviewsLink: string
  reminders: Array<{ id: string; contactName: string; contactUsername?: string; text: string; dueAt: number }>
  notes: Note[]
  created?: string
}

export type Note = { id: string; text: string; tag: string; from?: string; createdAt: number }

export class ApiError extends Error {
  status: number
  constructor(status: number) {
    super(`api ${status}`)
    this.status = status
  }
}

export async function api<T = AppState>(path: string, body?: unknown, method?: 'GET' | 'POST' | 'DELETE'): Promise<T> {
  const res = await fetch(path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: { 'content-type': 'application/json', authorization: `tma ${getInitData()}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw new ApiError(res.status)
  return (await res.json()) as T
}

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

export function fmtWhen(ts: number): string {
  const d = new Date(ts)
  const now = new Date()
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (d.toDateString() === now.toDateString()) return hm
  const tm = new Date(now.getTime() + 86_400_000)
  if (d.toDateString() === tm.toDateString()) return `завтра ${hm}`
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${hm}`
}

export function fmtAgo(ts: number): string {
  const min = Math.max(1, Math.round((Date.now() - ts) / 60_000))
  if (min < 60) return `${min} мин`
  const h = Math.round(min / 60)
  if (h < 48) return `${h} ч`
  return `${Math.round(h / 24)} дн`
}
