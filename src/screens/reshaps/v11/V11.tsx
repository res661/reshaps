/** Макет v11: интересы → главная из выбранных разделов, вкладки, профиль, задания. */
import {
  ArrowDown,
  ArrowUp,
  CalendarHeart,
  Check,
  ChevronRight,
  Coins,
  Compass,
  Flame,
  Gift,
  Heart,
  Home,
  LayoutGrid,
  MessageCircle,
  MessagesSquare,
  Pin,
  Sparkles,
  Swords,
  Trophy,
  Users,
} from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { getTelegramUser, hapticPress, hapticSuccess, useBackButton, useMainButton } from '../../../lib/telegram.ts'
import type { Nav } from '../Reshaps.tsx'
import { MineTab, SwipeTab } from '../swipe.tsx'
import {
  COUPLE,
  DAILY_Q,
  DEFAULT_PREFS,
  DUEL,
  FRIENDS,
  INTERESTS,
  LEAGUES,
  LEAGUE_TABLE,
  PROFILE,
  type InterestId,
  type Prefs,
  type Task,
  WISHES,
  loadPrefs,
  savePrefs,
  tasksFor,
} from './data.ts'
import s from './v11.module.css'

export type V11Page =
  | 'interests'
  | 'home'
  | 'friends'
  | 'couples'
  | 'chats'
  | 'discover'
  | 'mine'
  | 'profile'
  | 'more'
  | 'duel'
  | 'question'
  | 'wishlist'
  | 'league'
  | 'tabs'
  | 'functions'

const ICONS: Record<InterestId, typeof Heart> = {
  friends: Users,
  couples: Heart,
  chats: MessagesSquare,
  discover: Compass,
}

const COLORS: Record<InterestId, string> = {
  friends: 'bgBlue',
  couples: 'bgPink',
  chats: 'bgPurple',
  discover: 'bgCyan',
}

const LABELS: Record<InterestId, string> = {
  friends: 'Друзья',
  couples: 'Пары',
  chats: 'Чаты',
  discover: 'Открытия',
}

function bootPage(): V11Page | null {
  const p = new URLSearchParams(window.location.search).get('screen')
  const allowed: V11Page[] = [
    'interests', 'home', 'friends', 'couples', 'chats', 'discover', 'mine',
    'profile', 'more', 'duel', 'question', 'wishlist', 'league', 'tabs', 'functions',
  ]
  return allowed.includes(p as V11Page) ? (p as V11Page) : null
}

function nameOf() {
  return getTelegramUser()?.first_name || PROFILE.name
}

