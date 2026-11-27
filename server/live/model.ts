/**
 * Живые карточки «второго слоя Telegram»: настроил в приложении → «Отправить в чат» →
 * карточка с кнопками в любом чате, обновляется у всех по inline_message_id.
 * Здесь — чистая логика (без сети): создание, нажатия кнопок, текст, кнопки, вид картинки.
 */
import type { CardKind, LiveCard, Member, Question } from '../db.ts'
import { esc } from '../tg.ts'
import type { CardView } from '../cards/render.ts'
import { DEFAULT_TZ, checkIn, dayKey, fmtLeft, rollover, streakState, validTz } from './streak.ts'
import { THEMES, plural } from '../cards/render.ts'

export const KIND_LABEL: Record<CardKind, string> = {
  list: 'Список',
  spy: 'Шпион',
  quiz: 'Викторина',
  poll: 'Опрос дня',
  test: 'Тест',
  mood: 'Настроение',
  streak: 'Стрик',
}

export const KIND_DEFAULTS: Record<CardKind, { emoji: string; title: string; theme: string }> = {
  list: { emoji: '✅', title: 'Список дел', theme: 'green' },
  spy: { emoji: '🕵️', title: 'Шпион', theme: 'purple' },
  quiz: { emoji: '🧠', title: 'Викторина', theme: 'orange' },
  poll: { emoji: '📊', title: 'Опрос дня', theme: 'pink' },
  test: { emoji: '💞', title: 'Насколько хорошо ты меня знаешь?', theme: 'pink' },
  mood: { emoji: '🌈', title: 'Наше настроение', theme: 'blue' },
  streak: { emoji: '🔥', title: 'Наш стрик', theme: 'orange' },
}

export const SPY_LOCATIONS = [
  'Аэропорт', 'Больница', 'Пляж', 'Казино', 'Школа', 'Подводная лодка', 'Космическая станция', 'Ресторан',
  'Банк', 'Поезд', 'Цирк', 'Отель', 'Кинотеатр', 'Полицейский участок', 'Пиратский корабль', 'Спортзал',
  'Супермаркет', 'Офис', 'Свадьба', 'Зоопарк', 'Музей', 'Ночной клуб', 'Университет', 'Стройка',
]

export const POLL_BANK = [
  'Кто из нас первым станет миллионером?',
  'Кому можно доверить любую тайну?',
  'Кто опоздает даже на собственную свадьбу?',
  'Кто выживет в зомби-апокалипсисе?',
  'Кто чаще всех залипает в телефон?',
  'Кто лучше всех готовит?',
  'Кто первым уедет жить в другую страну?',
  'Кто самый щедрый?',
  'Кто станет знаменитым?',
  'С кем лучше всего в путешествии?',
  'Кто лучше всех даёт советы?',
  'Кто громче всех смеётся?',
  'Кто дольше всех отвечает на сообщения?',
  'Кто первым женится или выйдет замуж?',
  'Кто самый азартный?',
  'Кто может уговорить кого угодно?',
  'Кто тайно романтик?',
  'Кто съест последний кусок пиццы?',
  'Кто проспит будильник завтра?',
  'Кто лучше всех танцует?',
]

export const MOOD_PRESETS = [
  { emoji: '⚡', text: 'Заряжен на 90%' },
  { emoji: '🤗', text: 'Хочу обниматься' },
  { emoji: '🔥', text: 'Завал по работе' },
  { emoji: '🚇', text: 'Еду в метро' },
  { emoji: '😴', text: 'Сплю' },
  { emoji: '🎮', text: 'Свободен' },
]

export const LIMITS = { items: 12, questions: 10, options: 4, members: 30, pollOptions: 10, presets: 9 }

const clean = (s: unknown, max: number) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)

export type CardInput = {
  kind: CardKind
  title?: string
  emoji?: string
  theme?: string
  items?: string[]
  questions?: Question[]
  question?: string
  pollMode?: 'members' | 'names'
  options?: string[]
  bank?: boolean
  presets?: Array<{ emoji: string; text: string }>
  tz?: string
}

export function cleanQuestions(list: unknown, withCorrect: boolean): Question[] {
  if (!Array.isArray(list)) return []
  return list
    .map((x: any) => {
      const options = (Array.isArray(x?.options) ? x.options : []).map((o: unknown) => clean(o, 40)).filter(Boolean).slice(0, LIMITS.options)
      const q = clean(x?.q, 140)
      const c = Number(x?.correct)
      const correct = withCorrect && Number.isInteger(c) && c >= 0 && c < options.length ? c : withCorrect ? 0 : undefined
      return { q, options, ...(correct !== undefined ? { correct } : {}) }
    })
    .filter((x) => x.q && x.options.length >= 2)
    .slice(0, LIMITS.questions)
}

