import { Check, ChevronDown, ChevronUp, CircleCheck, Circle, Dices, Eye, Lock, Plus, RotateCcw, Send, Trash2, X } from 'lucide-react'
import type { CSSProperties } from 'react'
import { useCallback, useEffect, useState } from 'react'
import { Cell } from '../../components/Cell.tsx'
import { useToast } from '../../components/useToast.ts'
import type { AppState, CardDetail, CardKind, Question } from '../../lib/api.ts'
import { ApiError, api, fmtAgo, track } from '../../lib/api.ts'
import { getTelegram, hapticError, hapticPress, hapticSuccess, isTelegramEnv, sendToChat, showConfirm, showPopup, useMainButton } from '../../lib/telegram.ts'
import type { Nav } from './Reshaps.tsx'
import styles from './reshaps.module.css'
import c from './cards.module.css'
import { ActionRow, BrowserMain, Empty, Group, LargeHeader } from './ui.tsx'

export const THEMES: Record<string, [string, string]> = {
  orange: ['#ff9f0a', '#ff375f'],
  purple: ['#bf5af2', '#5e5ce6'],
  blue: ['#64d2ff', '#0a84ff'],
  pink: ['#ff6482', '#ff2d55'],
  green: ['#30d158', '#00a86b'],
  yellow: ['#ffd60a', '#ff9f0a'],
  teal: ['#5ac8fa', '#5856d6'],
  graphite: ['#8e8e93', '#48484a'],
}

export const KINDS: Record<CardKind, { label: string; emoji: string; title: string; theme: string; tagline: string; emojis: string[] }> = {
  list: { label: 'Список', emoji: '✅', title: 'Список дел', theme: 'green', tagline: '«Беру» и ✅ для всех в чате', emojis: ['✅', '🛒', '🧳', '🏠', '🎉', '📚', '💼', '🔧', '🎁', '🍕'] },
  spy: { label: 'Шпион', emoji: '🕵️', title: 'Шпион', theme: 'purple', tagline: 'Роль — каждому лично', emojis: ['🕵️', '🎭', '🔍', '🎩', '🌃', '🃏', '🗝️', '👀'] },
  quiz: { label: 'Викторина', emoji: '🧠', title: 'Викторина', theme: 'orange', tagline: 'Свои вопросы и рейтинг', emojis: ['🧠', '🎯', '🏆', '❓', '🎬', '🌍', '⚽', '🎵', '🍔', '🚀'] },
  poll: { label: 'Опрос дня', emoji: '📊', title: 'Опрос дня', theme: 'pink', tagline: 'Анонимно про участников', emojis: ['📊', '👑', '🤔', '🔥', '😂', '💰', '🎲', '👀', '💘', '🏆'] },
  test: { label: 'Тест', emoji: '💞', title: 'Насколько хорошо ты меня знаешь?', theme: 'pink', tagline: 'Для друзей и пар', emojis: ['💞', '💘', '🫶', '🤝', '😎', '🧩', '🌹', '🐱'] },
  mood: { label: 'Настроение', emoji: '🌈', title: 'Наше настроение', theme: 'blue', tagline: 'Вайб пары и друзей', emojis: ['🌈', '💫', '☀️', '🌙', '💖', '⚡', '🫧', '🌸'] },
}

const POLL_BANK = [
  'Кто из нас первым станет миллионером?',
  'Кому можно доверить любую тайну?',
  'Кто опоздает даже на собственную свадьбу?',
  'Кто выживет в зомби-апокалипсисе?',
  'Кто чаще всех залипает в телефон?',
  'Кто лучше всех готовит?',
  'Кто первым уедет жить в другую страну?',
  'Кто станет знаменитым?',
  'С кем лучше всего в путешествии?',
  'Кто дольше всех отвечает на сообщения?',
]

const TEST_BANK: Question[] = [
  { q: 'Мой любимый напиток?', options: ['Кофе', 'Чай', 'Какао', 'Сок'] },
  { q: 'Идеальные выходные?', options: ['Дома с сериалом', 'Тусовка', 'Поездка', 'Спорт'] },
  { q: 'Что я выберу на ужин?', options: ['Пиццу', 'Суши', 'Бургер', 'Домашнее'] },
  { q: 'Сова или жаворонок?', options: ['Сова', 'Жаворонок'] },
  { q: 'Куда бы я полетел(а)?', options: ['Море', 'Горы', 'Мегаполис', 'Деревня'] },
  { q: 'Мой любимый сезон?', options: ['Зима', 'Весна', 'Лето', 'Осень'] },
  { q: 'Что меня бесит больше всего?', options: ['Опоздания', 'Чавканье', 'Ложь', 'Пробки'] },
  { q: 'Кошки или собаки?', options: ['Кошки', 'Собаки'] },
  { q: 'Сладкое или солёное?', options: ['Сладкое', 'Солёное'] },
  { q: 'Моя суперсила была бы…', options: ['Телепортация', 'Чтение мыслей', 'Невидимость', 'Полёт'] },
]

const QUIZ_SAMPLE: Question[] = [
  { q: 'Самая большая планета Солнечной системы?', options: ['Сатурн', 'Юпитер', 'Нептун', 'Земля'], correct: 1 },
  { q: 'Сколько минут в сутках?', options: ['1240', '1440', '1640'], correct: 1 },
  { q: 'Какой язык самый распространённый в мире как родной?', options: ['Английский', 'Испанский', 'Китайский'], correct: 2 },
]

const LIST_TEMPLATES: Array<[string, string, string[]]> = [
  ['🛒', 'Покупки', ['Молоко', 'Хлеб', 'Сыр', 'Фрукты', 'Вода']],
  ['🧳', 'Поездка', ['Билеты', 'Жильё', 'Страховка', 'Маршрут', 'Аптечка']],
  ['🎉', 'Вечеринка', ['Музыка', 'Еда', 'Напитки', 'Декор', 'Плейлист']],
  ['💼', 'Спринт', ['Дизайн', 'Вёрстка', 'Бэкенд', 'Тесты', 'Релиз']],
  ['🏠', 'Переезд', ['Коробки', 'Грузчики', 'Интернет', 'Ключи']],
]