export function V11Shell({ nav, more }: { nav: Nav; more?: ReactNode }) {
  const boot = bootPage()
  const [prefs, setPrefs] = useState<Prefs | null>(() => (boot === 'interests' ? null : loadPrefs()))
  const [page, setPage] = useState<V11Page>(() => {
    if (boot === 'interests') return 'interests'
    if (boot) return boot
    return loadPrefs() ? 'home' : 'interests'
  })
  const [draft, setDraft] = useState<InterestId[]>(() => prefs?.interests ?? [...DEFAULT_PREFS.interests])
  const [tasks, setTasks] = useState<Task[]>(() => tasksFor((prefs ?? DEFAULT_PREFS).interests))
  const [picked, setPicked] = useState<number | null>(null)

  useMainButton({ text: '', visible: false, onClick: () => {} })

  const go = (p: V11Page) => {
    hapticPress()
    setPage(p)
    window.scrollTo(0, 0)
  }

  const stacked = page === 'duel' || page === 'question' || page === 'wishlist' || page === 'league' || page === 'tabs' || page === 'mine' || page === 'interests' || page === 'functions'
  useBackButton(stacked, () => {
    if (page === 'interests' && prefs) go('more')
    else if (page === 'duel' || page === 'question') go('friends')
    else if (page === 'wishlist') go('couples')
    else if (page === 'league') go('chats')
    else if (page === 'mine') go('discover')
    else if (page === 'tabs' || page === 'functions') go('more')
    else go('home')
  })

  const save = (next: Prefs) => {
    setPrefs(next)
    savePrefs(next)
    setTasks(tasksFor(next.interests))
  }

  const finishOnboarding = () => {
    if (!draft.length) return
    const order = INTERESTS.map((i) => i.id).filter((id) => draft.includes(id))
    const pins = order.slice(0, 3)
    const next = { interests: order, pins, order }
    save(next)
    hapticSuccess()
    go('home')
  }

  const p = prefs ?? DEFAULT_PREFS
  const interests = p.interests
  const visibleTasks = tasks.filter((t) => interests.includes(t.section))

  const tabs = useMemo(() => {
    const pins = p.order.filter((id) => p.pins.includes(id) && p.interests.includes(id)).slice(0, 3)
    return ['home', ...pins, 'more'] as Array<'home' | InterestId | 'more'>
  }, [p])

  const tabOn = page === 'home' || page === 'profile' ? 'home'
    : page === 'more' || page === 'tabs' || page === 'interests' || page === 'functions' ? 'more'
    : page === 'mine' || page === 'discover' ? (tabs.includes('discover') ? 'discover' : 'more')
    : page === 'duel' || page === 'question' || page === 'friends' ? (tabs.includes('friends') ? 'friends' : 'more')
    : page === 'wishlist' || page === 'couples' ? (tabs.includes('couples') ? 'couples' : 'more')
    : page === 'league' || page === 'chats' ? (tabs.includes('chats') ? 'chats' : 'more')
    : 'home'

  const complete = (id: string) => {
    hapticSuccess()
    setTasks((xs) => xs.map((t) => (t.id === id ? { ...t, done: true } : t)))
  }

  if (!prefs && page === 'interests') {
    return (
      <InterestsScreen
        draft={draft}
        setDraft={setDraft}
        onDone={finishOnboarding}
      />
    )
  }

  let body: ReactNode
  switch (page) {
    case 'interests':
      body = <InterestsScreen draft={draft} setDraft={setDraft} onDone={finishOnboarding} />
      break
    case 'home':
      body = <HomeScreen prefs={p} tasks={visibleTasks} onOpen={go} onProfile={() => go('profile')} onTask={(t) => {
        if (t.id === 't-duel') go('duel')
        else if (t.id === 't-q') go('question')
        else if (t.id === 't-date') go('couples')
        else if (t.id === 't-wish') go('wishlist')
        else if (t.id === 't-league') go('league')
        else if (t.id === 't-swipe') go('discover')
        else complete(t.id)
      }} />
      break
    case 'friends':
      body = <FriendsScreen onOpen={go} />
      break
    case 'duel':
      body = <DuelScreen picked={picked} setPicked={setPicked} onDone={() => complete('t-duel')} />
      break
    case 'question':
      body = <QuestionScreen onSend={() => complete('t-q')} />
      break
    case 'couples':
      body = <CouplesScreen onOpen={go} onConfirm={() => complete('t-date')} />
      break
    case 'wishlist':
      body = <WishlistScreen />
      break
    case 'chats':
      body = <ChatsScreen onOpen={go} />
      break
    case 'league':
      body = <LeagueScreen onPlay={() => complete('t-league')} />
      break
    case 'discover':
      body = <SwipeTab nav={nav} />
      break
    case 'mine':
      body = <MineTab nav={nav} />
      break
    case 'profile':
      body = <ProfileScreen tasks={visibleTasks} onTask={(t) => go(t.section === 'discover' ? 'discover' : t.section === 'friends' ? 'friends' : t.section === 'couples' ? 'couples' : 'chats')} />
      break
    case 'tabs':
      body = <TabsEditor prefs={p} onChange={save} />
      break
    case 'functions':
      body = more ?? <div className={s.page}><p className={s.lead}>Функции скоро.</p></div>
      break
    default:
      body = <MoreScreen prefs={p} onOpen={go} nav={nav} />
  }

  const hideBar = page === 'interests'
  return (
    <div className={s.shell}>
      {body}
      {hideBar ? null : (
        <nav className={s.tabBar}>
          {tabs.map((id) => {
            const Icon = id === 'home' ? Home : id === 'more' ? LayoutGrid : ICONS[id]
            const label = id === 'home' ? 'Главная' : id === 'more' ? 'Ещё' : LABELS[id]
            const on = tabOn === id
            const alert = id === 'friends' && !tasks.find((t) => t.id === 't-duel')?.done
            return (
              <button
                key={id}
                type="button"
                className={`${s.tab} ${on ? s.tabOn : ''}`}
                onClick={() => go(id === 'more' ? 'more' : id)}
              >
                <span className={s.tabIcon}>
                  <Icon size={24} strokeWidth={on ? 2.3 : 1.9} fill={on && id === 'couples' ? 'currentColor' : 'none'} />
                  {alert ? <span className={s.badge}>1</span> : null}
                </span>
                <span>{label}</span>
              </button>
            )
          })}
        </nav>
      )}
    </div>
  )
}