/** Собрать карточку из того, что прислало приложение. Ошибка — строкой */
export function buildCard(input: CardInput, owner: Member, id: string, now = Date.now()): LiveCard | string {
  const kind = input.kind
  if (!KIND_LABEL[kind]) return 'Неизвестный тип'
  const d = KIND_DEFAULTS[kind]
  const card: LiveCard = {
    id,
    kind,
    ownerId: owner.id,
    ownerName: owner.name,
    title: clean(input.title, 80) || d.title,
    emoji: clean(input.emoji, 8) || d.emoji,
    theme: THEMES[input.theme ?? ''] ? (input.theme as string) : d.theme,
    inline: [],
    createdAt: now,
    updatedAt: now,
    members: [],
  }
  if (kind === 'streak') {
    card.tz = validTz(input.tz) ?? DEFAULT_TZ
    card.startDay = dayKey(now, card.tz)
    // автор сразу в стрике
    card.members = [{ id: owner.id, name: owner.name }]
    card.joined = { [owner.id]: card.startDay }
    card.checkins = {}
    card.frozen = {}
    card.best = 0
  }
  return applyConfig(card, input)
}

/** Применить настройки (создание и правка из приложения) */
export function applyConfig(card: LiveCard, input: Partial<CardInput>): LiveCard | string {
  if (input.title !== undefined) card.title = clean(input.title, 80) || KIND_DEFAULTS[card.kind].title
  if (input.emoji !== undefined) card.emoji = clean(input.emoji, 8) || KIND_DEFAULTS[card.kind].emoji
  if (input.theme && THEMES[input.theme]) card.theme = input.theme
  switch (card.kind) {
    case 'list': {
      if (input.items) {
        const old = card.items ?? []
        card.items = input.items
          .map((t) => clean(t, 60))
          .filter(Boolean)
          .slice(0, LIMITS.items)
          .map((text) => old.find((o) => o.text === text) ?? { text })
      }
      if (!card.items?.length) return 'Добавь хотя бы один пункт'
      break
    }
    case 'spy':
      card.phase ??= 'lobby'
      card.round ??= 0
      break
    case 'quiz': {
      if (input.questions) card.questions = cleanQuestions(input.questions, true)
      if (!card.questions?.length) return 'Добавь хотя бы один вопрос с двумя вариантами'
      card.phase ??= 'lobby'
      card.qIndex ??= 0
      card.answers ??= {}
      break
    }
    case 'test': {
      if (input.questions) card.questions = cleanQuestions(input.questions, true)
      if (!card.questions?.length) return 'Ответь хотя бы на один вопрос'
      card.answers ??= {}
      break
    }
    case 'poll': {
      if (input.bank !== undefined) card.bank = !!input.bank
      if (input.question !== undefined) card.question = clean(input.question, 140)
      if (!card.question) card.question = POLL_BANK[Math.floor(Math.random() * POLL_BANK.length)]
      if (input.pollMode) card.pollMode = input.pollMode === 'names' ? 'names' : 'members'
      card.pollMode ??= 'members'
      if (input.options) card.options = input.options.map((o) => clean(o, 32)).filter(Boolean).slice(0, LIMITS.pollOptions)
      if (card.pollMode === 'names' && (card.options?.length ?? 0) < 2) return 'Впиши хотя бы два имени'
      card.votes ??= {}
      break
    }
    case 'streak':
      break
    case 'mood': {
      if (input.presets) {
        const p = input.presets
          .map((x) => ({ emoji: clean(x?.emoji, 8) || '•', text: clean(x?.text, 28) }))
          .filter((x) => x.text)
          .slice(0, LIMITS.presets)
        card.presets = p
      }
      if (!card.presets?.length) card.presets = MOOD_PRESETS.slice()
      card.moods ??= {}
      break
    }
  }
  return card
}

// ---------- нажатия ----------

export type Result = { changed: boolean; toast?: string; alert?: boolean; url?: string }
const ok = (toast?: string, alert = false): Result => ({ changed: true, toast, alert })
const no = (toast: string, alert = false): Result => ({ changed: false, toast, alert })

function join(card: LiveCard, u: Member): boolean {
  const m = card.members.find((x) => x.id === u.id)
  if (m) {
    m.name = u.name
    return false
  }
  if (card.members.length >= LIMITS.members) return false
  card.members.push({ id: u.id, name: u.name })
  return true
}

const isHost = (card: LiveCard, u: Member) => card.ownerId === u.id
const first = (name: string) => name.split(' ')[0]

