// Мини-приложения внутри Reshaps: у каждой большой функции свой экран, подфункции, «Мои» и настройки
import { Bell, Clock, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { Cell } from '../../components/Cell.tsx'
import { useToast } from '../../components/useToast.ts'
import type { AppState, CardBrief, CardKind } from '../../lib/api.ts'
import { api, track } from '../../lib/api.ts'
import { hapticPress, hapticSuccess } from '../../lib/telegram.ts'
import type { DraftInit } from './cards.tsx'
import { COUPLE_BANK, CardRow, STREAK_PRESETS, THEMES } from './cards.tsx'
import type { Nav, ScreenName } from './Reshaps.tsx'
import a from './apps.module.css'
import styles from './reshaps.module.css'
import { Empty, Group } from './ui.tsx'

export type Sub = {
  id: string
  emoji: string
  title: string
  subtitle: string
  kind?: CardKind
  init?: DraftInit
  screen?: ScreenName
  soon?: boolean
}

export type MiniApp = {
  id: string
  title: string
  emoji: string
  from: string
  to: string
  tagline: string
  kinds: CardKind[]
  subs: Sub[]
  templates?: Array<{ emoji: string; title: string; kind: CardKind; init: DraftInit }>
  screen?: ScreenName // приложение-экран (заметки, напоминания)
}

export const APPS: MiniApp[] = [
  {
    id: 'streaks',
    title: 'Стрики',
    emoji: '🔥',
    from: '#ff9f0a',
    to: '#ff375f',
    tagline: 'Огонь, который живёт, пока вы рядом',
    kinds: ['streak'],
    subs: STREAK_PRESETS.map((p) => ({ id: p.id, emoji: p.emoji, title: p.title, subtitle: p.subtitle, kind: 'streak' as CardKind, init: p.init })),
    templates: [
      { emoji: '💪', title: 'Зал каждый день', kind: 'streak', init: { emoji: '💪', title: 'Зал каждый день', theme: 'green' } },
      { emoji: '📚', title: 'Английский', kind: 'streak', init: { emoji: '📚', title: 'Английский 15 минут', theme: 'blue' } },
      { emoji: '💧', title: 'Вода 2 литра', kind: 'streak', init: { emoji: '💧', title: 'Пьём воду', theme: 'teal' } },
      { emoji: '🧘', title: 'Медитация', kind: 'streak', init: { emoji: '🧘', title: 'Медитация', theme: 'purple' } },
    ],
  },
  {
    id: 'lists',
    title: 'Списки',
    emoji: '✅',
    from: '#30d158',
    to: '#00a86b',
    tagline: '«Беру» и ✅ прямо в чате',
    kinds: ['list'],
    subs: [
      { id: 'tasks', emoji: '✅', title: 'Задачи', subtitle: 'Дела на всех — каждый берёт своё', kind: 'list', init: { emoji: '✅', title: 'Дела', items: ['', '', ''] } },
      { id: 'shop', emoji: '🛒', title: 'Покупки', subtitle: 'Кто что купит — видно сразу', kind: 'list', init: { emoji: '🛒', title: 'Купить', items: ['Молоко', 'Хлеб', 'Яйца', 'Сыр', 'Фрукты'] } },
      { id: 'trip', emoji: '🧳', title: 'Вещи в поездку', subtitle: 'Чтобы никто не забыл зарядку', kind: 'list', init: { emoji: '🧳', title: 'Берём в поездку', items: ['Паспорта', 'Зарядки', 'Аптечка', 'Билеты', 'Колонка'] } },
      { id: 'who', emoji: '🙋', title: 'Исполнители', subtitle: 'Распредели задачи — кто что делает', kind: 'list', init: { emoji: '💼', title: 'Кто что делает', items: ['Презентация', 'Бюджет', 'Созвон с клиентом'] } },
      { id: 'deadlines', emoji: '⏰', title: 'Дедлайны', subtitle: 'Сроки у пунктов и напоминания', soon: true },
    ],
    templates: [
      { emoji: '🎉', title: 'Вечеринка', kind: 'list', init: { emoji: '🎉', title: 'Готовим вечеринку', items: ['Напитки', 'Закуски', 'Музыка', 'Торт', 'Уборка'] } },
      { emoji: '🏠', title: 'Уборка', kind: 'list', init: { emoji: '🏠', title: 'Уборка дома', items: ['Пылесос', 'Посуда', 'Мусор', 'Стирка'] } },
      { emoji: '🎁', title: 'Подарок', kind: 'list', init: { emoji: '🎁', title: 'Подарок другу', items: ['Скинуться', 'Выбрать', 'Купить', 'Открытка'] } },
    ],
  },
  {
    id: 'games',
    title: 'Игры',
    emoji: '🎮',
    from: '#bf5af2',
    to: '#5e5ce6',
    tagline: 'Лобби в чате, телефон — пульт',
    kinds: ['spy', 'quiz'],
    subs: [
      { id: 'spy', emoji: '🕵️', title: 'Шпион', subtitle: 'Роль — каждому лично, 24 локации', kind: 'spy' },
      { id: 'quiz', emoji: '🧠', title: 'Викторина', subtitle: 'Свои вопросы, рейтинг и подиум', kind: 'quiz' },
      { id: 'bunker', emoji: '🏚', title: 'Бункер', subtitle: 'Кого возьмём? Роли и голосование', soon: true },
      { id: 'mafia', emoji: '🌙', title: 'Мафия без ведущего', subtitle: 'Ночью — кнопки лично', soon: true },
      { id: 'croc', emoji: '🐊', title: 'Крокодил', subtitle: 'Слово — одному, угадывают все', soon: true },
    ],
  },
  {
    id: 'polls',
    title: 'Опросы',
    emoji: '📊',
    from: '#ff6482',
    to: '#ff2d55',
    tagline: 'Анонимно — кто за кого, не видно',
    kinds: ['poll'],
    subs: [
      { id: 'day', emoji: '👑', title: 'Опрос дня', subtitle: 'Про участников чата, вопрос из подборки', kind: 'poll', init: { emoji: '👑', title: 'Опрос дня', pollMode: 'members', bank: true } },
      { id: 'anon', emoji: '🤫', title: 'Анонимный', subtitle: 'Свой вопрос и свои варианты', kind: 'poll', init: { emoji: '🤫', title: 'Анонимный опрос', question: '', pollMode: 'names', options: ['', '', ''], bank: false } },
      { id: 'time', emoji: '🗓', title: 'По времени', subtitle: 'Когда всем удобно встретиться', kind: 'poll', init: { emoji: '🗓', title: 'Когда встречаемся?', question: 'Когда всем удобно?', pollMode: 'names', options: ['Пт 19:00', 'Сб 13:00', 'Сб 19:00', 'Вс 15:00'], bank: false } },
    ],
    templates: [
      { emoji: '🍕', title: 'Что едим?', kind: 'poll', init: { emoji: '🍕', title: 'Что заказываем?', question: 'Что едим сегодня?', pollMode: 'names', options: ['Пицца', 'Суши', 'Бургеры', 'Шаурма'], bank: false } },
      { emoji: '🎬', title: 'Какой фильм?', kind: 'poll', init: { emoji: '🎬', title: 'Киновечер', question: 'Что смотрим?', pollMode: 'names', options: ['Комедия', 'Ужасы', 'Фантастика', 'Мультик'], bank: false } },
    ],
  },
  {
    id: 'tests',
    title: 'Тесты',
    emoji: '💞',
    from: '#ff375f',
    to: '#bf5af2',
    tagline: 'Кто знает тебя лучше всех',
    kinds: ['test'],
    subs: [
      { id: 'friends', emoji: '🤝', title: 'Для друзей', subtitle: 'Насколько хорошо ты меня знаешь?', kind: 'test', init: { emoji: '🤝', title: 'Насколько хорошо ты меня знаешь?' } },
      { id: 'couple', emoji: '💘', title: 'Для пары', subtitle: 'Вопросы про вас двоих', kind: 'test', init: { emoji: '💘', title: 'Насколько ты знаешь меня, любимый?', theme: 'pink', questions: COUPLE_BANK.map((q) => ({ ...q, correct: 0 })), testPicked: COUPLE_BANK.map((_, i) => i < 6) } },
      { id: 'custom', emoji: '✍️', title: 'Свой тест', subtitle: 'Сам пишешь вопросы и ответы', kind: 'test', init: { emoji: '🧩', title: 'Мой тест', custom: true, questions: [{ q: '', options: ['', ''], correct: 0 }] } },
    ],
  },
  {
    id: 'mood',
    title: 'Настроение',
    emoji: '🌈',
    from: '#64d2ff',
    to: '#0a84ff',
    tagline: 'Живой вайб пары и друзей',
    kinds: ['mood'],
    subs: [
      { id: 'couple', emoji: '💖', title: 'Для пары', subtitle: 'Как ты сейчас — одним тапом', kind: 'mood', init: { emoji: '💖', title: 'Мы с тобой', theme: 'pink', presets: [{ emoji: '🥰', text: 'Скучаю' }, { emoji: '😴', text: 'Сплю' }, { emoji: '💼', text: 'На работе' }, { emoji: '🍝', text: 'Ужинаю' }, { emoji: '🚗', text: 'Еду домой' }, { emoji: '🎮', text: 'Играю' }] } },
      { id: 'friends', emoji: '💫', title: 'Для друзей', subtitle: 'Кто где и чем занят', kind: 'mood', init: { emoji: '💫', title: 'Наше настроение' } },
      { id: 'focus', emoji: '🎧', title: 'Фокус-статус', subtitle: '«Не беспокоить» для своих', soon: true },
    ],
  },
  {
    id: 'reviews',
    title: 'Отзывы',
    emoji: '⭐',
    from: '#ffd60a',
    to: '#ff9f0a',
    tagline: 'Отзывы о твоих услугах',
    kinds: [],
    subs: [
      { id: 'mine', emoji: '⭐', title: 'Мои отзывы', subtitle: 'Рейтинг, категории и ссылка', screen: 'myreviews' },
      { id: 'ask', emoji: '🙏', title: 'Попросить отзыв', subtitle: 'Ссылка для клиента', screen: 'askreview' },
      { id: 'widget', emoji: '🪧', title: 'Виджет в канал', subtitle: 'Живой рейтинг в посте', soon: true },
    ],
  },
  { id: 'together', title: 'Вместе', emoji: '👥', from: '#5e5ce6', to: '#bf5af2', tagline: '', kinds: [], subs: [], screen: 'spaces' },
  { id: 'notes', title: 'Заметки', emoji: '📝', from: '#ffd60a', to: '#ff9f0a', tagline: '', kinds: [], subs: [], screen: 'notes' },
  { id: 'reminders', title: 'Напоминания', emoji: '⏰', from: '#ff453a', to: '#ff375f', tagline: '', kinds: [], subs: [], screen: 'reminders' },
]

export const appById = (id: string) => APPS.find((x) => x.id === id)

function badgeOf(data: AppState, app: MiniApp): string | null {
  if (app.id === 'streaks') {
    const pending = data.cards.filter((c) => c.kind === 'streak' && c.streak && !c.streak.me).length
    return pending ? String(pending) : null
  }
  if (app.id === 'reminders') return data.reminders.length ? String(data.reminders.length) : null
  return null
}

function AppIcon({ app, size = 60 }: { app: MiniApp; size?: number }) {
  return (
    <span className={a.icon} style={{ width: size, height: size, fontSize: size * 0.5, background: `linear-gradient(145deg, ${app.from}, ${app.to})` }}>
      {app.emoji}
    </span>
  )
}

/** Сетка как на домашнем экране iOS */
export function AppGrid({ data, nav }: { data: AppState; nav: Nav }) {
  return (
    <div className={a.grid}>
      {APPS.map((app) => {
        const b = badgeOf(data, app)
        return (
          <button
            key={app.id}
            type="button"
            className={a.cell}
            onClick={() => {
              hapticPress()
              track(`app.${app.id}`)
              if (app.screen) nav.push({ name: app.screen })
              else nav.push({ name: 'app', id: app.id })
            }}
          >
            <span className={a.iconWrap}>
              <AppIcon app={app} />
              {b ? <span className={a.badge}>{b}</span> : null}
            </span>
            <span className={a.label}>{app.title}</span>
          </button>
        )
      })}
    </div>
  )
}

type Tab = 'new' | 'mine' | 'settings'

export function MiniAppScreen({ data, nav, id, tab: tab0, reload }: { data: AppState; nav: Nav; id: string; tab?: Tab; reload: () => void }) {
  const app = appById(id)
  const [tab, setTab] = useState<Tab>(tab0 ?? 'new')
  const { showToast } = useToast()
  if (!app) return <div className={styles.page} />
  const mine = data.cards.filter((x) => app.kinds.includes(x.kind))
  const open = (s: Sub) => {
    hapticPress()
    track(`sub.${app.id}.${s.id}`)
    if (s.soon) return showToast('Скоро — уже в работе', 'success')
    if (s.screen) return nav.push({ name: s.screen })
    if (s.kind) nav.push({ name: 'newcard', kind: s.kind, init: s.init })
  }
  return (
    <div className={styles.page}>
      <header className={a.hero} style={{ background: `radial-gradient(120% 90% at 50% 0%, ${app.from}55, transparent 70%)` }}>
        <AppIcon app={app} size={76} />
        <h1 className={a.heroTitle}>{app.title}</h1>
        <p className={a.heroText}>{app.tagline}</p>
      </header>
      {app.kinds.length ? (
        <div className={a.tabs}>
          {(
            [
              ['new', 'Создать'],
              ['mine', `Мои${mine.length ? ` · ${mine.length}` : ''}`],
              ['settings', 'Настройки'],
            ] as Array<[Tab, string]>
          ).map(([t, label]) => (
            <button key={t} type="button" data-active={tab === t} onClick={() => (hapticPress(), setTab(t))}>
              {label}
            </button>
          ))}
        </div>
      ) : null}
      {tab === 'new' || !app.kinds.length ? (
        <>
          {app.id === 'streaks' && mine.length ? <StreakList cards={mine} limit={3} nav={nav} reload={reload} compact /> : null}
          <div className={a.subs}>
            {app.subs.map((s) => (
              <button key={s.id} type="button" className={a.sub} data-soon={Boolean(s.soon)} onClick={() => open(s)}>
                <span className={a.subEmoji} style={{ background: `linear-gradient(145deg, ${app.from}, ${app.to})` }}>
                  {s.emoji}
                </span>
                <b>{s.title}</b>
                <span>{s.subtitle}</span>
                {s.soon ? <i className={a.soon}>Скоро</i> : null}
              </button>
            ))}
          </div>
          {app.templates?.length ? (
            <Group title="Шаблоны">
              {app.templates.map((t) => (
                <Cell key={t.title} icon={<span>{t.emoji}</span>} iconColor="slate" title={t.title} chevron onClick={() => (hapticPress(), nav.push({ name: 'newcard', kind: t.kind, init: t.init }))} />
              ))}
            </Group>
          ) : null}
        </>
      ) : null}
      {tab === 'mine' ? (
        app.id === 'streaks' ? (
          <StreakList cards={mine} nav={nav} reload={reload} />
        ) : (
          <Group title="Мои">{mine.length ? mine.map((card) => <CardRow key={card.id} card={card} nav={nav} />) : <Empty icon={<span style={{ fontSize: 34 }}>{app.emoji}</span>} title="Пока пусто" text="Создай первую карточку и отправь в чат" />}</Group>
        )
      ) : null}
      {tab === 'settings' ? <AppSettings app={app} data={data} reload={reload} nav={nav} /> : null}
    </div>
  )
}

function AppSettings({ app, data, reload, nav }: { app: MiniApp; data: AppState; reload: () => void; nav: Nav }) {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem(`reshaps.theme.${app.kinds[0]}`) ?? ''
    } catch {
      return ''
    }
  })
  const [remind, setRemind] = useState(data.settings?.streakRemind ?? true)
  const pick = (id: string) => {
    hapticPress()
    setTheme(id)
    try {
      for (const k of app.kinds) localStorage.setItem(`reshaps.theme.${k}`, id)
    } catch {
      // приватный режим
    }
  }
  return (
    <>
      <Group title="Цвет новых карточек" footer="Можно поменять у каждой карточки при создании.">
        <div className={a.swatches}>
          {Object.entries(THEMES).map(([id, [x, y]]) => (
            <button key={id} type="button" aria-label={id} className={a.swatch} data-active={theme === id} style={{ background: `linear-gradient(135deg, ${x}, ${y})` }} onClick={() => pick(id)} />
          ))}
        </div>
      </Group>
      {app.id === 'streaks' ? (
        <Group title="Стрики" footer="Напоминание приходит в чат с ботом в 20:00, только если ты ещё не отметился.">
          <Cell
            icon={<Bell />}
            iconColor="purple"
            title="Вечернее напоминание"
            badge={
              <input
                type="checkbox"
                checked={remind}
                onChange={(e) => {
                  setRemind(e.target.checked)
                  hapticSuccess()
                  void api('/api/settings', { streakRemind: e.target.checked }).then(reload)
                }}
              />
            }
          />
          <Cell icon={<Clock />} iconColor="blue" title="Часовой пояс" value={data.settings?.tz ?? 'Europe/Warsaw'} subtitle="Берём из телефона — день меняется в твою полночь" />
        </Group>
      ) : null}
      <Group>
        <Cell icon={<ShieldCheck />} iconColor="green" title="Что хранит Reshaps" chevron onClick={() => nav.push({ name: 'privacy' })} />
      </Group>
    </>
  )
}

