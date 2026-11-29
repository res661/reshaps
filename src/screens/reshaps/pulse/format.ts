/** Компактная подпись оставшегося времени: «5ч 51м», в одну строку. */
export function leftLabel(ms: number) {
  if (ms <= 0) return 'исчезает'
  const sec = Math.max(0, Math.floor(ms / 1000))
  if (sec < 60) return `${sec}с`
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min}м`
  const h = Math.floor(min / 60)
  const rm = min % 60
  return rm ? `${h}ч ${rm}м` : `${h}ч`
}

/** Компактный счётчик для ряда действий, чтобы ряд не разъезжался: 1.2K, 15K, 1.2M. */
export function compactCount(n: number) {
  const v = Math.floor(Math.abs(Number(n) || 0))
  if (v < 1000) return String(v)
  if (v < 10_000) {
    const s = (v / 1000).toFixed(1).replace(/\.0$/, '')
    return `${s}K`
  }
  if (v < 1_000_000) return `${Math.round(v / 1000)}K`
  if (v < 10_000_000) {
    const s = (v / 1_000_000).toFixed(1).replace(/\.0$/, '')
    return `${s}M`
  }
  return `${Math.round(v / 1_000_000)}M`
}

/** Лидеры реакций для компактной таблетки: 2–3 эмодзи и сумма. */
export function topReactions(
  reactions: Array<{ emoji: string; count: number }>,
  limit = 3,
): { emojis: string[]; total: number } {
  const list = Array.isArray(reactions) ? reactions : []
  const total = list.reduce((n, r) => n + Math.max(0, Math.floor(Number(r.count) || 0)), 0)
  const emojis = [...list]
    .filter((r) => (r.count || 0) > 0 && r.emoji)
    .sort((a, b) => b.count - a.count)
    .slice(0, Math.max(0, limit))
    .map((r) => r.emoji)
  return { emojis, total }
}

/** Свободные негативные реакции на анонимных (и личных) постах. */
export const NEGATIVE_REACTIONS = ['👎', '🤡', '💩'] as const

export function isNegativeReaction(emoji: string) {
  return (NEGATIVE_REACTIONS as readonly string[]).includes(emoji)
}

/** Делит реакции на плюс и минус, чтобы негатив был виден отдельно. */
export function splitReactions<T extends { emoji: string; count: number }>(reactions: T[]) {
  const list = Array.isArray(reactions) ? reactions : []
  return {
    positive: list.filter((r) => !isNegativeReaction(r.emoji)),
    negative: list.filter((r) => isNegativeReaction(r.emoji)),
  }
}

/** Оттенок полоски жизни: синий → янтарный (меньше 15 мин) → красный (меньше 5 мин). */
export function lifeTint(leftMs: number): 'blue' | 'amber' | 'red' {
  if (leftMs < 5 * 60_000) return 'red'
  if (leftMs < 15 * 60_000) return 'amber'
  return 'blue'
}

type ReactionLike = { emoji: string; count: number; mine: boolean; paid: boolean; stars: number }

/** Мгновенный ответ на тап, как сервер: одна свободная реакция на человека; тот же эмодзи — снять. */
export function optimisticReact<T extends ReactionLike>(list: T[], emoji: string): T[] {
  const prev = list.find((r) => r.mine && !r.paid)?.emoji
  let out = list.map((r) => (r.mine && !r.paid ? { ...r, mine: false, count: Math.max(0, r.count - 1) } : r))
  if (prev !== emoji) {
    if (out.some((r) => r.emoji === emoji && !r.paid)) {
      out = out.map((r) => (r.emoji === emoji && !r.paid ? { ...r, mine: true, count: r.count + 1 } : r))
    } else {
      out = [...out, { emoji, count: 1, mine: true, paid: false, stars: 0 } as T]
    }
  }
  return out
}

/** Свайп карточки: вправо — ❤️, влево — продлить. Срабатывает после 72px и только если жест горизонтальный. */
export const SWIPE_TRIGGER = 72
export function swipeAction(dx: number, dy: number): 'react' | 'extend' | null {
  if (Math.abs(dx) < SWIPE_TRIGGER || Math.abs(dx) < Math.abs(dy) * 1.5) return null
  return dx > 0 ? 'react' : 'extend'
}

/** Последний выбор пользователя: срок жизни, автор, сумма продления. Невалидное — к умолчанию. */
export function pickDefault<T>(saved: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(saved as T) ? (saved as T) : fallback
}

/** Где показать островок реакций: над пилюлей, по центру; у краёв прижимаем внутрь, сверху не влез — под пилюлей. */
export function islandPlacement(
  anchor: { left: number; top: number; width: number; height: number },
  view: { width: number; height: number },
  size: { width: number; height: number },
  gap = 8,
  margin = 8,
) {
  const w = Math.min(size.width, view.width - margin * 2)
  const cx = anchor.left + anchor.width / 2
  const left = Math.round(Math.max(margin, Math.min(view.width - margin - w, cx - w / 2)))
  const above = anchor.top - gap - size.height
  const below = above < margin
  const top = Math.round(below ? anchor.top + anchor.height + gap : above)
  const originX = Math.round(Math.max(14, Math.min(w - 14, cx - left)))
  return { left, top, width: w, below, originX }
}

/** Из start_param (p_<id>) или ?post=<id> достаём id поста («:» в ссылке заменено на «_»). */
export function deepPostId(start: string | null | undefined, query: string | null | undefined) {
  const raw = start?.startsWith('p_') ? start.slice(2) : query || ''
  if (!/^[A-Za-z0-9_:-]{4,64}$/.test(raw)) return null
  return raw.replace(/_/g, ':')
}

/** Фото в карточке: рамка 4:5…1.91:1. Внутри — cover без обрезки; за пределами — contain поверх размытой копии. */
export const MEDIA_MIN = 0.8
export const MEDIA_MAX = 1.91
export function mediaBox(ratio: number | undefined) {
  const r = ratio && Number.isFinite(ratio) && ratio > 0 ? ratio : 4 / 3
  const box = Math.min(MEDIA_MAX, Math.max(MEDIA_MIN, r))
  return { box, fit: Math.abs(box - r) < 0.01 ? ('cover' as const) : ('contain' as const) }
}

/** Меню «…» — островок под кнопкой (как контекстное меню Telegram), прижат к её правому краю; не влезает — над ней. */
export function menuPlacement(
  anchor: { left: number; top: number; width: number; height: number },
  view: { width: number; height: number },
  size: { width: number; height: number },
  insetTop = 0,
  insetBottom = 0,
  gap = 6,
  margin = 8,
) {
  const w = Math.min(size.width, view.width - margin * 2)
  const right = anchor.left + anchor.width
  const left = Math.round(Math.max(margin, Math.min(view.width - margin - w, right - w)))
  const belowTop = anchor.top + anchor.height + gap
  const fitsBelow = belowTop + size.height <= view.height - margin - insetBottom
  const aboveTop = anchor.top - gap - size.height
  const below = fitsBelow || aboveTop < margin + insetTop
  const top = Math.round(below ? Math.min(belowTop, Math.max(margin + insetTop, view.height - margin - insetBottom - size.height)) : aboveTop)
  const originX = Math.round(Math.max(14, Math.min(w - 14, right - anchor.width / 2 - left)))
  return { left, top, width: w, below, originX }
}
