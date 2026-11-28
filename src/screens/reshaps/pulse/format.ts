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