// ---------- «Мои стрики» ----------

const STATE_TEXT = (c: CardBrief) => {
  const s = c.streak!
  if (s.state === 'out') return 'Огонь погас — начните заново'
  if (s.state === 'lit') return 'Сегодня засчитан ✓'
  if (s.count === 0 && s.best === 0) return s.me ? `Первый день · ждём остальных ${s.done}/${s.need}` : 'Новый стрик — отметься сегодня'
  if (s.me) return `Ждём остальных · ${s.done}/${s.need} · ${s.left}`
  return `Под угрозой · до полуночи ${s.left}`
}

export function StreakList({ cards, nav, reload, compact, limit }: { cards: CardBrief[]; nav: Nav; reload: () => void; compact?: boolean; limit?: number }) {
  const { showToast } = useToast()
  // сначала те, где нужно отметиться, потом горящие по длине серии
  const rank = (x: CardBrief) => (!x.streak!.me && x.streak!.state !== 'out' ? 0 : x.streak!.state === 'out' ? 2 : 1)
  const list = cards.filter((x) => x.streak).sort((x, y) => rank(x) - rank(y) || y.streak!.count - x.streak!.count)
  const best = Math.max(0, ...list.map((x) => x.streak!.best))
  const lit = list.filter((x) => x.streak!.state !== 'out').length
  const check = async (id: string) => {
    hapticSuccess()
    try {
      const r = await api<{ toast?: string | null }>(`/api/cards/${id}`, { action: 'press', act: 'c', arg: 0 })
      if (r.toast) showToast(r.toast, 'success')
    } catch {
      showToast('Не получилось', 'error')
    }
    reload()
  }
  if (!list.length) return <Group><Empty icon={<span style={{ fontSize: 34 }}>🔥</span>} title="Пока нет стриков" text="Создай стрик и отправь другу или в группу" /></Group>
  return (
    <>
      {!compact ? (
        <div className={a.records}>
          <div>
            <b>{lit}</b>
            <span>горят</span>
          </div>
          <div>
            <b>{best}</b>
            <span>лучший рекорд</span>
          </div>
          <div>
            <b>{list.filter((x) => x.streak!.me).length}/{list.length}</b>
            <span>отмечено сегодня</span>
          </div>
        </div>
      ) : null}
      <div className={a.streaks}>
        {list.slice(0, limit ?? list.length).map((x) => {
          const s = x.streak!
          const [c1, c2] = THEMES[x.theme] ?? THEMES.orange
          return (
            <div key={x.id} className={a.streak} data-state={s.state} onClick={() => nav.push({ name: 'card', id: x.id })}>
              <span className={a.fire} style={{ background: `linear-gradient(145deg, ${c1}, ${c2})` }}>
                {s.state === 'out' ? '💨' : x.emoji}
              </span>
              <div className={a.streakBody}>
                <b>{x.title}</b>
                <span>{STATE_TEXT(x)}</span>
              </div>
              <div className={a.count}>
                <b>{s.count}</b>
                <span>🔥</span>
              </div>
              {!s.me ? (
                <button
                  type="button"
                  className={a.here}
                  onClick={(e) => {
                    e.stopPropagation()
                    void check(x.id)
                  }}
                >
                  Я тут
                </button>
              ) : null}
            </div>
          )
        })}
      </div>
    </>
  )
}
