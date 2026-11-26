// Разбор времени для команд «.2ч», «.30м», «.завтра 10:00» и сроков «до пт», «через 3 дня».
// Всё в локальном времени компьютера, где запущен сервер.

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

const WEEKDAYS: Array<[RegExp, number]> = [
  [/^(пн|понед\S*)$/, 1],
  [/^(вт|вторн\S*)$/, 2],
  [/^(ср|сред\S*|среду)$/, 3],
  [/^(чт|четв\S*)$/, 4],
  [/^(пт|пятн\S*)$/, 5],
  [/^(сб|субб\S*)$/, 6],
  [/^(вс|воскр\S*)$/, 0],
]

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const WD_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']

function atTime(base: Date, h: number, m: number): Date {
  const d = new Date(base)
  d.setHours(h, m, 0, 0)
  return d
}

function parseClock(s: string): [number, number] | null {
  const m = s.match(/^(\d{1,2})(?:[:.](\d{2}))?$/)
  if (!m) return null
  const h = Number(m[1])
  const mm = m[2] ? Number(m[2]) : 0
  if (h > 23 || mm > 59) return null
  return [h, mm]
}

/** Относительный или абсолютный момент. Возвращает timestamp или null. */
export function parseWhen(input: string, now = Date.now()): number | null {
  const s = input.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ')
  if (!s) return null
  const base = new Date(now)

  // 30м, 30 мин, 2ч, 1.5ч, 3д, 1 нед
  let m = s.match(/^(?:через )?(\d+(?:[.,]\d+)?) ?(м|мин\S*|ч|час\S*|д|дн\S*|день|нед\S*)$/)
  if (m) {
    const n = Number(m[1].replace(',', '.'))
    const u = m[2]
    const mult = u.startsWith('м') ? MIN : u.startsWith('ч') ? HOUR : u.startsWith('н') ? 7 * DAY : DAY
    return now + Math.round(n * mult)
  }
  if (/^(через )?час$/.test(s)) return now + HOUR
  if (/^(через )?полчаса$/.test(s)) return now + 30 * MIN

  // [сегодня|завтра|послезавтра|день недели|дата] [в] [время|утром|вечером]
  let day: Date | null = null
  let rest = s
  const first = s.split(' ')[0]
  if (first === 'сегодня') day = base
  else if (first === 'завтра') day = new Date(now + DAY)
  else if (first === 'послезавтра') day = new Date(now + 2 * DAY)
  else {
    const wd = WEEKDAYS.find(([re]) => re.test(first))
    if (wd) {
      const diff = (wd[1] - base.getDay() + 7) % 7 || 7
      day = new Date(now + diff * DAY)
    }
    const dm = first.match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?$/)
    if (!day && dm && !first.includes(':')) {
      const yearRaw = dm[3] ? Number(dm[3]) : base.getFullYear()
      const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw
      const d = new Date(year, Number(dm[2]) - 1, Number(dm[1]), 12, 0, 0, 0)
      if (!dm[3] && d.getTime() < now - DAY) d.setFullYear(year + 1)
      if (!Number.isNaN(d.getTime())) day = d
    }
  }
  if (day) rest = s.split(' ').slice(1).join(' ')
  rest = rest.replace(/^в /, '').trim()

  let clock: [number, number] | null = null
  if (!rest) clock = null
  else if (/^утр/.test(rest)) clock = [9, 0]
  else if (/^(днем|днём|обед)/.test(rest)) clock = [13, 0]
  else if (/^веч/.test(rest)) clock = [19, 0]
  else if (/^ноч/.test(rest)) clock = [23, 0]
  else {
    clock = parseClock(rest)
    if (!clock) return null
  }

  if (day) {
    const [h, mm] = clock ?? [10, 0]
    return atTime(day, h, mm).getTime()
  }
  if (clock) {
    let t = atTime(base, clock[0], clock[1]).getTime()
    if (t <= now) t += DAY
    return t
  }
  if (s === 'вечером') return atTime(base, 19, 0).getTime()
  return null
}

/** Команда вида «.2ч». Возвращает момент или null, если это не команда. */
export function parseReminderCommand(text: string, now = Date.now()): number | null {
  const t = text.trim()
  if (!t.startsWith('.') || t.length < 2 || t.length > 40) return null
  return parseWhen(t.slice(1), now)
}

/** Срок в тексте договорённости: «500 грн до пт», «верну книгу через 3 дня». */
export function extractDeadline(text: string, now = Date.now()): { deadline?: number; label?: string; rest: string } {
  const words = text.trim().split(/\s+/)
  for (let i = 0; i < words.length; i++) {
    const w = words[i].toLowerCase()
    if (w !== 'до' && w !== 'через' && w !== 'к') continue
    for (let len = Math.min(3, words.length - i - 1); len >= 1; len--) {
      const phrase = words.slice(i + 1, i + 1 + len).join(' ')
      const probe = w === 'через' ? `через ${phrase}` : phrase
      let when = parseWhen(probe, now)
      if (when === null) continue
      // «до пятницы» без времени — конец дня
      if (w !== 'через' && !/\d:\d|утр|веч|днем|ноч/.test(phrase) && !/^\d+ ?(м|ч)/.test(phrase)) {
        const d = new Date(when)
        d.setHours(20, 0, 0, 0)
        when = d.getTime()
      }
      const rest = [...words.slice(0, i), ...words.slice(i + 1 + len)].join(' ')
      return { deadline: when, label: formatWhen(when, now), rest }
    }
  }
  return { rest: text.trim() }
}