function shuffle<T>(a: T[], rnd = Math.random): T[] {
  const b = a.slice()
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[b[i], b[j]] = [b[j], b[i]]
  }
  return b
}

export function spyRole(card: LiveCard, userId: number): string | null {
  if (card.kind !== 'spy' || !card.phase || card.phase === 'lobby') return null
  if (!card.members.some((m) => m.id === userId)) return null
  if (card.spyId === userId) return '🕵️ Ты — ШПИОН!\n\nЛокацию ты не знаешь. Слушай вопросы, не выдай себя и попробуй угадать место.'
  return `📍 Локация: ${card.location}\n\nСреди вас есть шпион — он не знает, где вы. Задавай вопросы и вычисли его.`
}

export function quizScores(card: LiveCard): Array<{ m: Member; score: number; answered: number }> {
  const qs = card.questions ?? []
  return card.members
    .map((m) => {
      const a = card.answers?.[m.id] ?? []
      let score = 0
      let answered = 0
      a.forEach((x, i) => {
        if (x >= 0) answered++
        if (x >= 0 && x === qs[i]?.correct && (card.kind === 'test' || i < (card.phase === 'end' ? qs.length : (card.qIndex ?? 0)))) score++
      })
      return { m, score, answered }
    })
    .filter((x) => card.kind !== 'test' || x.answered >= qs.length)
    .sort((a, b) => b.score - a.score)
}

function pollCounts(card: LiveCard): number[] {
  const n = pollOptions(card).length
  const counts = new Array(n).fill(0)
  for (const v of Object.values(card.votes ?? {})) if (v >= 0 && v < n) counts[v]++
  return counts
}

export function pollOptions(card: LiveCard): string[] {
  return card.pollMode === 'names' ? card.options ?? [] : card.members.map((m) => first(m.name))
}

/** Нажатие кнопки на карточке в чате */
export function press(card: LiveCard, u: Member, act: string, arg: number, now = Date.now(), rnd = Math.random): Result {
  if (card.closed && act !== 'r') return no('Карточка закрыта автором')
  const r = pressInner(card, u, act, arg, rnd)
  if (r.changed) card.updatedAt = now
  return r
}

