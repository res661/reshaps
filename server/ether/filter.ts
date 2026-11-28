/** Простой фильтр слов. Без сторонних списков, коротко и явно. */
const WORDS = [
  'бля',
  'блядь',
  'сука',
  'хуй',
  'хуя',
  'хуе',
  'пизд',
  'ебан',
  'ебат',
  'ёбан',
  'fuck',
  'shit',
  'nigger',
  'nigga',
  'cunt',
]

export function blockedText(text: string): boolean {
  const raw = text.toLowerCase().replace(/ё/g, 'е')
  const compact = raw.replace(/[\s_\-\.]+/g, '')
  return WORDS.some((w) => raw.includes(w) || compact.includes(w.replace(/ё/g, 'е')))
}