export function formatWhen(ts: number, now = Date.now()): string {
  const d = new Date(ts)
  const n = new Date(now)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const sameDay = d.toDateString() === n.toDateString()
  const tomorrow = d.toDateString() === new Date(now + DAY).toDateString()
  if (sameDay) return `сегодня в ${hh}:${mm}`
  if (tomorrow) return `завтра в ${hh}:${mm}`
  return `${WD_SHORT[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} в ${hh}:${mm}`
}

export function formatAgo(ms: number): string {
  const min = Math.max(1, Math.round(ms / MIN))
  if (min < 60) return `${min} мин`
  const h = Math.round(min / 60)
  if (h < 48) return `${h} ч`
  return `${Math.round(h / 24)} дн`
}

const PRICE_RE = /(\d[\d\s]*(?:[.,]\d+)?\s?(?:грн|₴|uah|\$|usd|€|eur|руб|₽|zł|pln|тыс|к)(?!\p{L})\.?|[$€]\s?\d[\d\s]*)/iu

/** Заказ: «Логотип до пт 3000 грн» → название, цена текстом, срок. */
export function parseOrder(text: string, now = Date.now()) {
  let rest = text.trim()
  let price: string | undefined
  const pm = rest.match(PRICE_RE)
  if (pm) {
    price = pm[0].trim()
    rest = rest.replace(pm[0], ' ').replace(/\s+/g, ' ').trim()
  }
  const dl = extractDeadline(rest, now)
  const title = dl.rest.replace(/^[,.\-–\s]+|[,.\-–\s]+$/g, '').replace(/\s*,\s*,/g, ',')
  return { title, price, deadline: dl.deadline, deadlineLabel: dl.label }
}

/** «2ч купить билеты», «через 30 мин позвонить», «завтра 10:00 оплатить», «купить хлеб в 18:00» */
export function parseInlineReminder(input: string, now = Date.now()): { when: number; text: string } | null {
  const words = input.trim().split(/\s+/).filter(Boolean)
  if (!words.length) return null
  const start = words[0].toLowerCase() === 'через' ? 1 : 0
  for (let len = Math.min(3, words.length - start); len >= 1; len--) {
    const phrase = words.slice(start, start + len).join(' ').replace(/^\./, '')
    const when = parseWhen(start ? `через ${phrase}` : phrase, now)
    if (when !== null && when > now) return { when, text: words.slice(start + len).join(' ') }
  }
  // время в конце: «… в 18:00», «… через 2ч», «… завтра»
  for (let len = Math.min(3, words.length); len >= 1; len--) {
    let tail = words.slice(words.length - len)
    let cut = len
    const prev = words[words.length - len - 1]?.toLowerCase()
    if (prev === 'через') {
      tail = ['через', ...tail]
      cut++
    } else if (prev === 'в') cut++
    const when = parseWhen(tail.join(' '), now)
    if (when !== null && when > now) return { when, text: words.slice(0, words.length - cut).join(' ') }
  }
  return null
}

/** «Ремонт: обои; плитка; свет» → название и пункты */
export function parseProject(input: string): { title: string; items: string[] } {
  const raw = input.trim()
  const colon = raw.indexOf(':')
  const title = (colon >= 0 ? raw.slice(0, colon) : raw.split(/[;\n]/)[0]).trim()
  const rest = colon >= 0 ? raw.slice(colon + 1) : raw.split(/[;\n]/).slice(1).join(';')
  const items = rest
    .split(/[;\n]|,\s(?=\S)/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 12)
  return { title: title.slice(0, 60), items }
}

const TIME_MARKER =
  /(\d+(?:[.,]\d+)?\s?(?:м|мин|ч|час|д|дн|день|нед)|\d{1,2}[:.]\d{2}|полчаса|час|сегодня|завтра|послезавтра|утр|днем|днём|веч|ноч|через|(?:^|\s)в\s*\d|(?:^|\s)(?:пн|вт|ср|чт|пт|сб|вс)(?:\s|$)|понедел|вторник|сред[уа]|четверг|пятниц|суббот|воскрес)/iu

/** Время прямо в тексте: «купить хлеб через 2ч», «завтра в 9 позвонить». Только явные указания времени */
export function parseNatural(input: string, now = Date.now()): { when: number; text: string } | null {
  const clean = input.trim()
  if (!clean || clean.length > 500) return null
  const r = parseInlineReminder(clean, now)
  if (!r || !r.text.trim()) return null
  const words = clean.split(/\s+/)
  const restWords = r.text.trim().split(/\s+/)
  const removed = words.slice(0, words.length - restWords.length).join(' ') || words.slice(restWords.length).join(' ')
  const phrase = clean.startsWith(r.text.trim()) ? words.slice(restWords.length).join(' ') : removed
  if (!TIME_MARKER.test(phrase)) return null
  if (r.when - now > 400 * 24 * 3600_000) return null
  return { when: r.when, text: r.text.trim() }
}