const MOOD_PRESETS = [
  { emoji: '⚡', text: 'Заряжен на 90%' },
  { emoji: '🤗', text: 'Хочу обниматься' },
  { emoji: '🔥', text: 'Завал по работе' },
  { emoji: '🚇', text: 'Еду в метро' },
  { emoji: '😴', text: 'Сплю' },
  { emoji: '🎮', text: 'Свободен' },
]

const LETTERS = ['A', 'B', 'C', 'D']
const first = (n: string) => n.split(' ')[0]

// ---------- превью карточки (как в чате) ----------

type PRow = { lead: string; leadKind?: 'sq' | 'done'; title: string; sub?: string; right?: string; bar?: number; strike?: boolean }
type PBtn = { text: string; act?: string; arg?: number; on?: boolean }
type PView = { sub?: string; big?: { value: string; label: string }; progress?: { value: number; label: string }; rows: PRow[]; buttons: PBtn[][]; foot?: string }

function plural(n: number, one: string, few: string, many: string) {
  const a = Math.abs(n) % 100
  const b = a % 10
  if (a > 10 && a < 20) return many
  if (b > 1 && b < 5) return few
  if (b === 1) return one
  return many
}

function viewOf(d: CardDetail, me: number): PView {
  const v: PView = { rows: [], buttons: [] }
  const members = d.membersList
  switch (d.kind) {
    case 'list': {
      const items = d.items ?? []
      const done = items.filter((i) => i.done).length
      v.progress = { value: items.length ? done / items.length : 0, label: `${done} из ${items.length} готово` }
      v.rows = items.map((it, i) =>
        it.done
          ? { lead: '✓', leadKind: 'done', title: it.text, sub: it.by ? `сделал(а) ${first(it.by.name)}` : 'готово', strike: true }
          : it.by
            ? { lead: first(it.by.name)[0], title: it.text, sub: `взял(а) ${first(it.by.name)}` }
            : { lead: String(i + 1), leadKind: 'sq', title: it.text, sub: 'свободно' },
      )
      v.buttons = items.map((it, i) => [
        { text: it.done ? `✅ ${it.text}` : it.by ? `🙋 ${first(it.by.name)} · ${it.text}` : `${i + 1}. ${it.text} · Беру`, act: 't', arg: i, on: it.by?.id === me },
        { text: it.done ? '↩' : '✅', act: 'd', arg: i },
      ])
      break
    }
    case 'spy': {
      const ph = d.phase ?? 'lobby'
      v.sub = ph === 'lobby' ? 'Лобби · жмите «Играю»' : ph === 'play' ? `Раунд ${d.round} · ищем шпиона` : ph === 'vote' ? `Раунд ${d.round} · голосование` : `Раунд ${d.round} · итоги`
      if (ph === 'end' && d.reveal) {
        v.big = { value: '🕵️', label: `Шпион — ${d.reveal.spy} · ${d.reveal.location ?? ''}` }
        const tally = new Map(d.reveal.tally.map((t) => [t.name, t.n]))
        v.rows = members.map((m) => ({ lead: first(m.name)[0], title: m.name, sub: m.name === d.reveal!.spy ? 'шпион' : 'мирный', right: `${tally.get(m.name) ?? 0} 🗳` }))
        v.buttons = [[{ text: '🙋 Играю / выйти', act: 'j' }, { text: '🔁 Ещё раунд', act: 'n' }]]
      } else if (ph === 'vote') {
        v.big = { value: `${d.voted ?? 0}/${members.length}`, label: 'проголосовали' }
        v.rows = members.map((m) => ({ lead: first(m.name)[0], title: m.name }))
        const row: PBtn[][] = []
        for (let i = 0; i < members.length; i += 3) row.push(members.slice(i, i + 3).map((m, j) => ({ text: first(m.name), act: 'x', arg: i + j })))
        v.buttons = [...row, [{ text: '🤫 Моя роль', act: 'r' }, { text: '🔓 Раскрыть', act: 'e' }]]
      } else {
        v.big = { value: String(members.length), label: ph === 'play' ? 'играют · роль по кнопке' : 'в лобби · нужно от 3' }
        v.rows = members.map((m) => ({ lead: first(m.name)[0], title: m.name, sub: m.id === me ? 'это ты' : undefined }))
        v.buttons = ph === 'play' ? [[{ text: '🤫 Моя роль', act: 'r' }], [{ text: '🗳 К голосованию', act: 'v' }]] : [[{ text: '🙋 Играю', act: 'j', on: members.some((m) => m.id === me) }, { text: '▶️ Начать', act: 's' }]]
      }
      break
    }
    case 'quiz': {
      const qs = d.questions ?? []
      const sc = d.scores ?? []
      if (d.phase === 'play') {
        const q = qs[d.qIndex]
        v.sub = `Вопрос ${d.qIndex + 1}/${qs.length}: ${q?.q ?? ''}`
        v.progress = { value: (d.qIndex + 1) / qs.length, label: `Вопрос ${d.qIndex + 1} из ${qs.length}` }
        v.buttons = [...(q?.options ?? []).map((o, i) => [{ text: `${LETTERS[i]} · ${o}`, act: 'a', arg: i, on: d.myAnswers?.[d.qIndex] === i }]), [{ text: d.qIndex + 1 >= qs.length ? '🏁 Итоги' : '⏭ Дальше', act: 'q' }]]
      } else {
        v.sub = d.phase === 'end' ? '🏆 Итоги' : `${qs.length} ${plural(qs.length, 'вопрос', 'вопроса', 'вопросов')} · жмите «Играю»`
        v.buttons = [[{ text: '🙋 Играю', act: 'j' }, { text: d.phase === 'end' ? '🔁 Заново' : '▶️ Старт', act: 's' }]]
      }
      v.rows = sc.map((t, i) => ({ lead: first(t.name)[0], title: t.name, sub: d.phase === 'end' ? `${i + 1} место` : `ответов: ${t.answered}`, right: String(t.score) }))
      if (!sc.length && d.phase !== 'play') v.rows = members.map((m) => ({ lead: first(m.name)[0], title: m.name, sub: 'в игре' }))
      break
    }
    case 'poll': {
      const opts = d.options ?? []
      const counts = d.counts ?? opts.map(() => 0)
      const total = counts.reduce((a, b) => a + b, 0)
      const max = Math.max(1, ...counts)
      v.sub = d.question ?? ''
      v.rows = opts.map((o, i) => ({ lead: d.pollMode === 'names' ? '👤' : o[0] ?? '?', title: `${o}${d.phase === 'end' && counts[i] === max && counts[i] > 0 ? ' 👑' : ''}`, bar: total ? counts[i] / total : 0, right: String(counts[i]) }))
      if (!opts.length) v.rows = [{ lead: '🙋', leadKind: 'sq', title: 'Жмите «Я в опросе»', sub: 'участники станут вариантами' }]
      const row: PBtn[][] = []
      if (d.phase !== 'end') for (let i = 0; i < opts.length; i += 2) row.push(opts.slice(i, i + 2).map((o, j) => ({ text: o, act: 'x', arg: i + j, on: d.myVote === i + j })))
      const last: PBtn[] = []
      if (d.pollMode !== 'names' && d.phase !== 'end') last.push({ text: '🙋 Я в опросе', act: 'j' })
      last.push({ text: d.phase === 'end' ? '↩ Открыть снова' : '🏁 Итоги', act: 'e' })
      v.buttons = [...row, last, ...(d.bank ? [[{ text: '🎲 Другой вопрос', act: 'q' }]] : [])]
      v.foot = `анонимно · ${total} ${plural(total, 'голос', 'голоса', 'голосов')}`
      break
    }
    case 'test': {
      const qs = d.questions ?? []
      const sc = d.scores ?? []
      v.sub = `${qs.length} ${plural(qs.length, 'вопрос', 'вопроса', 'вопросов')} про ${first(d.ownerName)}`
      v.rows = sc.length ? sc.map((t) => ({ lead: first(t.name)[0], title: t.name, bar: qs.length ? t.score / qs.length : 0, right: `${t.score}/${qs.length}` })) : [{ lead: '?', leadKind: 'sq', title: 'Кто знает лучше всех?', sub: 'пока никто не прошёл' }]
      v.buttons = [[{ text: '✍️ Пройти тест', act: 'p' }], [{ text: '⚙️ В приложении' }]]
      break
    }
    case 'mood': {
      const moods = (d.moods ?? []).slice().sort((a, b) => b.at - a.at)
      v.rows = moods.map((m) => ({ lead: first(m.name)[0], title: first(m.name), sub: `${m.text} · ${fmtAgo(m.at)}`, right: m.emoji }))
      if (!moods.length) v.sub = 'Нажми своё настроение'
      const p = d.presets ?? []
      const row: PBtn[][] = []
      for (let i = 0; i < p.length; i += 3) row.push(p.slice(i, i + 3).map((x, j) => ({ text: `${x.emoji} ${x.text}`, act: 'm', arg: i + j })))
      v.buttons = [...row, [{ text: '✏️ Своё настроение', act: 'custom' }]]
      break
    }
  }
  if (d.closed) v.foot = '🔒 Закрыто автором'
  return v
}