function InterestsScreen({
  draft,
  setDraft,
  onDone,
}: {
  draft: InterestId[]
  setDraft: (x: InterestId[]) => void
  onDone: () => void
}) {
  const toggle = (id: InterestId) => {
    hapticPress()
    setDraft(draft.includes(id) ? draft.filter((x) => x !== id) : [...draft, id])
  }
  return (
    <div className={`${s.page} ${s.pageFlush}`}>
      <h1 className={s.title}>Что тебе близко?</h1>
      <p className={s.lead}>Соберём главную только из выбранного. Вкладки можно закрепить и поменять местами позже.</p>
      <div className={s.grid}>
        {INTERESTS.map((i) => {
          const on = draft.includes(i.id)
          return (
            <button key={i.id} type="button" className={`${s.tile} ${on ? s.tileOn : ''}`} onClick={() => toggle(i.id)}>
              <span className={s.tileEmoji}>{i.emoji}</span>
              <span className={s.tileTitle}>{i.title}</span>
              <span className={s.tileText}>{i.text}</span>
              {on ? <span className={s.tick}><Check size={14} strokeWidth={3} /></span> : null}
            </button>
          )
        })}
      </div>
      <div className={s.sticky}>
        <button type="button" className={s.cta} disabled={!draft.length} onClick={onDone} style={{ margin: 0, opacity: draft.length ? 1 : 0.5 }}>
          Продолжить · {draft.length || 0}
        </button>
      </div>
    </div>
  )
}

