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