export function Preview({ d, me, onPress, compact }: { d: CardDetail; me: number; onPress?: (act: string, arg: number) => void; compact?: boolean }) {
  const [a, b] = THEMES[d.theme] ?? THEMES.purple
  const v = viewOf(d, me)
  const rows = compact ? v.rows.slice(0, 5) : v.rows
  return (
    <div className={c.preview} style={{ '--a': a, '--b': b } as CSSProperties}>
      <div className={c.pHead}>
        <span className={c.pTile}>{d.emoji}</span>
        <div className={c.pTitles}>
          <span className={c.pTitle}>{d.title}</span>
          {v.sub ? <span className={c.pSub}>{v.sub}</span> : null}
        </div>
        <span className={c.pTag}>{KINDS[d.kind].label}</span>
      </div>
      {v.big ? (
        <div className={c.pBig}>
          {v.big.value}
          <span>{v.big.label}</span>
        </div>
      ) : null}
      {v.progress ? (
        <>
          <div className={c.pBar}>
            <i style={{ width: `${Math.round(v.progress.value * 100)}%` }} />
          </div>
          <div className={c.pBarLabel}>
            <span>{v.progress.label}</span>
            <span>{Math.round(v.progress.value * 100)}%</span>
          </div>
        </>
      ) : null}
      {rows.length ? (
        <div className={c.pRows}>
          {rows.map((r, i) => (
            <div key={i} className={c.pRow}>
              <span className={`${c.pLead} ${r.leadKind === 'sq' ? c.pLeadSq : ''} ${r.leadKind === 'done' ? c.pLeadDone : ''}`}>{r.lead}</span>
              <div className={c.pBody}>
                <span className={`${c.pRowTitle} ${r.strike ? c.pStrike : ''}`}>{r.title}</span>
                {r.bar !== undefined ? (
                  <div className={c.pBar}>
                    <i style={{ width: `${Math.round(r.bar * 100)}%` }} />
                  </div>
                ) : null}
                {r.sub ? <span className={c.pRowSub}>{r.sub}</span> : null}
              </div>
              {r.right ? <span className={c.pRight}>{r.right}</span> : null}
            </div>
          ))}
          {compact && v.rows.length > rows.length ? <div className={c.pRow}><span className={c.pRowSub}>+ ещё {v.rows.length - rows.length}</span></div> : null}
        </div>
      ) : null}
      {!d.closed ? (
        <div className={c.pButtons}>
          {v.buttons.map((row, i) => (
            <div key={i} className={c.pBtnRow}>
              {row.map((btn, j) => (
                <button
                  key={j}
                  type="button"
                  className={`${c.pBtn} ${btn.on ? c.pBtnAct : ''}`}
                  disabled={!onPress || !btn.act}
                  onClick={() => {
                    if (!onPress || !btn.act) return
                    hapticPress()
                    onPress(btn.act, btn.arg ?? 0)
                  }}
                >
                  {btn.text}
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : null}
      {v.foot ? <div className={c.pFoot}>{v.foot}</div> : null}
    </div>
  )
}

// ---------- отправка ----------

export async function shareCard(id: string, bot: string): Promise<'sent' | 'cancel' | 'inline' | 'link' | 'error'> {
  try {
    const r = await api<{ prepared: string | null; query: string }>(`/api/cards/${id}`, { action: 'prepare' })
    track('card.send')
    return await sendToChat(r.prepared, r.query, bot)
  } catch {
    return 'error'
  }
}

function sentToast(r: string) {
  if (r === 'sent') return 'Отправлено в чат ✨'
  if (r === 'inline') return 'Выбери чат и нажми на карточку'
  if (r === 'link') return 'Выбери чат — карточка подставится'
  if (r === 'error') return 'Не получилось — попробуй ещё раз'
  return ''
}

// ---------- настройка ----------

type Draft = {
  kind: CardKind
  title: string
  emoji: string
  theme: string
  items: string[]
  questions: Question[]
  question: string
  pollMode: 'members' | 'names'
  options: string[]
  bank: boolean
  presets: Array<{ emoji: string; text: string }>
  testPicked: boolean[]
}

function emptyDraft(kind: CardKind): Draft {
  const k = KINDS[kind]
  return {
    kind,
    title: k.title,
    emoji: k.emoji,
    theme: k.theme,
    items: kind === 'list' ? ['', '', ''] : [],
    questions: kind === 'quiz' ? [{ q: '', options: ['', ''], correct: 0 }] : kind === 'test' ? TEST_BANK.map((q) => ({ ...q, correct: 0 })) : [],
    question: kind === 'poll' ? POLL_BANK[0] : '',
    pollMode: 'members',
    options: ['', '', ''],
    bank: true,
    presets: MOOD_PRESETS.map((p) => ({ ...p })),
    testPicked: TEST_BANK.map((_, i) => i < 5),
  }
}

function fromDetail(d: CardDetail): Draft {
  const base = emptyDraft(d.kind)
  return {
    ...base,
    title: d.title,
    emoji: d.emoji,
    theme: d.theme,
    items: d.items?.map((i) => i.text) ?? base.items,
    questions: d.kind === 'test' ? (d.questions ?? []) : d.kind === 'quiz' ? (d.questions ?? base.questions) : base.questions,
    testPicked: d.kind === 'test' ? (d.questions ?? []).map(() => true) : base.testPicked,
    question: d.question ?? base.question,
    pollMode: d.pollMode ?? 'members',
    options: d.rawOptions?.length ? d.rawOptions : base.options,
    bank: d.bank,
    presets: d.presets ?? base.presets,
  }
}

function bodyOf(d: Draft) {
  const common = { kind: d.kind, title: d.title, emoji: d.emoji, theme: d.theme }
  if (d.kind === 'list') return { ...common, items: d.items.map((s) => s.trim()).filter(Boolean) }
  if (d.kind === 'quiz') return { ...common, questions: d.questions }
  if (d.kind === 'test') return { ...common, questions: d.questions.filter((_, i) => d.testPicked[i]) }
  if (d.kind === 'poll') return { ...common, question: d.question, pollMode: d.pollMode, options: d.options.map((s) => s.trim()).filter(Boolean), bank: d.bank }
  if (d.kind === 'mood') return { ...common, presets: d.presets.filter((p) => p.text.trim()) }
  return common
}

function validOf(d: Draft): string | null {
  if (!d.title.trim()) return 'Нужно название'
  if (d.kind === 'list' && !d.items.some((s) => s.trim())) return 'Добавь хотя бы один пункт'
  if (d.kind === 'quiz' && !d.questions.some((q) => q.q.trim() && q.options.filter((o) => o.trim()).length >= 2)) return 'Нужен вопрос и два варианта'
  if (d.kind === 'test' && !d.testPicked.some(Boolean)) return 'Выбери хотя бы один вопрос'
  if (d.kind === 'poll' && !d.question.trim()) return 'Нужен вопрос'
  if (d.kind === 'poll' && d.pollMode === 'names' && d.options.filter((s) => s.trim()).length < 2) return 'Впиши хотя бы два имени'
  if (d.kind === 'mood' && !d.presets.some((p) => p.text.trim())) return 'Нужен хотя бы один вариант'
  return null
}

/** Черновик → вид для превью */
function draftDetail(d: Draft, me: AppState['me']): CardDetail {
  const b = bodyOf(d) as Record<string, unknown>
  const opts = d.kind === 'poll' ? (d.pollMode === 'names' ? d.options.filter((s) => s.trim()) : [first(me.name), 'Аня', 'Макс']) : null
  return {
    id: 'draft',
    kind: d.kind,
    label: KINDS[d.kind].label,
    title: d.title || KINDS[d.kind].title,
    emoji: d.emoji,
    theme: d.theme,
    summary: '',
    own: true,
    sent: 0,
    members: 0,
    updatedAt: Date.now(),
    ownerName: me.name,
    closed: false,
    phase: d.kind === 'spy' || d.kind === 'quiz' ? 'lobby' : null,
    round: 0,
    membersList: d.kind === 'spy' || d.kind === 'quiz' ? [{ id: me.id, name: me.name }] : [],
    items: d.kind === 'list' ? ((b.items as string[]).length ? (b.items as string[]) : ['Первый пункт']).map((text, i) => (i === 0 ? { text, by: { id: me.id, name: me.name } } : { text })) : null,
    questions: d.kind === 'quiz' || d.kind === 'test' ? (b.questions as Question[]) : null,
    qIndex: 0,
    scores: d.kind === 'test' ? [] : null,
    myAnswers: null,
    question: d.question,
    pollMode: d.pollMode,
    options: opts,
    rawOptions: null,
    counts: opts ? opts.map((_, i) => [2, 1, 0][i] ?? 0) : null,
    myVote: null,
    bank: d.bank,
    voted: 0,
    myRole: null,
    reveal: null,
    presets: d.kind === 'mood' ? (b.presets as Array<{ emoji: string; text: string }>) : null,
    moods: d.kind === 'mood' && d.presets[0] ? [{ id: me.id, name: me.name, ...d.presets[0], at: Date.now() }] : null,
  }
}

function Appearance({ d, set }: { d: Draft; set: (p: Partial<Draft>) => void }) {
  return (
    <>
      <Group title="Название">
        <input className={c.field} value={d.title} maxLength={80} placeholder={KINDS[d.kind].title} onChange={(e) => set({ title: e.target.value })} />
      </Group>
      <Group title="Значок и цвет">
        <div className={c.emojis}>
          {KINDS[d.kind].emojis.map((e) => (
            <button key={e} type="button" className={c.emoji} data-active={d.emoji === e} onClick={() => (hapticPress(), set({ emoji: e }))}>
              {e}
            </button>
          ))}
        </div>
        <div className={c.swatches}>
          {Object.entries(THEMES).map(([id, [a, b]]) => (
            <button key={id} type="button" aria-label={id} className={c.swatch} data-active={d.theme === id} style={{ background: `linear-gradient(135deg, ${a}, ${b})` }} onClick={() => (hapticPress(), set({ theme: id }))} />
          ))}
        </div>
      </Group>
    </>
  )
}

function Lines({ values, onChange, placeholder, max, prefix }: { values: string[]; onChange: (v: string[]) => void; placeholder: string; max: number; prefix?: (i: number) => string }) {
  return (
    <>
      {values.map((t, i) => (
        <div key={i} className={c.fieldRow}>
          <span className={c.fieldNum}>{prefix ? prefix(i) : `${i + 1}.`}</span>
          <input className={c.field} value={t} maxLength={60} placeholder={placeholder} onChange={(e) => onChange(values.map((x, j) => (j === i ? e.target.value : x)))} />
          {values.length > 1 ? (
            <button type="button" className={c.iconBtn} aria-label="Убрать" onClick={() => onChange(values.filter((_, j) => j !== i))}>
              <X size={16} />
            </button>
          ) : null}
        </div>
      ))}
      {values.length < max ? (
        <ActionRow icon={<Plus size={18} />} onClick={() => onChange([...values, ''])}>
          Добавить
        </ActionRow>
      ) : null}
    </>
  )
}

function QuizEditor({ d, set }: { d: Draft; set: (p: Partial<Draft>) => void }) {
  const qs = d.questions
  const upd = (i: number, q: Partial<Question>) => set({ questions: qs.map((x, j) => (j === i ? { ...x, ...q } : x)) })
  return (
    <>
      <div className={c.templates}>
        <button type="button" className={c.tpl} onClick={() => set({ questions: QUIZ_SAMPLE.map((q) => ({ ...q, options: q.options.slice() })) })}>
          ✨ Пример вопросов
        </button>
      </div>
      <Group title="Вопросы" footer="Нажми на кружок, чтобы отметить верный ответ. До 10 вопросов, до 4 вариантов.">
        {qs.map((q, i) => (
          <div key={i} className={c.question}>
            <div className={c.qTitle}>
              <span>Вопрос {i + 1}</span>
              {qs.length > 1 ? (
                <button type="button" className={c.iconBtn} aria-label="Удалить вопрос" onClick={() => set({ questions: qs.filter((_, j) => j !== i) })}>
                  <Trash2 size={15} />
                </button>
              ) : null}
            </div>
            <input className={c.field} value={q.q} maxLength={140} placeholder="Текст вопроса" onChange={(e) => upd(i, { q: e.target.value })} />
            {q.options.map((o, oi) => (
              <div key={oi} className={c.opt}>
                <button type="button" className={c.radio} data-on={q.correct === oi} aria-label="Верный ответ" onClick={() => (hapticPress(), upd(i, { correct: oi }))}>
                  {q.correct === oi ? <CircleCheck size={20} /> : <Circle size={20} />}
                </button>
                <input className={c.field} value={o} maxLength={40} placeholder={`Вариант ${LETTERS[oi]}`} onChange={(e) => upd(i, { options: q.options.map((x, j) => (j === oi ? e.target.value : x)) })} />
                {q.options.length > 2 ? (
                  <button type="button" className={c.iconBtn} aria-label="Убрать вариант" onClick={() => upd(i, { options: q.options.filter((_, j) => j !== oi), correct: (q.correct ?? 0) >= oi && (q.correct ?? 0) > 0 ? (q.correct ?? 0) - 1 : q.correct })}>
                    <X size={15} />
                  </button>
                ) : null}
              </div>
            ))}
            {q.options.length < 4 ? (
              <ActionRow icon={<Plus size={16} />} onClick={() => upd(i, { options: [...q.options, ''] })}>
                Вариант
              </ActionRow>
            ) : null}
          </div>
        ))}
        {qs.length < 10 ? (
          <ActionRow icon={<Plus size={18} />} onClick={() => set({ questions: [...qs, { q: '', options: ['', ''], correct: 0 }] })}>
            Добавить вопрос
          </ActionRow>
        ) : null}
      </Group>
    </>
  )
}

function TestEditor({ d, set }: { d: Draft; set: (p: Partial<Draft>) => void }) {
  return (
    <Group title="Вопросы о тебе" footer="Включи вопросы и отметь свой ответ. Друзья увидят только варианты — твои ответы знает лишь бот.">
      {d.questions.map((q, i) => (
        <div key={i} className={c.question}>
          <div className={c.qTitle}>
            <button type="button" className={c.radio} data-on={d.testPicked[i]} aria-label="Включить" onClick={() => (hapticPress(), set({ testPicked: d.testPicked.map((x, j) => (j === i ? !x : x)) }))}>
              {d.testPicked[i] ? <CircleCheck size={20} /> : <Circle size={20} />}
            </button>
            <span style={{ color: d.testPicked[i] ? 'var(--text)' : undefined, fontSize: 16 }}>{q.q}</span>
          </div>
          {d.testPicked[i] ? (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: '4px 16px 12px' }}>
              {q.options.map((o, oi) => (
                <button key={oi} type="button" className={c.tpl} style={q.correct === oi ? { background: 'var(--accent)', color: '#fff' } : { background: 'var(--field)' }} onClick={() => (hapticPress(), set({ questions: d.questions.map((x, j) => (j === i ? { ...x, correct: oi } : x)) }))}>
                  {q.correct === oi ? '✓ ' : ''}
                  {o}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ))}
    </Group>
  )
}

function PollEditor({ d, set }: { d: Draft; set: (p: Partial<Draft>) => void }) {
  return (
    <>
      <Group title="Вопрос">
        <input className={c.field} value={d.question} maxLength={140} placeholder="Кто из нас…" onChange={(e) => set({ question: e.target.value })} />
        <ActionRow icon={<Dices size={18} />} onClick={() => set({ question: POLL_BANK.filter((q) => q !== d.question)[Math.floor(Math.random() * (POLL_BANK.length - 1))] })}>
          Случайный из подборки
        </ActionRow>
      </Group>
      <Group title="Подборка">
        <div className={c.bank}>
          {POLL_BANK.slice(0, 6).map((q) => (
            <button key={q} type="button" className={c.bankItem} data-active={d.question === q} onClick={() => (hapticPress(), set({ question: q }))}>
              {d.question === q ? <Check size={16} /> : <span style={{ width: 16 }} />}
              {q}
            </button>
          ))}
        </div>
      </Group>
      <Group title="Варианты ответа" footer={d.pollMode === 'members' ? 'Участники чата жмут «Я в опросе» и становятся вариантами. Кто за кого голосовал — не видно никому.' : 'Впиши имена — голосовать можно сразу.'}>
        <div className={c.seg}>
          <button type="button" data-active={d.pollMode === 'members'} onClick={() => set({ pollMode: 'members' })}>
            Кто нажмёт
          </button>
          <button type="button" data-active={d.pollMode === 'names'} onClick={() => set({ pollMode: 'names' })}>
            Свои имена
          </button>
        </div>
        {d.pollMode === 'names' ? <Lines values={d.options} onChange={(options) => set({ options })} placeholder="Имя" max={10} /> : null}
      </Group>
      <Group>
        <Cell title="Кнопка «Другой вопрос»" subtitle="Ты сможешь крутить вопросы из подборки прямо в чате" badge={<input type="checkbox" checked={d.bank} onChange={(e) => set({ bank: e.target.checked })} />} />
      </Group>
    </>
  )
}

function MoodEditor({ d, set }: { d: Draft; set: (p: Partial<Draft>) => void }) {
  const upd = (i: number, p: Partial<{ emoji: string; text: string }>) => set({ presets: d.presets.map((x, j) => (j === i ? { ...x, ...p } : x)) })
  return (
    <Group title="Варианты настроения" footer="До 9 вариантов. Своё настроение любой может написать боту.">
      {d.presets.map((p, i) => (
        <div key={i} className={c.fieldRow}>
          <input className={c.field} style={{ width: 56, flex: 'none', paddingRight: 0, textAlign: 'center' }} value={p.emoji} maxLength={4} onChange={(e) => upd(i, { emoji: e.target.value })} />
          <input className={c.field} value={p.text} maxLength={28} placeholder="Например: В спортзале" onChange={(e) => upd(i, { text: e.target.value })} />
          <button type="button" className={c.iconBtn} aria-label="Убрать" onClick={() => set({ presets: d.presets.filter((_, j) => j !== i) })}>
            <X size={16} />
          </button>
        </div>
      ))}
      {d.presets.length < 9 ? (
        <ActionRow icon={<Plus size={18} />} onClick={() => set({ presets: [...d.presets, { emoji: '💬', text: '' }] })}>
          Добавить вариант
        </ActionRow>
      ) : null}
    </Group>
  )
}

export function CardSetup({ data, nav, kind, edit, reload }: { data: AppState; nav: Nav; kind: CardKind; edit?: string; reload: () => void }) {
  const { showToast } = useToast()
  const [d, setD] = useState<Draft>(() => emptyDraft(kind))
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(!edit)
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }))
  useEffect(() => {
    if (!edit) return
    void api<CardDetail>(`/api/cards/${edit}`).then((x) => {
      setD(fromDetail(x))
      setLoaded(true)
    })
  }, [edit])
  const invalid = validOf(d)
  const submit = async () => {
    if (invalid) {
      hapticError()
      showToast(invalid, 'error')
      return
    }
    setBusy(true)
    try {
      if (edit) {
        await api(`/api/cards/${edit}`, { action: 'update', ...bodyOf(d) })
        hapticSuccess()
        showToast('Сохранено — карточка в чатах обновится', 'success')
        reload()
        nav.back()
        return
      }
      const created = await api<CardDetail>('/api/cards', bodyOf(d))
      hapticSuccess()
      track(`card.create.${kind}`)
      reload()
      nav.replace({ name: 'card', id: created.id })
      const r = await shareCard(created.id, data.bot)
      const t = sentToast(r)
      if (t) showToast(t, r === 'error' ? 'error' : 'success')
    } catch (err) {
      hapticError()
      showToast(err instanceof ApiError && err.status === 400 ? 'Проверь поля' : 'Не получилось, попробуй ещё раз', 'error')
    } finally {
      setBusy(false)
    }
  }
  const action = edit ? 'Сохранить' : 'Создать и отправить в чат'
  useMainButton({ text: action, enabled: !busy && loaded, loading: busy, onClick: () => void submit() })
  const k = KINDS[kind]
  return (
    <div className={styles.page}>
      <LargeHeader title={edit ? 'Изменить' : k.label} subtitle={edit ? undefined : k.tagline} />
      <Preview d={draftDetail(d, data.me)} me={data.me.id} compact />
      <p className={c.sendHint}>Так карточка будет выглядеть в чате. Кнопки работают у всех — в личке и в группе.</p>
      {kind === 'list' ? (
        <div className={c.templates}>
          {LIST_TEMPLATES.map(([e, t, items]) => (
            <button key={t} type="button" className={c.tpl} onClick={() => (hapticPress(), set({ emoji: e, title: t, items: items.slice() }))}>
              {e} {t}
            </button>
          ))}
        </div>
      ) : null}
      <Appearance d={d} set={set} />
      {kind === 'list' ? (
        <Group title="Пункты" footer="До 12 пунктов. В чате у каждого — «Беру» и ✅.">
          <Lines values={d.items} onChange={(items) => set({ items })} placeholder="Что сделать" max={12} />
        </Group>
      ) : null}
      {kind === 'spy' ? (
        <Group title="Как играть" footer="24 локации: аэропорт, казино, подводная лодка… Нужно от 3 игроков.">
          <Cell title="1. Отправь лобби в чат" subtitle="Друзья жмут «Играю»" />
          <Cell title="2. Нажми «Начать»" subtitle="Каждый жмёт «Моя роль» — видит только он" />
          <Cell title="3. Вопросы и голосование" subtitle="Шпион не знает место — вычислите его" />
        </Group>
      ) : null}
      {kind === 'quiz' ? <QuizEditor d={d} set={set} /> : null}
      {kind === 'test' ? <TestEditor d={d} set={set} /> : null}
      {kind === 'poll' ? <PollEditor d={d} set={set} /> : null}
      {kind === 'mood' ? <MoodEditor d={d} set={set} /> : null}
      <BrowserMain text={action} onClick={() => void submit()} disabled={busy || !loaded} />
    </div>
  )
}

// ---------- карточка: управление ----------

export function CardScreen({ data, nav, id, reload }: { data: AppState; nav: Nav; id: string; reload: () => void }) {
  const { showToast } = useToast()
  const [d, setD] = useState<CardDetail | null>(null)
  const [gone, setGone] = useState(false)
  const [showRole, setShowRole] = useState(false)
  const [mood, setMood] = useState('')
  const load = useCallback(async () => {
    try {
      setD(await api<CardDetail>(`/api/cards/${id}`))
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setGone(true)
    }
  }, [id])
  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 3000)
    return () => clearInterval(t)
  }, [load])
  const send = async () => {
    const r = await shareCard(id, data.bot)
    const t = sentToast(r)
    if (t) showToast(t, r === 'error' ? 'error' : 'success')
    void load()
  }
  useMainButton({ text: 'Отправить в чат', visible: Boolean(d && !d.closed), onClick: () => void send() })
  const post = async (body: Record<string, unknown>) => {
    try {
      const next = await api<CardDetail>(`/api/cards/${id}`, body)
      setD(next)
      if (next.toast) showToast(next.toast, 'success')
      hapticSuccess()
      return next
    } catch {
      hapticError()
      showToast('Не получилось', 'error')
      return null
    }
  }
  const press = async (act: string, arg: number) => {
    if (!d) return
    if (act === 'r') {
      setShowRole(true)
      if (!d.myRole) showToast('Ты не в игре — нажми «Играю» перед раундом', 'error')
      return
    }
    if (act === 'p') {
      if (d.own) return showToast('Это твой тест — отправь его друзьям', 'success')
      const url = `https://t.me/${data.bot}?start=t_${d.id}`
      const tg = getTelegram()
      if (tg?.openTelegramLink && isTelegramEnv()) tg.openTelegramLink(url)
      else window.open(url, '_blank')
      return
    }
    if (act === 'custom') {
      document.getElementById('mood-input')?.focus()
      return
    }
    await post({ action: 'press', act, arg })
  }
  if (gone) return (
    <div className={styles.page}>
      <Group>
        <Empty icon={<Trash2 size={36} />} title="Карточку удалили" />
      </Group>
    </div>
  )
  if (!d) return <div className={styles.page} />
  const host = d.own
  return (
    <div className={styles.page}>
      <LargeHeader title={d.label} subtitle={d.own ? `Твоя карточка · в ${d.sent} ${plural(d.sent, 'чате', 'чатах', 'чатах')}` : `Карточка ${first(d.ownerName)}`} />
      <Preview d={d} me={data.me.id} onPress={(a, b) => void press(a, b)} />
      <p className={c.sendHint}>Это та же карточка, что в чате: нажатия здесь видят все.</p>
      <div className={c.stat}>
        <div className={c.statBox}>
          <b>{d.membersList.length}</b>
          <span>{d.kind === 'test' ? 'прошли' : 'участников'}</span>
        </div>
        <div className={c.statBox}>
          <b>{d.sent}</b>
          <span>в чатах</span>
        </div>
        <div className={c.statBox}>
          <b>{fmtAgo(d.updatedAt)}</b>
          <span>обновлено</span>
        </div>
      </div>
      {d.kind === 'spy' && d.phase && d.phase !== 'lobby' && d.phase !== 'end' ? (
        <Group title="Моя роль" footer="Видишь только ты. В чате — кнопка «Моя роль».">
          <button type="button" className={`${c.role}`} style={{ border: 0, width: '100%', color: 'var(--text)' }} onClick={() => (hapticPress(), setShowRole((x) => !x))}>
            <span className={showRole ? undefined : c.roleHidden}>{d.myRole ?? 'Ты не в этом раунде'}</span>
            {!showRole ? (
              <div style={{ marginTop: 8, fontSize: 13, color: 'var(--hint)' }}>
                <Eye size={14} /> Нажми, чтобы показать
              </div>
            ) : null}
          </button>
        </Group>
      ) : null}
      {d.kind === 'mood' && !d.closed ? (
        <Group title="Своё настроение">
          <div className={c.fieldRow}>
            <input id="mood-input" className={c.field} value={mood} maxLength={40} placeholder="☕ Пью кофе" onChange={(e) => setMood(e.target.value)} />
            <button
              type="button"
              className={c.iconBtn}
              aria-label="Поставить"
              disabled={!mood.trim()}
              onClick={() => {
                const t = mood.trim()
                const em = t.match(/^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s*/u)
                void post({ action: 'mood', emoji: em?.[1] ?? '💬', text: em ? t.slice(em[0].length) || t : t }).then((r) => r && setMood(''))
              }}
            >
              <Send size={18} />
            </button>
          </div>
        </Group>
      ) : null}
      {d.kind === 'test' && d.own && d.questions ? (
        <Group title="Твои ответы" footer="Друзья их не видят — только счёт.">
          {d.questions.map((q, i) => (
            <Cell key={i} title={q.q} value={q.options[q.correct ?? 0]} />
          ))}
        </Group>
      ) : null}
      {host ? (
        <Group title="Управление">
          {d.kind === 'spy' && (d.phase === 'lobby' || d.phase === 'end' || !d.phase) ? <ActionRow onClick={() => void press(d.phase === 'end' ? 'n' : 's', 0)}>▶️ {d.phase === 'end' ? 'Ещё раунд' : 'Начать раунд'}</ActionRow> : null}
          {d.kind === 'spy' && d.phase === 'play' ? <ActionRow onClick={() => void press('v', 0)}>🗳 К голосованию</ActionRow> : null}
          {d.kind === 'spy' && (d.phase === 'play' || d.phase === 'vote') ? <ActionRow onClick={() => void press('e', 0)}>🔓 Раскрыть шпиона</ActionRow> : null}
          {d.kind === 'quiz' && d.phase !== 'play' ? <ActionRow onClick={() => void press('s', 0)}>▶️ {d.phase === 'end' ? 'Сыграть заново' : 'Старт'}</ActionRow> : null}
          {d.kind === 'quiz' && d.phase === 'play' ? <ActionRow onClick={() => void press('q', 0)}>{d.qIndex + 1 >= (d.questions?.length ?? 0) ? '🏁 Итоги' : '⏭ Следующий вопрос'}</ActionRow> : null}
          {d.kind === 'poll' && d.bank ? <ActionRow icon={<Dices size={18} />} onClick={() => void press('q', 0)}>Другой вопрос</ActionRow> : null}
          {d.kind === 'poll' ? <ActionRow onClick={() => void press('e', 0)}>{d.phase === 'end' ? '↩ Открыть голосование' : '🏁 Подвести итоги'}</ActionRow> : null}
          {d.kind !== 'spy' ? <ActionRow onClick={() => nav.push({ name: 'newcard', kind: d.kind, edit: d.id })}>✏️ Изменить</ActionRow> : <ActionRow onClick={() => nav.push({ name: 'newcard', kind: d.kind, edit: d.id })}>✏️ Название и цвет</ActionRow>}
          <ActionRow
            icon={<RotateCcw size={18} />}
            onClick={async () => {
              if (await showConfirm('Сбросить нажатия, голоса и ответы? Карточка в чатах обновится.')) void post({ action: 'reset' })
            }}
          >
            Сбросить
          </ActionRow>
          <ActionRow icon={<Lock size={18} />} onClick={() => void post({ action: d.closed ? 'reopen' : 'close' })}>
            {d.closed ? 'Открыть снова' : 'Закрыть карточку'}
          </ActionRow>
          <ActionRow
            danger
            icon={<Trash2 size={18} />}
            onClick={async () => {
              const ok = await showPopup({ title: 'Удалить карточку?', message: 'В чатах она станет «закрыта», а данные удалятся.', buttons: [{ id: 'del', type: 'destructive', text: 'Удалить' }, { id: 'no', type: 'cancel' }] })
              if (ok !== 'del') return
              await api(`/api/cards/${id}`, { action: 'delete' }).catch(() => null)
              reload()
              nav.back()
            }}
          >
            Удалить
          </ActionRow>
        </Group>
      ) : null}
      <BrowserMain text="Отправить в чат" onClick={() => void send()} disabled={d.closed} />
    </div>
  )
}

// ---------- мои карточки и игры ----------

export function NewCardGrid({ nav, kinds }: { nav: Nav; kinds: CardKind[] }) {
  return (
    <div className={c.kindGrid}>
      {kinds.map((k) => {
        const [a, b] = THEMES[KINDS[k].theme]
        return (
          <button key={k} type="button" className={c.kind} style={{ background: `linear-gradient(135deg, ${a}, ${b})` }} onClick={() => (hapticPress(), track(`card.new.${k}`), nav.push({ name: 'newcard', kind: k }))}>
            <span className={c.kindEmoji}>{KINDS[k].emoji}</span>
            <div>
              <b>{KINDS[k].label}</b>
              <br />
              <span>{KINDS[k].tagline}</span>
            </div>
          </button>
        )
      })}
    </div>
  )
}

export function CardRow({ card, nav }: { card: AppState['cards'][number]; nav: Nav }) {
  const [a, b] = THEMES[card.theme] ?? THEMES.purple
  return (
    <Cell
      leading={<span style={{ width: 30, height: 30, borderRadius: 8, display: 'grid', placeItems: 'center', fontSize: 17, background: `linear-gradient(135deg, ${a}, ${b})` }}>{card.emoji}</span>}
      title={card.title}
      subtitle={`${card.label} · ${card.summary}`}
      value={fmtAgo(card.updatedAt)}
      chevron
      onClick={() => nav.push({ name: 'card', id: card.id })}
    />
  )
}

export function MyCards({ data, nav }: { data: AppState; nav: Nav }) {
  const [all, setAll] = useState(false)
  const list = all ? data.cards : data.cards.slice(0, 12)
  return (
    <div className={styles.page}>
      <LargeHeader title="Живые карточки" subtitle="Настрой → отправь в чат → кнопки у всех" />
      <NewCardGrid nav={nav} kinds={['list', 'spy', 'quiz', 'poll', 'test', 'mood']} />
      <Group title="Мои карточки">
        {list.length ? list.map((card) => <CardRow key={card.id} card={card} nav={nav} />) : <Empty icon={<Send size={36} />} title="Пока пусто" text="Создай первую карточку и отправь в чат" />}
        {!all && data.cards.length > 12 ? (
          <ActionRow icon={<ChevronDown size={18} />} onClick={() => setAll(true)}>
            Показать все
          </ActionRow>
        ) : null}
        {all && data.cards.length > 12 ? (
          <ActionRow icon={<ChevronUp size={18} />} onClick={() => setAll(false)}>
            Свернуть
          </ActionRow>
        ) : null}
      </Group>
    </div>
  )
}

export function GamesHub({ data, nav, onSoon }: { data: AppState; nav: Nav; onSoon: (id: string) => void }) {
  const games = data.cards.filter((x) => x.kind === 'spy' || x.kind === 'quiz')
  return (
    <div className={styles.page}>
      <LargeHeader title="Мини-игры" subtitle="Лобби в чате, телефон — как пульт" />
      <NewCardGrid nav={nav} kinds={['spy', 'quiz']} />
      <Group title="Скоро">
        <Cell icon={<span>🏚</span>} iconColor="slate" title="Бункер" subtitle="Кого возьмём в бункер? Роли и голосование" badge={<span className={styles.soon}>Скоро</span>} onClick={() => onSoon('games')} />
        <Cell icon={<span>🌙</span>} iconColor="indigo" title="Мафия без ведущего" subtitle="Ночью — кнопки лично, днём — голосование" badge={<span className={styles.soon}>Скоро</span>} onClick={() => onSoon('games')} />
        <Cell icon={<span>🐊</span>} iconColor="green" title="Крокодил" subtitle="Слово — одному, угадывают все" badge={<span className={styles.soon}>Скоро</span>} onClick={() => onSoon('games')} />
      </Group>
      {games.length ? <Group title="Мои игры">{games.map((g) => <CardRow key={g.id} card={g} nav={nav} />)}</Group> : null}
    </div>
  )
}