function HomeScreen({
  prefs,
  tasks,
  onOpen,
  onProfile,
  onTask,
}: {
  prefs: Prefs
  tasks: Task[]
  onOpen: (p: V11Page) => void
  onProfile: () => void
  onTask: (t: Task) => void
}) {
  const name = nameOf()
  const left = tasks.filter((t) => !t.done).length
  return (
    <div className={s.page}>
      <p className={s.hello}>Привет,</p>
      <div className={s.header}>
        <h1 className={s.title} style={{ marginTop: 0 }}>{name}</h1>
        <button type="button" className={s.pill} onClick={onProfile}>
          <span className={s.avatar}>{name[0]}</span>
          <span>ур. {PROFILE.level}</span>
          <span className={s.coins}>★ {PROFILE.coins}</span>
        </button>
      </div>

      <div className={s.section}>Задания на сегодня · {tasks.filter((t) => t.done).length}/{tasks.length}</div>
      <div className={s.tasks}>
        {tasks.map((t) => (
          <button key={t.id} type="button" className={`${s.task} ${t.done ? s.taskDone : ''}`} onClick={() => onTask(t)}>
            <span className={s.taskKicker}>{LABELS[t.section]}</span>
            <span className={s.taskTitle}>{t.done ? 'Готово' : t.title}</span>
            <span className={s.taskMeta}>{t.done ? '✓' : `+${t.coins} монет`}</span>
          </button>
        ))}
      </div>

      {prefs.interests.includes('friends') && !tasks.find((t) => t.id === 't-duel')?.done ? (
        <button type="button" className={s.alert} onClick={() => onOpen('duel')}>
          <Swords size={22} />
          <span>
            <h3>Саша вызывает на дуэль</h3>
            <p>Кино и сериалы · до трёх побед. Карточка Друзей поднялась на главную.</p>
            <span className={s.alertCta}>Принять</span>
          </span>
        </button>
      ) : null}

      {prefs.interests.includes('friends') ? (
        <>
          <div className={s.section}>Друзья</div>
          <div className={s.list}>
            <button type="button" className={s.row} onClick={() => onOpen('friends')}>
              <span className={`${s.icon} ${s.bgOrange}`}><Flame size={22} /></span>
              <span className={s.rowText}>
                <span className={s.rowTitle}>Стрик с Сашей · 14 дней</span>
                <span className={s.rowSub}>Не забудь отметиться сегодня</span>
              </span>
              <ChevronRight size={18} className={s.chev} />
            </button>
            <button type="button" className={s.row} onClick={() => onOpen('question')}>
              <span className={`${s.icon} ${s.bgBlue}`}><MessageCircle size={22} /></span>
              <span className={s.rowText}>
                <span className={s.rowTitle}>{DAILY_Q.title}</span>
                <span className={s.rowSub}>{DAILY_Q.text}</span>
              </span>
              <ChevronRight size={18} className={s.chev} />
            </button>
          </div>
        </>
      ) : null}

      {prefs.interests.includes('couples') ? (
        <>
          <div className={s.section}>Пары · с {COUPLE.partner}</div>
          <div className={s.list}>
            <button type="button" className={s.row} onClick={() => onOpen('couples')}>
              <span className={`${s.icon} ${s.bgPink}`}><CalendarHeart size={22} /></span>
              <span className={s.rowText}>
                <span className={s.rowTitle}>{COUPLE.date.title}</span>
                <span className={s.rowSub}>{COUPLE.date.when} · {COUPLE.date.status}</span>
              </span>
              <ChevronRight size={18} className={s.chev} />
            </button>
            <button type="button" className={s.row} onClick={() => onOpen('wishlist')}>
              <span className={`${s.icon} ${s.bgOrange}`}><Gift size={22} /></span>
              <span className={s.rowText}>
                <span className={s.rowTitle}>Вишлист</span>
                <span className={s.rowSub}>{WISHES.filter((w) => !w.done).length} идей ещё открыты</span>
              </span>
              <ChevronRight size={18} className={s.chev} />
            </button>
          </div>
        </>
      ) : null}

      {prefs.interests.includes('chats') ? (
        <>
          <div className={s.section}>Чаты · лиги</div>
          <div className={s.list}>
            <button type="button" className={s.row} onClick={() => onOpen('league')}>
              <span className={`${s.icon} ${s.bgPurple}`}><Trophy size={22} /></span>
              <span className={s.rowText}>
                <span className={s.rowTitle}>{LEAGUES[0].title}</span>
                <span className={s.rowSub}>{LEAGUES[0].league} · {LEAGUES[0].place}-е из {LEAGUES[0].of}</span>
              </span>
              <span className={s.deltaUp}>{LEAGUES[0].delta}</span>
              <ChevronRight size={18} className={s.chev} />
            </button>
          </div>
        </>
      ) : null}

      {prefs.interests.includes('discover') ? (
        <>
          <div className={s.section}>Открытия</div>
          <div className={s.list}>
            <button type="button" className={s.row} onClick={() => onOpen('discover')}>
              <span className={`${s.icon} ${s.bgCyan}`}><Sparkles size={22} /></span>
              <span className={s.rowText}>
                <span className={s.rowTitle}>Свайп каналов</span>
                <span className={s.rowSub}>{left ? 'Есть задание на сегодня' : 'Новые каналы и чаты'}</span>
              </span>
              <ChevronRight size={18} className={s.chev} />
            </button>
          </div>
        </>
      ) : null}
    </div>
  )
}

