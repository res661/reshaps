// Режим «макет дизайна»: приложение работает на статичных демо-данных, ничего не пишет на сервер и не шлёт в чаты.
// Полная версия: собрать с VITE_FULL=1 (и запустить сервер с RESHAPS_FULL=1).
import data from '../demo/data.json'

export const DEMO = import.meta.env.VITE_FULL !== '1'

/* eslint-disable @typescript-eslint/no-explicit-any */
const D = data as any

let toastTimer: ReturnType<typeof setTimeout> | undefined
export function demoNotice(text = 'Это макет — действия отключены') {
  if (typeof document === 'undefined') return
  let el = document.getElementById('demo-notice')
  if (!el) {
    el = document.createElement('div')
    el.id = 'demo-notice'
    el.style.cssText =
      'position:fixed;left:50%;bottom:calc(24px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:9999;padding:10px 16px;border-radius:14px;background:rgba(44,44,46,.96);color:#fff;font:600 14px/1.3 -apple-system,system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.4);white-space:nowrap;transition:opacity .2s'
    document.body.appendChild(el)
  }
  el.textContent = `🎨 ${text}`
  el.style.opacity = '1'
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => el && (el.style.opacity = '0'), 1800)
}

const firstOfKind = (kind: string) => Object.values<any>(D.cards).find((c) => c.kind === kind) ?? Object.values<any>(D.cards)[0]

/** Ответ «сервера» из демо-данных. undefined → 404 */
export async function demoApi(path: string, body?: any, method?: string): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 120))
  const write = body !== undefined || (method && method !== 'GET')
  if (write && path !== '/api/cards/preview') demoNotice()
  if (path === '/api/state') return D.state
  if (path === '/api/mydata') return { profile: D.state.me, reminders: D.state.reminders, notes: D.state.notes, reviews: [], reviewsGiven: [], requests: [], pending: [], user: D.state.me }
  if (path === '/api/cards/preview') return { image: D.previews[body?.kind] ?? null }
  if (path === '/api/cards') return write ? firstOfKind(body?.kind) : { cards: D.state.cards }
  let m = path.match(/^\/api\/cards\/(\w+)$/)
  if (m) {
    const c = D.cards[m[1]]
    if (!c) return undefined
    if (body?.action === 'prepare') return { prepared: null, query: '' }
    if (body?.action === 'link') return { url: c.link, text: c.shareText, mode: 'main' }
    return write ? { ...c, toast: null } : c
  }
  if (path === '/api/spaces') return write ? Object.values<any>(D.spaces)[0] : { spaces: D.state.spaces }
  m = path.match(/^\/api\/spaces\/(\w+)$/)
  if (m) return D.spaces[m[1]]
  m = path.match(/^\/api\/reviews\/(\d+)(?:\/(\w+))?$/)
  if (m) return D.reviews[m[2] ? `${m[1]}/${m[2]}` : m[1]] ?? D.reviews['1']
  if (path.startsWith('/api/rate/')) return undefined
  // остальные действия (напоминания, заметки, категории, настройки) — ничего не меняем
  return D.state
}