function pressInner(card: LiveCard, u: Member, act: string, arg: number, rnd: () => number): Result {
  switch (card.kind) {
    case 'list': {
      const it = card.items?.[arg]
      if (!it) return no('Пункт уже удалили')
      if (act === 't') {
        if (it.by && it.by.id !== u.id) return no(`Уже взял(а) ${first(it.by.name)}`)
        join(card, u)
        if (it.by) {
          it.by = undefined
          return ok('Отпустил(а) пункт')
        }
        it.by = { id: u.id, name: u.name }
        return ok('🙋 Ты взял(а) пункт')
      }
      if (act === 'd') {
        join(card, u)
        it.done = !it.done
        if (it.done && !it.by) it.by = { id: u.id, name: u.name }
        return ok(it.done ? '✅ Готово!' : 'Вернул(а) в работу')
      }
      break
    }
    case 'spy': {
      if (act === 'j') {
        if (card.phase !== 'lobby' && card.phase !== 'end') return no('Игра уже идёт — подожди следующий раунд')
        const i = card.members.findIndex((m) => m.id === u.id)
        if (i >= 0) {
          card.members.splice(i, 1)
          return ok('Ты вышел(ла) из игры')
        }
        if (!join(card, u)) return no('Мест нет')
        return ok('🙋 Ты в игре!')
      }
      if (act === 's' || act === 'n') {
        if (!isHost(card, u)) return no(`Начать может ${first(card.ownerName)}`)
        if (card.members.length < 3) return no('Нужно хотя бы 3 игрока', true)
        card.phase = 'play'
        card.round = (card.round ?? 0) + 1
        card.location = SPY_LOCATIONS[Math.floor(rnd() * SPY_LOCATIONS.length)]
        card.spyId = shuffle(card.members, rnd)[0].id
        card.votes = {}
        return ok('Раунд начался! Нажмите «Моя роль»')
      }
      if (act === 'r') {
        const role = spyRole(card, u.id)
        return no(role ?? 'Ты не в игре — нажми «Играю» перед следующим раундом', true)
      }
      if (act === 'v') {
        if (!isHost(card, u)) return no(`Голосование запускает ${first(card.ownerName)}`)
        if (card.phase !== 'play') return no('Сейчас не время')
        card.phase = 'vote'
        return ok('Голосуем!')
      }
      if (act === 'x') {
        if (card.phase !== 'vote') return no('Голосование закрыто')
        if (!card.members.some((m) => m.id === u.id)) return no('Голосуют только игроки')
        const target = card.members[arg]
        if (!target) return no('Нет такого игрока')
        card.votes ??= {}
        card.votes[u.id] = target.id
        if (Object.keys(card.votes).length >= card.members.length) card.phase = 'end'
        return ok(`Голос за ${first(target.name)} принят 🤫`)
      }
      if (act === 'e') {
        if (!isHost(card, u)) return no(`Раскрыть может ${first(card.ownerName)}`)
        if (card.phase !== 'vote' && card.phase !== 'play') return no('Сейчас не время')
        card.phase = 'end'
        return ok('Раскрываем!')
      }
      break
    }
    case 'quiz': {
      const qs = card.questions ?? []
      if (act === 'j') {
        if (!join(card, u)) return no('Ты уже в игре')
        return ok('🙋 Ты в игре!')
      }
      if (act === 's') {
        if (!isHost(card, u)) return no(`Начать может ${first(card.ownerName)}`)
        if (card.phase !== 'lobby' && card.phase !== 'end') return no('Уже идёт')
        card.phase = 'play'
        card.qIndex = 0
        card.answers = {}
        return ok('Поехали!')
      }
      if (act === 'a') {
        if (card.phase !== 'play') return no('Ждём старта')
        const qi = card.qIndex ?? 0
        if (!qs[qi]?.options[arg]) return no('Нет такого ответа')
        join(card, u)
        card.answers ??= {}
        const a = (card.answers[u.id] ??= [])
        while (a.length < qs.length) a.push(-1)
        if (a[qi] >= 0) return no('Ответ уже принят — ждём следующий вопрос')
        a[qi] = arg
        return ok(`Ответ «${qs[qi].options[arg]}» принят 🤫`)
      }
      if (act === 'q') {
        if (!isHost(card, u)) return no(`Дальше переключает ${first(card.ownerName)}`)
        if (card.phase !== 'play') return no('Сейчас не время')
        if ((card.qIndex ?? 0) + 1 >= qs.length) card.phase = 'end'
        else card.qIndex = (card.qIndex ?? 0) + 1
        return ok(card.phase === 'end' ? 'Итоги!' : 'Следующий вопрос')
      }
      break
    }
    case 'poll': {
      if (act === 'j') {
        if (card.pollMode === 'names') return no('Варианты задал автор')
        const i = card.members.findIndex((m) => m.id === u.id)
        if (i >= 0) return no('Ты уже в вариантах')
        if (card.members.length >= LIMITS.pollOptions) return no('Вариантов уже 10')
        join(card, u)
        return ok('🙋 Ты в вариантах!')
      }
      if (act === 'x') {
        const opts = pollOptions(card)
        if (!opts[arg]) return no('Нет такого варианта')
        card.votes ??= {}
        if (card.votes[u.id] === arg) return no('Голос уже учтён')
        card.votes[u.id] = arg
        return ok(`Голос за ${opts[arg]} принят. Никто не узнает 🤫`)
      }
      if (act === 'q') {
        if (!isHost(card, u)) return no(`Вопрос меняет ${first(card.ownerName)}`)
        const left = POLL_BANK.filter((q) => q !== card.question)
        card.question = left[Math.floor(rnd() * left.length)]
        card.votes = {}
        card.phase = undefined
        return ok('Новый вопрос!')
      }
      if (act === 'e') {
        if (!isHost(card, u)) return no(`Итоги подводит ${first(card.ownerName)}`)
        card.phase = card.phase === 'end' ? undefined : 'end'
        return ok(card.phase === 'end' ? 'Итоги!' : 'Голосование снова открыто')
      }
      break
    }
    case 'test': {
      if (act === 'p') {
        if (u.id === card.ownerId) return no('Это твой тест 🙂 Отправь его друзьям', true)
        return { changed: false, url: `test` }
      }
      break
    }
    case 'streak': {
      if (act === 'c') {
        const r = checkIn(card, u)
        return r.ok ? ok(r.toast) : no(r.toast)
      }
      break
    }
    case 'mood': {
      if (act === 'm') {
        const p = card.presets?.[arg]
        if (!p) return no('Нет такого')
        join(card, u)
        card.moods ??= {}
        const cur = card.moods[u.id]
        if (cur && cur.emoji === p.emoji && cur.text === p.text) return no('Уже стоит')
        card.moods[u.id] = { emoji: p.emoji, text: p.text, at: Date.now() }
        return ok(`${p.emoji} ${p.text}`)
      }
      break
    }
  }
  return no('Кнопка устарела')
}