function FriendsScreen({ onOpen }: { onOpen: (p: V11Page) => void }) {
  return (
    <div className={s.page}>
      <h1 className={s.title}>Друзья</h1>
      <p className={s.lead}>Стрики, вопрос дня и дуэли — чтобы видеться чаще, чем в переписке.</p>
      <div className={s.card}>
        <div className={s.streak}>
          <span className={s.flame}>🔥</span>
          <span>
            <span className={s.big}>14 дней</span>
            <div className={s.muted}>с Сашей. Зайдите в вопрос дня, чтобы не сбросить.</div>
          </span>
        </div>
        <button type="button" className={s.cta} onClick={() => onOpen('question')}>Вопрос дня</button>
      </div>
      <div className={s.section}>Дуэли</div>
      <div className={s.list}>
        <button type="button" className={s.row} onClick={() => onOpen('duel')}>
          <span className={`${s.icon} ${s.bgIndigo}`}><Swords size={22} /></span>
          <span className={s.rowText}>
            <span className={s.rowTitle}>Саша вызывает тебя</span>
            <span className={s.rowSub}>Кино и сериалы · до трёх побед</span>
          </span>
          <ChevronRight size={18} className={s.chev} />
        </button>
      </div>
      <div className={s.section}>Все друзья</div>
      <div className={s.list}>
        {FRIENDS.map((f) => (
          <div key={f.id} className={s.row}>
            <span className={s.avatar} style={{ background: f.color, width: 44, height: 44, fontSize: 18 }}>{f.name[0]}</span>
            <span className={s.rowText}>
              <span className={s.rowTitle}>{f.name} {f.online ? '· онлайн' : ''}</span>
              <span className={s.rowSub}>🔥 {f.streak} дн. · {f.status}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function DuelScreen({ picked, setPicked, onDone }: { picked: number | null; setPicked: (n: number) => void; onDone: () => void }) {
  return (
    <div className={s.page}>
      <h1 className={s.title}>Дуэль</h1>
      <p className={s.lead}>{DUEL.title} · {DUEL.from} бросает вызов.</p>
      <div className={s.score}>
        <div className={s.scoreBox}><b>{DUEL.you}</b><span className={s.muted}>Ты</span></div>
        <div className={s.scoreBox}><b>до {DUEL.best}</b><span className={s.muted}>Побед</span></div>
        <div className={s.scoreBox}><b>{DUEL.them}</b><span className={s.muted}>{DUEL.from}</span></div>
      </div>
      <div className={s.card}>
        <div className={s.muted}>Вопрос 3 из 5</div>
        <p style={{ fontSize: 18, fontWeight: 650, margin: '8px 0 0', lineHeight: 1.3 }}>{DUEL.q}</p>
      </div>
      <div className={s.answers}>
        {DUEL.answers.map((a, i) => (
          <button key={a} type="button" className={`${s.ans} ${picked === i ? s.ansOn : ''}`} onClick={() => { setPicked(i); if (i === DUEL.correct) onDone() }}>
            {a}
          </button>
        ))}
      </div>
    </div>
  )
}

function QuestionScreen({ onSend }: { onSend: () => void }) {
  const [text, setText] = useState('')
  return (
    <div className={s.page}>
      <h1 className={s.title}>Вопрос дня</h1>
      <p className={s.lead}>Для тебя и {DAILY_Q.with}. {DAILY_Q.expires}.</p>
      <div className={s.card}>
        <div className={s.muted}>Сегодня</div>
        <p style={{ fontSize: 20, fontWeight: 700, margin: '8px 0 0', letterSpacing: '-0.3px' }}>{DAILY_Q.text}</p>
      </div>
      <div className={s.card}>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Напиши в двух словах…"
          rows={4}
          style={{ width: '100%', border: 0, background: 'transparent', color: 'var(--text)', font: 'inherit', resize: 'none', outline: 'none' }}
        />
      </div>
      <button type="button" className={s.cta} onClick={onSend}>Отправить Саше</button>
    </div>
  )
}

function CouplesScreen({ onOpen, onConfirm }: { onOpen: (p: V11Page) => void; onConfirm: () => void }) {
  return (
    <div className={s.page}>
      <h1 className={s.title}>Пары</h1>
      <p className={s.lead}>С {COUPLE.partner} · вместе {COUPLE.since}.</p>
      <div className={s.card}>
        <div className={s.muted}>Следующее свидание</div>
        <div className={s.big} style={{ fontSize: 22, marginTop: 6 }}>{COUPLE.date.title}</div>
        <div className={s.muted} style={{ marginTop: 4 }}>{COUPLE.date.when} · {COUPLE.date.place}</div>
        <button type="button" className={s.cta} onClick={onConfirm}>Подтвердить</button>
      </div>
      <div className={s.section}>Вопросы для двоих</div>
      <div className={s.list}>
        {COUPLE.questions.map((q) => (
          <div key={q.q} className={s.row}>
            <span className={`${s.icon} ${s.bgPink}`}><MessageCircle size={20} /></span>
            <span className={s.rowText}>
              <span className={s.rowTitle} style={{ fontWeight: 600, fontSize: 16 }}>{q.q}</span>
              <span className={s.rowSub}>{q.a}</span>
            </span>
          </div>
        ))}
      </div>
      <div className={s.section}>Вишлист</div>
      <div className={s.list}>
        <button type="button" className={s.row} onClick={() => onOpen('wishlist')}>
          <span className={`${s.icon} ${s.bgOrange}`}><Gift size={22} /></span>
          <span className={s.rowText}>
            <span className={s.rowTitle}>Подарки и идеи</span>
            <span className={s.rowSub}>{WISHES.length} пунктов</span>
          </span>
          <ChevronRight size={18} className={s.chev} />
        </button>
      </div>
    </div>
  )
}

function WishlistScreen() {
  const [items, setItems] = useState(WISHES)
  return (
    <div className={s.page}>
      <h1 className={s.title}>Вишлист</h1>
      <p className={s.lead}>Для вас с {COUPLE.partner}. Отметь, что уже сбылось.</p>
      <div className={s.list}>
        {items.map((w) => (
          <button
            key={w.id}
            type="button"
            className={s.row}
            onClick={() => { hapticPress(); setItems((xs) => xs.map((x) => x.id === w.id ? { ...x, done: !x.done } : x)) }}
          >
            <span className={`${s.icon} ${w.done ? s.bgGreen : s.bgOrange}`}><Gift size={20} /></span>
            <span className={s.rowText}>
              <span className={`${s.rowTitle} ${w.done ? s.wishDone : ''}`}>{w.title}</span>
              <span className={s.rowSub}>хочет {w.from}</span>
            </span>
            {w.done ? <Check size={18} className={s.checkOn} /> : null}
          </button>
        ))}
      </div>
    </div>
  )
}

function ChatsScreen({ onOpen }: { onOpen: (p: V11Page) => void }) {
  return (
    <div className={s.page}>
      <h1 className={s.title}>Лиги чатов</h1>
      <p className={s.lead}>Группы соревнуются неделей: игры, квизы, активность.</p>
      <div className={s.list}>
        {LEAGUES.map((l) => (
          <button key={l.id} type="button" className={s.row} onClick={() => onOpen('league')}>
            <span className={`${s.icon} ${s.bgPurple}`}><Trophy size={22} /></span>
            <span className={s.rowText}>
              <span className={s.rowTitle}>{l.title}</span>
              <span className={s.rowSub}>{l.league} · {l.place}-е из {l.of} · {l.pts} очков</span>
            </span>
            <span className={l.delta.startsWith('+') ? s.deltaUp : s.deltaDn}>{l.delta}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function LeagueScreen({ onPlay }: { onPlay: () => void }) {
  const l = LEAGUES[0]
  return (
    <div className={s.page}>
      <h1 className={s.title}>{l.title}</h1>
      <p className={s.lead}>Лига «{l.league}» · неделя ещё 3 дня.</p>
      <div className={s.list}>
        {LEAGUE_TABLE.map((r) => (
          <div key={r.place} className={s.row}>
            <span className={`${s.place} ${r.me ? s.me : ''}`}>{r.place}</span>
            <span className={s.rowText}>
              <span className={s.rowTitle}>{r.name}</span>
            </span>
            <span>{r.pts}</span>
          </div>
        ))}
      </div>
      <button type="button" className={s.cta} onClick={onPlay}>Сыграть раунд</button>
    </div>
  )
}

function ProfileScreen({ tasks, onTask }: { tasks: Task[]; onTask: (t: Task) => void }) {
  const name = nameOf()
  const pct = Math.round((PROFILE.xp / PROFILE.xpMax) * 100)
  return (
    <div className={s.page}>
      <div className={s.profileHead}>
        <span className={s.avatarLg}>{name[0]}</span>
        <h1 className={s.title} style={{ margin: 0 }}>{name}</h1>
        <div className={s.muted}>Один профиль на все разделы</div>
      </div>
      <div className={s.stats}>
        <div className={s.stat}><b>{PROFILE.level}</b><span>уровень</span></div>
        <div className={s.stat}><b>★ {PROFILE.coins}</b><span>монеты</span></div>
      </div>
      <div className={s.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span className={s.muted}>Опыт до {PROFILE.level + 1} ур.</span>
          <span className={s.muted}>{PROFILE.xp} / {PROFILE.xpMax}</span>
        </div>
        <div className={s.bar}><div className={s.barFill} style={{ width: `${pct}%` }} /></div>
      </div>
      <div className={s.section}>Задания — по чуть-чуть из каждого раздела</div>
      <div className={s.list}>
        {tasks.map((t) => (
          <button key={t.id} type="button" className={s.row} onClick={() => onTask(t)}>
            <span className={`${s.icon} ${s[COLORS[t.section]]}`}>{t.done ? <Check size={20} /> : <Coins size={20} />}</span>
            <span className={s.rowText}>
              <span className={`${s.rowTitle} ${t.done ? s.wishDone : ''}`}>{t.title}</span>
              <span className={s.rowSub}>{LABELS[t.section]} · +{t.coins} монет · +{t.xp} опыта</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

function TabsEditor({ prefs, onChange }: { prefs: Prefs; onChange: (p: Prefs) => void }) {
  const move = (id: InterestId, dir: -1 | 1) => {
    const order = [...prefs.order]
    const i = order.indexOf(id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= order.length) return
    ;[order[i], order[j]] = [order[j], order[i]]
    hapticPress()
    onChange({ ...prefs, order })
  }
  const togglePin = (id: InterestId) => {
    hapticPress()
    const pins = prefs.pins.includes(id) ? prefs.pins.filter((x) => x !== id) : [...prefs.pins, id].slice(0, 3)
    onChange({ ...prefs, pins })
  }
  return (
    <div className={s.page}>
      <h1 className={s.title}>Вкладки</h1>
      <p className={s.lead}>Главная и «Ещё» всегда на местах. Закрепи до трёх разделов между ними.</p>
      <div className={s.list}>
        {prefs.order.filter((id) => prefs.interests.includes(id)).map((id) => (
          <div key={id} className={s.row}>
            <span className={`${s.icon} ${s[COLORS[id]]}`}>{(() => { const Icon = ICONS[id]; return <Icon size={20} /> })()}</span>
            <span className={s.rowText}>
              <span className={s.rowTitle}>{LABELS[id]}</span>
              <span className={s.rowSub}>{prefs.pins.includes(id) ? 'На нижней панели' : 'В разделе «Ещё»'}</span>
            </span>
            <button type="button" className={s.ordBtn} onClick={() => move(id, -1)} aria-label="Выше"><ArrowUp size={16} /></button>
            <button type="button" className={s.ordBtn} onClick={() => move(id, 1)} aria-label="Ниже"><ArrowDown size={16} /></button>
            <button type="button" className={`${s.pinBtn} ${prefs.pins.includes(id) ? s.pinOn : ''}`} onClick={() => togglePin(id)} aria-label="Закрепить">
              <Pin size={16} />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

function MoreScreen({
  prefs,
  onOpen,
  nav,
}: {
  prefs: Prefs
  onOpen: (p: V11Page) => void
  nav: Nav
}) {
  const rest = prefs.order.filter((id) => prefs.interests.includes(id) && !prefs.pins.includes(id))
  return (
    <div className={s.page}>
      <h1 className={s.title}>Ещё</h1>
      <p className={s.lead}>Разделы, которые не закрепили, профиль и старые функции.</p>
      <div className={s.list}>
        <button type="button" className={s.row} onClick={() => onOpen('profile')}>
          <span className={`${s.icon} ${s.bgIndigo}`}><Users size={20} /></span>
          <span className={s.rowText}>
            <span className={s.rowTitle}>Профиль</span>
            <span className={s.rowSub}>Уровень {PROFILE.level} · {PROFILE.coins} монет</span>
          </span>
          <ChevronRight size={18} className={s.chev} />
        </button>
        <button type="button" className={s.row} onClick={() => onOpen('tabs')}>
          <span className={`${s.icon} ${s.bgBlue}`}><Pin size={20} /></span>
          <span className={s.rowText}>
            <span className={s.rowTitle}>Вкладки и порядок</span>
            <span className={s.rowSub}>Закрепить, переставить</span>
          </span>
          <ChevronRight size={18} className={s.chev} />
        </button>
        <button type="button" className={s.row} onClick={() => onOpen('interests')}>
          <span className={`${s.icon} ${s.bgCyan}`}><Sparkles size={20} /></span>
          <span className={s.rowText}>
            <span className={s.rowTitle}>Интересы</span>
            <span className={s.rowSub}>{prefs.interests.map((id) => LABELS[id]).join(', ')}</span>
          </span>
          <ChevronRight size={18} className={s.chev} />
        </button>
      </div>
      {rest.length ? (
        <>
          <div className={s.section}>Не на панели</div>
          <div className={s.list}>
            {rest.map((id) => (
              <button key={id} type="button" className={s.row} onClick={() => onOpen(id)}>
                <span className={`${s.icon} ${s[COLORS[id]]}`}>{(() => { const Icon = ICONS[id]; return <Icon size={20} /> })()}</span>
                <span className={s.rowText}><span className={s.rowTitle}>{LABELS[id]}</span></span>
                <ChevronRight size={18} className={s.chev} />
              </button>
            ))}
          </div>
        </>
      ) : null}
      <div className={s.section}>Каналы</div>
      <div className={s.list}>
        <button type="button" className={s.row} onClick={() => onOpen('mine')}>
          <span className={`${s.icon} ${s.bgGreen}`}><Compass size={20} /></span>
          <span className={s.rowText}>
            <span className={s.rowTitle}>Мои каналы и чаты</span>
            <span className={s.rowSub}>Добавить свой и опубликовать</span>
          </span>
          <ChevronRight size={18} className={s.chev} />
        </button>
      </div>
      <div className={s.section}>Другие функции</div>
      <div className={s.list}>
        <button type="button" className={s.row} onClick={() => onOpen('functions')}>
          <span className={s.rowText}><span className={s.rowTitle}>Все функции</span><span className={s.rowSub}>Карточки, игры, напоминания</span></span>
          <ChevronRight size={18} className={s.chev} />
        </button>
        <button type="button" className={s.row} onClick={() => nav.push({ name: 'mycards' })}>
          <span className={s.rowText}><span className={s.rowTitle}>Живые карточки</span><span className={s.rowSub}>Списки, квизы, опросы в чат</span></span>
          <ChevronRight size={18} className={s.chev} />
        </button>
        <button type="button" className={s.row} onClick={() => nav.push({ name: 'games' })}>
          <span className={s.rowText}><span className={s.rowTitle}>Игры</span><span className={s.rowSub}>Шпион, викторина</span></span>
          <ChevronRight size={18} className={s.chev} />
        </button>
        <button type="button" className={s.row} onClick={() => nav.push({ name: 'privacy' })}>
          <span className={s.rowText}><span className={s.rowTitle}>Приватность</span><span className={s.rowSub}>Что хранит Reshaps</span></span>
          <ChevronRight size={18} className={s.chev} />
        </button>
      </div>
    </div>
  )
}