/** Ответ на вопрос теста (в чате с ботом) */
export function answerTest(card: LiveCard, u: Member, qi: number, oi: number): { done: boolean; next: number; error?: string } {
  const qs = card.questions ?? []
  if (u.id === card.ownerId) return { done: false, next: 0, error: 'Это твой тест' }
  if (!qs[qi]?.options[oi]) return { done: false, next: 0, error: 'Вопрос устарел' }
  card.answers ??= {}
  const a = (card.answers[u.id] ??= [])
  while (a.length < qs.length) a.push(-1)
  if (a.every((x) => x >= 0)) return { done: true, next: qs.length }
  if (a[qi] < 0) a[qi] = oi
  join(card, u)
  card.updatedAt = Date.now()
  const next = a.findIndex((x) => x < 0)
  return { done: next < 0, next: next < 0 ? qs.length : next }
}

/** Своё настроение (из приложения или текстом боту) */
export function setMood(card: LiveCard, u: Member, emoji: string, text: string) {
  join(card, u)
  card.moods ??= {}
  card.moods[u.id] = { emoji: clean(emoji, 8) || '💬', text: clean(text, 40), at: Date.now() }
  card.updatedAt = Date.now()
}

// ---------- вид ----------

export function ago(at: number, now = Date.now()) {
  const m = Math.max(0, Math.round((now - at) / 60000))
  if (m < 1) return 'только что'
  if (m < 60) return `${m} мин`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} ч`
  return `${Math.round(h / 24)} д`
}

const LETTERS = ['A', 'B', 'C', 'D']
const bar = (p: number, n = 8) => '▰'.repeat(Math.round(p * n)) + '▱'.repeat(n - Math.round(p * n))
const cb = (card: LiveCard, act: string, arg = 0) => `L:${act}:${card.id}:${arg}`
type Btn = Record<string, unknown>

export type Links = { bot: string; open?: (param: string) => string }

export function head(card: LiveCard) {
  return `${esc(card.emoji)} <b>${esc(card.title)}</b>`
}

export function renderText(card: LiveCard, now = Date.now()): string {
  const L: string[] = [head(card)]
  switch (card.kind) {
    case 'list': {
      const items = card.items ?? []
      const done = items.filter((i) => i.done).length
      L.push(`${bar(items.length ? done / items.length : 0)}  ${done}/${items.length} готово`, '')
      items.forEach((it, i) => {
        const who = it.by ? ` — ${esc(first(it.by.name))}` : ''
        if (it.done) L.push(`✅ <s>${esc(it.text)}</s>${who}`)
        else if (it.by) L.push(`🙋 ${esc(it.text)}${who}`)
        else L.push(`${i + 1}. ${esc(it.text)}`)
      })
      break
    }
    case 'spy': {
      const names = card.members.map((m) => esc(first(m.name))).join(', ') || '—'
      if (card.phase === 'lobby' || !card.phase) {
        L.push('Лобби · один из вас станет шпионом', '', `👥 Игроки (${card.members.length}): ${names}`, '', `Жмите «Играю». ${esc(first(card.ownerName))} начнёт, когда будет от 3 человек.`)
      } else if (card.phase === 'play') {
        L.push(`Раунд ${card.round} · ${card.members.length} ${plural(card.members.length, 'игрок', 'игрока', 'игроков')}`, '', '🤫 Нажми «Моя роль» — увидишь только ты.', 'По очереди задавайте вопросы про место и вычисляйте шпиона.', '', `👥 ${names}`)
      } else if (card.phase === 'vote') {
        const n = Object.keys(card.votes ?? {}).length
        L.push(`Раунд ${card.round} · голосуем: кто шпион?`, '', `🗳 Проголосовали ${n}/${card.members.length}`)
      } else {
        const spy = card.members.find((m) => m.id === card.spyId)
        const tally = spyTally(card)
        const top = tally[0]
        const caught = top && top.m.id === card.spyId && (tally[1]?.n ?? 0) < top.n
        L.push(`Раунд ${card.round} · итоги`, '', `🕵️ Шпион — <b>${esc(spy?.name ?? '?')}</b>`, `📍 Локация: <b>${esc(card.location ?? '?')}</b>`, '', caught ? '🎉 Мирные вычислили шпиона!' : '😈 Шпион ушёл незамеченным!')
        if (tally.length) L.push('', ...tally.map((t) => `${esc(first(t.m.name))} — ${t.n} ${plural(t.n, 'голос', 'голоса', 'голосов')}`))
      }
      break
    }
    case 'quiz': {
      const qs = card.questions ?? []
      if (card.phase === 'lobby' || !card.phase) {
        L.push(`${qs.length} ${plural(qs.length, 'вопрос', 'вопроса', 'вопросов')} · отвечай кнопками`, '', `👥 Играют: ${card.members.map((m) => esc(first(m.name))).join(', ') || 'пока никого'}`)
      } else if (card.phase === 'play') {
        const qi = card.qIndex ?? 0
        const q = qs[qi]
        const n = card.members.filter((m) => (card.answers?.[m.id]?.[qi] ?? -1) >= 0).length
        if (qi > 0) {
          const p = qs[qi - 1]
          L.push(`✔️ Прошлый ответ: ${LETTERS[p.correct ?? 0]} — ${esc(p.options[p.correct ?? 0])}`)
        }
        L.push('', `<b>Вопрос ${qi + 1}/${qs.length}</b>`, esc(q.q), '', ...q.options.map((o, i) => `${LETTERS[i]} · ${esc(o)}`), '', `✍️ Ответили: ${n}`)
        const top = quizScores(card).slice(0, 3)
        if (top.length && qi > 0) L.push('', '🏆 ' + top.map((t) => `${esc(first(t.m.name))} ${t.score}`).join(' · '))
      } else {
        const last = qs[qs.length - 1]
        L.push(`✔️ Последний ответ: ${LETTERS[last.correct ?? 0]} — ${esc(last.options[last.correct ?? 0])}`, '', '🏆 <b>Итоги</b>')
        quizScores(card).forEach((t, i) => L.push(`${['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`} ${esc(t.m.name)} — ${t.score}/${qs.length}`))
        if (!card.members.length) L.push('Никто не ответил')
      }
      break
    }
    case 'poll': {
      const opts = pollOptions(card)
      const counts = pollCounts(card)
      const total = counts.reduce((a, b) => a + b, 0)
      L.push('', `<b>${esc(card.question ?? '')}</b>`, `🤫 Анонимно · ${total} ${plural(total, 'голос', 'голоса', 'голосов')}`, '')
      if (opts.length < 2 && card.pollMode !== 'names') L.push('Жмите «Я в опросе» — участники станут вариантами ответа.')
      const max = Math.max(1, ...counts)
      opts.forEach((o, i) => {
        const crown = card.phase === 'end' && counts[i] === max && counts[i] > 0 ? ' 👑' : ''
        L.push(`${esc(o)}${crown}`, `${bar(total ? counts[i] / total : 0)} ${counts[i]}`)
      })
      if (card.phase === 'end') L.push('', '🏁 Голосование закрыто')
      break
    }
    case 'test': {
      const qs = card.questions ?? []
      const sc = quizScores(card)
      L.push(`${qs.length} ${plural(qs.length, 'вопрос', 'вопроса', 'вопросов')} про ${esc(first(card.ownerName))} · ответы видит только бот`, '')
      if (sc.length) sc.forEach((t, i) => L.push(`${['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`} ${esc(t.m.name)} — ${t.score}/${qs.length}`))
      else L.push('Пока никто не прошёл. Будь первым 👇')
      break
    }
    case 'mood': {
      const list = card.members.filter((m) => card.moods?.[m.id]).sort((a, b) => (card.moods![b.id].at ?? 0) - (card.moods![a.id].at ?? 0))
      L.push('')
      if (!list.length) L.push('Нажми своё настроение — его увидят все в чате.')
      for (const m of list) {
        const x = card.moods![m.id]
        L.push(`${esc(x.emoji)} <b>${esc(first(m.name))}</b> — ${esc(x.text)} · <i>${ago(x.at, now)}</i>`)
      }
      break
    }
  }
  if (card.kind === 'streak') {
    const st = streakState(card, now)
    const got = new Set(st.checkedToday)
    L.push(`${st.state === 'out' ? '💨' : '🔥'} <b>${st.count}</b> ${plural(st.count, 'день', 'дня', 'дней')} подряд · рекорд ${st.best}`, st.state === 'risk' ? `⏳ До полуночи ${fmtLeft(st.leftMs)}` : st.state === 'lit' ? '✅ Сегодня засчитан' : 'Огонь погас — начните заново', '')
    for (const m of st.need) L.push(`${got.has(m.id) ? '✅' : '⏳'} ${esc(first(m.name))}`)
  }
  if (card.closed) L.push('', '🔒 Закрыто автором')
  return L.join('\n')
}

export function spyTally(card: LiveCard) {
  const n = new Map<number, number>()
  for (const t of Object.values(card.votes ?? {})) n.set(t, (n.get(t) ?? 0) + 1)
  return card.members
    .map((m) => ({ m, n: n.get(m.id) ?? 0 }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
}

const shortBtn = (s: string, max = 22) => (s.length > max ? `${s.slice(0, max - 1)}…` : s)

export function markup(card: LiveCard, links: Links): { inline_keyboard: Btn[][] } {
  const R: Btn[][] = []
  const open = { text: '⚙️ В приложении', url: links.open ? links.open(`c_${card.id}`) : `https://t.me/${links.bot}?start=c_${card.id}` }
  if (card.closed) return { inline_keyboard: [[open]] }
  switch (card.kind) {
    case 'list':
      ;(card.items ?? []).forEach((it, i) => {
        const take = it.done ? `✅ ${shortBtn(it.text)}` : it.by ? `🙋 ${first(it.by.name)} · ${shortBtn(it.text, 16)}` : `${i + 1}. ${shortBtn(it.text)} · Беру`
        R.push([
          { text: take, callback_data: cb(card, 't', i) },
          { text: it.done ? '↩' : '✅', callback_data: cb(card, 'd', i) },
        ])
      })
      R.push([open])
      break
    case 'spy':
      if (card.phase === 'lobby' || !card.phase)
        R.push([{ text: '🙋 Играю', callback_data: cb(card, 'j') }, { text: '▶️ Начать', callback_data: cb(card, 's') }])
      else if (card.phase === 'play')
        R.push([{ text: '🤫 Моя роль', callback_data: cb(card, 'r') }], [{ text: '🗳 К голосованию', callback_data: cb(card, 'v') }])
      else if (card.phase === 'vote') {
        for (let i = 0; i < card.members.length; i += 3)
          R.push(card.members.slice(i, i + 3).map((m, j) => ({ text: shortBtn(first(m.name), 14), callback_data: cb(card, 'x', i + j) })))
        R.push([{ text: '🤫 Моя роль', callback_data: cb(card, 'r') }, { text: '🔓 Раскрыть', callback_data: cb(card, 'e') }])
      } else R.push([{ text: '🙋 Играю / выйти', callback_data: cb(card, 'j') }, { text: '🔁 Ещё раунд', callback_data: cb(card, 'n') }])
      break
    case 'quiz':
      if (card.phase === 'play') {
        const q = card.questions?.[card.qIndex ?? 0]
        q?.options.forEach((o, i) => R.push([{ text: `${LETTERS[i]} · ${shortBtn(o, 30)}`, callback_data: cb(card, 'a', i) }]))
        R.push([{ text: (card.qIndex ?? 0) + 1 >= (card.questions?.length ?? 0) ? '🏁 Итоги' : '⏭ Дальше', callback_data: cb(card, 'q') }])
      } else R.push([{ text: '🙋 Играю', callback_data: cb(card, 'j') }, { text: card.phase === 'end' ? '🔁 Заново' : '▶️ Старт', callback_data: cb(card, 's') }])
      break
    case 'poll': {
      const opts = pollOptions(card)
      if (card.phase !== 'end') for (let i = 0; i < opts.length; i += 2) R.push(opts.slice(i, i + 2).map((o, j) => ({ text: shortBtn(o, 18), callback_data: cb(card, 'x', i + j) })))
      const row: Btn[] = []
      if (card.pollMode !== 'names' && card.phase !== 'end') row.push({ text: '🙋 Я в опросе', callback_data: cb(card, 'j') })
      row.push({ text: card.phase === 'end' ? '↩ Открыть снова' : '🏁 Итоги', callback_data: cb(card, 'e') })
      R.push(row)
      if (card.bank !== false) R.push([{ text: '🎲 Другой вопрос', callback_data: cb(card, 'q') }])
      break
    }
    case 'test':
      R.push([{ text: '✍️ Пройти тест', callback_data: cb(card, 'p') }], [open])
      break
    case 'streak': {
      const st = streakState(card)
      R.push([{ text: `🔥 Я тут · ${st.checkedToday.length}/${Math.max(st.need.length, st.checkedToday.length)}`, callback_data: cb(card, 'c') }], [open])
      break
    }
    case 'mood': {
      const p = card.presets ?? []
      for (let i = 0; i < p.length; i += 3) R.push(p.slice(i, i + 3).map((x, j) => ({ text: shortBtn(`${x.emoji} ${x.text}`, 20), callback_data: cb(card, 'm', i + j) })))
      R.push([{ text: '✏️ Своё настроение', url: `https://t.me/${links.bot}?start=mo_${card.id}` }])
      break
    }
  }
  return { inline_keyboard: R }
}

const person = (m: Member) => ({ id: m.id, name: m.name })

/** Вид картинки (без фото — их подставит send.ts) */
export function renderView(card: LiveCard, now = Date.now()): CardView {
  const base = { emoji: card.emoji, title: card.title, theme: card.theme, tag: KIND_LABEL[card.kind], closed: !!card.closed }
  switch (card.kind) {
    case 'list': {
      const items = card.items ?? []
      return { ...base, kind: 'list', done: items.filter((i) => i.done).length, total: items.length, items: items.map((i) => ({ text: i.text, by: i.by ? person(i.by) : undefined, done: !!i.done })) }
    }
    case 'spy': {
      const tally = new Map(spyTally(card).map((t) => [t.m.id, t.n]))
      const voted = new Set(Object.keys(card.votes ?? {}).map(Number))
      const top = spyTally(card)
      const caught = !!top[0] && top[0].m.id === card.spyId && (top[1]?.n ?? 0) < top[0].n
      return {
        ...base,
        kind: 'spy',
        phase: card.phase ?? 'lobby',
        round: card.round ?? 0,
        players: card.members.map((m) => ({ ...person(m), voted: voted.has(m.id), votes: tally.get(m.id) ?? 0, spy: card.phase === 'end' && m.id === card.spyId })),
        spyName: card.phase === 'end' ? card.members.find((m) => m.id === card.spyId)?.name : undefined,
        location: card.phase === 'end' ? card.location : undefined,
        caught,
      }
    }
    case 'quiz': {
      const qs = card.questions ?? []
      const qi = card.qIndex ?? 0
      const phase = card.phase === 'play' ? 'play' : card.phase === 'end' ? 'end' : 'lobby'
      return {
        ...base,
        kind: 'quiz',
        phase,
        q: qi,
        total: qs.length,
        question: qs[qi]?.q,
        options: qs[qi]?.options,
        answered: card.members.filter((m) => (card.answers?.[m.id]?.[qi] ?? -1) >= 0).length,
        players: phase === 'lobby' ? card.members.map((m) => ({ p: person(m), score: 0 })) : quizScores(card).map((s) => ({ p: person(s.m), score: s.score })),
      }
    }
    case 'poll': {
      const opts = pollOptions(card)
      const counts = pollCounts(card)
      return { ...base, kind: 'poll', question: card.question ?? '', ended: card.phase === 'end', total: counts.reduce((a, b) => a + b, 0), rows: opts.map((name, i) => ({ name, count: counts[i], p: card.pollMode === 'names' ? undefined : card.members[i] ? person(card.members[i]) : undefined })) }
    }
    case 'test':
      return { ...base, kind: 'test', owner: { id: card.ownerId, name: card.ownerName }, total: card.questions?.length ?? 0, rows: quizScores(card).map((s) => ({ p: person(s.m), score: s.score })) }
    case 'mood': {
      const list = card.members.filter((m) => card.moods?.[m.id]).sort((a, b) => card.moods![b.id].at - card.moods![a.id].at)
      return { ...base, kind: 'mood', rows: list.map((m) => ({ p: person(m), emoji: card.moods![m.id].emoji, text: card.moods![m.id].text, ago: ago(card.moods![m.id].at, now) })) }
    }
    case 'streak': {
      rollover(card, now)
      const st = streakState(card, now)
      const got = new Set(st.checkedToday)
      return {
        ...base,
        kind: 'streak',
        count: st.count,
        best: st.best,
        state: st.state,
        tier: st.tier,
        left: fmtLeft(st.leftMs),
        members: st.need.map((m) => ({ p: person(m), checked: got.has(m.id) })),
        week: st.week.map((d) => ({ label: d.label, status: d.status })),
        freeze: st.freezeAvailable,
        milestone: st.milestone,
      }
    }
  }
}

/** Короткое описание для инлайн-списка и приложения */
export function summary(card: LiveCard): string {
  switch (card.kind) {
    case 'list': {
      const it = card.items ?? []
      return `${it.filter((i) => i.done).length}/${it.length} готово`
    }
    case 'spy':
      return `${card.members.length} ${plural(card.members.length, 'игрок', 'игрока', 'игроков')}`
    case 'quiz':
      return `${card.questions?.length ?? 0} ${plural(card.questions?.length ?? 0, 'вопрос', 'вопроса', 'вопросов')}`
    case 'poll':
      return card.question ?? ''
    case 'test':
      return `прошли ${quizScores(card).length}`
    case 'mood':
      return `${Object.keys(card.moods ?? {}).length} в карточке`
    case 'streak': {
      const st = streakState(card)
      return `🔥 ${st.count} · ${st.state === 'lit' ? 'сегодня ✓' : st.state === 'risk' ? `отметились ${st.checkedToday.length}/${st.need.length}` : 'погас'}`
    }
  }
}
