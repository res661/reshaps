// «Свайп каналов» — главная Reshaps. Колода каналов в стиле Telegram: свайп вправо — подписаться,
// влево — пропустить, вверх — ⭐ в избранное. Всё локально (макет): подписки хранятся в localStorage.
import { BadgeCheck, Check, ChevronRight, ChevronUp, Coins, Eye, Grid3x3, Heart, Image as ImageIcon, LayoutGrid, Megaphone, MessageCircle, MessagesSquare, Plus, RotateCcw, Star, Type, X, Zap } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import { BottomSheet } from '../../components/BottomSheet.tsx'
import { DEMO, demoNotice } from '../../lib/demo.ts'
import { getTelegram, hapticPress, hapticSuccess, isTelegramEnv, useMainButton } from '../../lib/telegram.ts'
import type { Nav } from './Reshaps.tsx'
import type { Channel, Post } from './swipeData.ts'
import { CHANNELS, MY_CHANNEL, TOPICS, fmtSubs, fmtViews } from './swipeData.ts'
import s from './swipe.module.css'

// ---------- локальное состояние (подписки / избранное) ----------

type Mark = 'sub' | 'star'
type Store = { marks: Record<string, Mark> }
const KEY = 'reshaps.swipe.v1'
let store: Store = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '') as Store
  } catch {
    return { marks: {} }
  }
})()
if (!store || typeof store.marks !== 'object') store = { marks: {} }
const listeners = new Set<() => void>()
function setStore(next: Store) {
  store = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* приватный режим */
  }
  listeners.forEach((l) => l())
}
function useMarks() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => store,
  ).marks
}
function mark(id: string, m: Mark | null) {
  const marks = { ...store.marks }
  if (m) marks[id] = m
  else delete marks[id]
  setStore({ marks })
}

function openChannel(c: Channel) {
  const url = `https://t.me/${c.username}`
  if (DEMO) {
    demoNotice('Макет: тут откроется канал')
    return
  }
  const tg = getTelegram()
  if (tg?.openTelegramLink && isTelegramEnv()) tg.openTelegramLink(url)
  else window.open(url, '_blank')
}

// ---------- мелкие части в стиле Telegram ----------

export function ChannelAvatar({ c, size = 48 }: { c: Pick<Channel, 'avatar' | 'colors'>; size?: number }) {
  return (
    <span className={s.avatar} style={{ width: size, height: size, fontSize: size * 0.44, background: `linear-gradient(180deg, ${c.colors[0]}, ${c.colors[1]})` }} aria-hidden>
      {c.avatar}
    </span>
  )
}

function Rich({ text }: { text: string }) {
  // хэштеги и @упоминания — цветом ссылки, как в Telegram
  const parts = text.split(/(#[\p{L}\d_]+|@[\w]+)/u)
  return (
    <>
      {parts.map((p, i) =>
        /^[#@]/.test(p) ? (
          <span key={i} className={s.link}>
            {p}
          </span>
        ) : (
          p
        ),
      )}
    </>
  )
}

/** Пост канала — как пузырь в ленте канала Telegram */
export function PostBubble({ post, title, clamp }: { post: Post; title?: string; clamp?: boolean }) {
  return (
    <div className={`${s.bubble} ${post.kind === 'photo' ? s.bubblePhoto : ''}`}>
      {post.kind === 'photo' ? <img className={s.photo} src={post.photo} alt="" draggable={false} /> : null}
      <div className={s.bubbleBody}>
        {title ? <div className={s.bubbleFrom}>{title}</div> : null}
        <div className={`${s.bubbleText} ${clamp ? s.clamp : ''}`}>
          {post.kind === 'text' && post.title ? <b>{post.title}</b> : null}
          {post.kind === 'text' && post.title ? '\n' : null}
          <Rich text={post.text} />
        </div>
        <div className={s.bubbleFoot}>
          <div className={s.reactions}>
            {post.reactions.map((r) => (
              <span key={r.e} className={s.reaction}>
                {r.e} {fmtViews(r.n)}
              </span>
            ))}
          </div>
          <span className={s.meta}>
            <Eye size={13} /> {fmtViews(post.views)} · {post.time}
          </span>
        </div>
      </div>
      {post.comments ? (
        <div className={s.comments}>
          <MessageCircle size={16} />
          <span>{post.comments} комментари{post.comments % 10 === 1 && post.comments % 100 !== 11 ? 'й' : post.comments % 10 >= 2 && post.comments % 10 <= 4 && (post.comments % 100 < 12 || post.comments % 100 > 14) ? 'я' : 'ев'}</span>
          <ChevronRight size={16} className={s.commentsChevron} />
        </div>
      ) : null}
    </div>
  )
}

/** Карточка канала: шапка профиля канала + «стена» с 1–2 закреплёнными постами на обоях чата */
export function ChannelCard({ c, onMore, posts }: { c: Channel; onMore?: () => void; posts?: Post[] }) {
  const list = posts ?? c.posts
  return (
    <div className={s.card}>
      <div className={s.cardHead}>
        <ChannelAvatar c={c} size={52} />
        <div className={s.cardHeadText}>
          <div className={s.cardTitle}>
            <span className={s.ellipsis}>{c.title}</span>
            {c.verified ? <BadgeCheck size={18} className={s.verified} /> : null}
          </div>
          <div className={s.cardSubs}>{fmtSubs(c.subscribers)}</div>
        </div>
        {c.boosted ? (
          <span className={s.boostChip}>
            <Zap size={12} /> Буст
          </span>
        ) : null}
      </div>
      <p className={s.about}>{c.about}</p>
      <div className={s.wall}>
        {list.slice(0, 2).map((p) => (
          <PostBubble key={p.id} post={p} title={c.title} clamp />
        ))}
      </div>
      {onMore ? (
        <button type="button" className={s.more} onClick={onMore}>
          <ChevronUp size={16} /> Подробнее
        </button>
      ) : null}
    </div>
  )
}

// ---------- колода со свайпом ----------

type Dir = 'left' | 'right' | 'up'

function SwipeDeck({ deck, onSwipe, onMore }: { deck: Channel[]; onSwipe: (c: Channel, d: Dir) => void; onMore: (c: Channel) => void }) {
  const topRef = useRef<HTMLDivElement>(null)
  const nextRef = useRef<HTMLDivElement>(null)
  const drag = useRef({ x: 0, y: 0, t: 0, active: false, moved: false, flying: false })
  const top = deck[0]

  const paint = (dx: number, dy: number, transition = '') => {
    const el = topRef.current
    if (!el) return
    el.style.transition = transition
    el.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx / 18}deg)`
    el.style.setProperty('--like', String(Math.max(0, Math.min(1, dx / 110))))
    el.style.setProperty('--nope', String(Math.max(0, Math.min(1, -dx / 110))))
    el.style.setProperty('--super', String(Math.max(0, Math.min(1, -dy / 130)) * (Math.abs(dx) < 80 ? 1 : 0)))
    const p = Math.min(1, Math.hypot(dx, dy) / 160)
    if (nextRef.current) {
      nextRef.current.style.transition = transition
      nextRef.current.style.transform = `scale(${0.94 + 0.06 * p}) translateY(${14 - 14 * p}px)`
    }
  }

  const fly = useCallback(
    (d: Dir) => {
      if (!top || drag.current.flying) return
      drag.current.flying = true
      const w = window.innerWidth
      const dx = d === 'left' ? -w * 1.4 : d === 'right' ? w * 1.4 : 0
      const dy = d === 'up' ? -window.innerHeight : 40
      paint(dx, dy, 'transform 300ms cubic-bezier(.2,.7,.3,1)')
      if (d === 'right' || d === 'up') hapticSuccess()
      else hapticPress()
      window.setTimeout(() => {
        drag.current.flying = false
        onSwipe(top, d)
      }, 260)
    },
    [top, onSwipe],
  )

  // сброс позиции, когда сверху новая карточка
  useEffect(() => {
    const el = topRef.current
    if (!el) return
    el.style.transition = 'none'
    el.style.transform = ''
    el.style.setProperty('--like', '0')
    el.style.setProperty('--nope', '0')
    el.style.setProperty('--super', '0')
    if (nextRef.current) {
      nextRef.current.style.transition = 'none'
      nextRef.current.style.transform = ''
    }
  }, [top?.id])

  // клавиши ← → ↑ (удобно на десктопе)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[data-open="true"]')) return
      if (e.key === 'ArrowLeft') fly('left')
      if (e.key === 'ArrowRight') fly('right')
      if (e.key === 'ArrowUp') fly('up')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fly])

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (drag.current.flying || e.button !== 0) return
    if ((e.target as HTMLElement).closest('button')) return
    drag.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, active: true, moved: false, flying: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (!drag.current.active) return
    const dx = e.clientX - drag.current.x
    const dy = e.clientY - drag.current.y
    if (Math.hypot(dx, dy) > 4) drag.current.moved = true
    paint(dx, dy, 'none')
  }
  const onUp = (e: RPointerEvent<HTMLDivElement>) => {
    if (!drag.current.active) return
    drag.current.active = false
    const dx = e.clientX - drag.current.x
    const dy = e.clientY - drag.current.y
    const dt = Math.max(1, e.timeStamp - drag.current.t)
    const vx = dx / dt
    if (dx > 110 || (vx > 0.6 && dx > 40)) return fly('right')
    if (dx < -110 || (vx < -0.6 && dx < -40)) return fly('left')
    if (dy < -140 && Math.abs(dx) < 80) return fly('up')
    paint(0, 0, 'transform 380ms cubic-bezier(.2,1.4,.4,1)')
    if (!drag.current.moved && top) onMore(top)
  }

  return (
    <div className={s.deckWrap}>
      <div className={s.deck}>
        {deck.length > 2 ? <div className={`${s.slot} ${s.third}`}><ChannelCard c={deck[2]} /></div> : null}
        {deck.length > 1 ? (
          <div ref={nextRef} key={deck[1].id} className={`${s.slot} ${s.next}`}>
            <ChannelCard c={deck[1]} />
          </div>
        ) : null}
        {top ? (
          <div
            ref={topRef}
            key={top.id}
            className={`${s.slot} ${s.top}`}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          >
            <ChannelCard c={top} onMore={() => onMore(top)} />
            <span className={`${s.stamp} ${s.stampLike}`}>ПОДПИСКА</span>
            <span className={`${s.stamp} ${s.stampNope}`}>МИМО</span>
            <span className={`${s.stamp} ${s.stampSuper}`}>★ ИЗБРАННОЕ</span>
          </div>
        ) : null}
      </div>
      <div className={s.actions}>
        <button type="button" className={`${s.act} ${s.actNope}`} aria-label="Пропустить" disabled={!top} onClick={() => fly('left')}>
          <X size={30} strokeWidth={2.6} />
        </button>
        <button type="button" className={`${s.act} ${s.actSuper}`} aria-label="В избранное" disabled={!top} onClick={() => fly('up')}>
          <Star size={22} strokeWidth={2.4} fill="currentColor" />
        </button>
        <button type="button" className={`${s.act} ${s.actLike}`} aria-label="Подписаться" disabled={!top} onClick={() => fly('right')}>
          <Check size={30} strokeWidth={2.8} />
        </button>
      </div>
    </div>
  )
}

// ---------- шторка «Подробнее» ----------

const CHANNEL_FEATURES: Array<{ id: string; title: string; text: string; icon: typeof Coins; color: string }> = [
  { id: 'points', title: 'Баллы канала', text: 'Копи за активность, трать на награды', icon: Coins, color: 'orange' },
  { id: 'ama', title: 'AMA с автором', text: 'Задай вопрос — автор ответит в эфире', icon: MessagesSquare, color: 'blue' },
  { id: 'pixel', title: 'Пиксель-батл', text: 'Общий холст подписчиков канала', icon: Grid3x3, color: 'purple' },
  { id: 'giveaway', title: 'Розыгрыши', text: 'Честный рандом среди подписчиков', icon: Megaphone, color: 'pink' },
]

export function ChannelSheet({ c, onClose, onSub }: { c: Channel | null; onClose: () => void; onSub: (c: Channel) => void }) {
  const marks = useMarks()
  return (
    <BottomSheet open={Boolean(c)} onClose={onClose}>
      {c ? (
        <div className={s.sheet}>
          <div className={s.sheetHero}>
            <ChannelAvatar c={c} size={84} />
            <div className={s.sheetTitle}>
              {c.title}
              {c.verified ? <BadgeCheck size={20} className={s.verified} /> : null}
            </div>
            <div className={s.sheetSubs}>
              @{c.username} · {fmtSubs(c.subscribers)}
            </div>
          </div>
          <div className={s.sheetBtns}>
            <button type="button" className={`${s.sheetBtn} ${marks[c.id] ? s.sheetBtnDone : ''}`} onClick={() => onSub(c)}>
              {marks[c.id] ? <Check size={22} /> : <Plus size={22} />}
              <span>{marks[c.id] ? 'Подписан' : 'Подписаться'}</span>
            </button>
            <button type="button" className={s.sheetBtn} onClick={() => openChannel(c)}>
              <Megaphone size={22} />
              <span>Открыть</span>
            </button>
            <button type="button" className={`${s.sheetBtn} ${marks[c.id] === 'star' ? s.sheetBtnDone : ''}`} onClick={() => mark(c.id, marks[c.id] === 'star' ? null : 'star')}>
              <Star size={22} />
              <span>Избранное</span>
            </button>
          </div>
          <div className={s.group}>
            <div className={s.infoRow}>
              <span className={s.infoLabel}>описание</span>
              <span>{c.about}</span>
            </div>
            <div className={s.stats}>
              <div>
                <b>{fmtViews(c.subscribers)}</b>
                <span>подписчиков</span>
              </div>
              <div>
                <b>{c.postsPerDay}</b>
                <span>поста в день</span>
              </div>
              <div>
                <b>{c.reach}%</b>
                <span>охват поста</span>
              </div>
            </div>
          </div>
          <div className={s.groupTitle}>В канале</div>
          <div className={s.features}>
            {CHANNEL_FEATURES.map((f) => {
              const Icon = f.icon
              return (
                <button key={f.id} type="button" className={s.feature} onClick={() => demoNotice('Скоро — функция в разработке')}>
                  <span className={s.featureIcon} style={{ background: `var(--tile-${f.color})` }}>
                    <Icon size={20} />
                  </span>
                  <span className={s.featureTitle}>{f.title}</span>
                  <span className={s.featureText}>{f.text}</span>
                  <span className={s.soon}>Скоро</span>
                </button>
              )
            })}
          </div>
          <div className={s.groupTitle}>Посты, которые выбрал автор</div>
          <div className={`${s.wall} ${s.wallSheet}`}>
            {c.posts.map((p) => (
              <PostBubble key={p.id} post={p} title={c.title} />
            ))}
          </div>
        </div>
      ) : null}
    </BottomSheet>
  )
}

// ---------- вкладка «Свайп» ----------

function SwipeTab({ nav }: { nav: Nav }) {
  const [topic, setTopic] = useState('Все')
  const [seen, setSeen] = useState<string[]>([])
  const [history, setHistory] = useState<string[]>([])
  const [open, setOpen] = useState<Channel | null>(null)
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null)
  const marks = useMarks()

  const deck = useMemo(() => {
    const pool = CHANNELS.filter((c) => topic === 'Все' || c.topic === topic)
    // буст — выше в колоде
    return pool.filter((c) => !seen.includes(c.id)).sort((a, b) => Number(Boolean(b.boosted)) - Number(Boolean(a.boosted)))
  }, [topic, seen])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 1600)
    return () => window.clearTimeout(t)
  }, [toast])

  const onSwipe = useCallback((c: Channel, d: Dir) => {
    setSeen((x) => [...x, c.id])
    setHistory((h) => [...h, c.id])
    if (d === 'right') {
      mark(c.id, 'sub')
      setToast({ text: `Подписка: ${c.title}`, key: Date.now() })
      openChannel(c)
    } else if (d === 'up') {
      mark(c.id, 'star')
      setToast({ text: `⭐ ${c.title} — в избранном`, key: Date.now() })
    }
  }, [])

  const undo = () => {
    const last = history[history.length - 1]
    if (!last) return
    hapticPress()
    setHistory((h) => h.slice(0, -1))
    setSeen((x) => x.filter((id) => id !== last))
    if (store.marks[last]) mark(last, null)
  }

  return (
    <div className={s.swipeScreen}>
      <header className={s.topBar}>
        <button type="button" className={s.round} aria-label="Вернуть" disabled={!history.length} onClick={undo}>
          <RotateCcw size={19} />
        </button>
        <div className={s.topTitle}>
          <span>Свайп каналов</span>
          <small>{DEMO ? 'макет · каналы вымышлены' : `${deck.length} в колоде`}</small>
        </div>
        <button type="button" className={s.round} aria-label="Добавить свой канал" onClick={() => nav.push({ name: 'addchannel' })}>
          <Plus size={21} />
        </button>
      </header>
      <div className={s.topics}>
        {TOPICS.map((t) => (
          <button key={t} type="button" className={`${s.topic} ${t === topic ? s.topicOn : ''}`} onClick={() => setTopic(t)}>
            {t}
          </button>
        ))}
      </div>
      {deck.length ? (
        <SwipeDeck deck={deck} onSwipe={onSwipe} onMore={setOpen} />
      ) : (
        <div className={s.emptyDeck}>
          <span className={s.emptyEmoji}>🎉</span>
          <b>Каналы на сегодня закончились</b>
          <span>Подписок: {Object.values(marks).length}. Новые каналы появятся завтра.</span>
          <button type="button" className={s.pill} onClick={() => setSeen([])}>
            <RotateCcw size={16} /> Посмотреть ещё раз
          </button>
        </div>
      )}
      {toast ? (
        <div key={toast.key} className={s.toast}>
          {toast.text}
        </div>
      ) : null}
      <ChannelSheet
        c={open}
        onClose={() => setOpen(null)}
        onSub={(c) => {
          const was = store.marks[c.id]
          mark(c.id, was ? null : 'sub')
          if (!was) openChannel(c)
        }}
      />
    </div>
  )
}

// ---------- вкладка «Мои каналы» ----------

function MineTab({ nav }: { nav: Nav }) {
  const marks = useMarks()
  const [open, setOpen] = useState<Channel | null>(null)
  const subs = CHANNELS.filter((c) => marks[c.id])
  const shown = subs.length ? subs : CHANNELS.slice(0, 3)
  return (
    <div className={s.listScreen}>
      <h1 className={s.largeTitle}>Мои каналы</h1>
      <div className={s.groupTitle}>Мой канал</div>
      <div className={s.list}>
        <button type="button" className={s.row} onClick={() => nav.push({ name: 'addchannel' })}>
          <span className={s.rowPlus}>
            <Plus size={22} />
          </span>
          <span className={s.rowText}>
            <span className={s.rowTitle} style={{ color: 'var(--link)' }}>
              Добавить свой канал в свайп
            </span>
            <span className={s.rowSub}>Бот-админ, 1–2 поста и буст за Stars</span>
          </span>
          <ChevronRight size={18} className={s.rowChevron} />
        </button>
      </div>
      <div className={s.groupTitle}>{subs.length ? `Подписки из свайпа · ${subs.length}` : 'Подписки из свайпа · пример'}</div>
      <div className={s.list}>
        {shown.map((c) => (
          <button key={c.id} type="button" className={s.row} onClick={() => setOpen(c)}>
            <ChannelAvatar c={c} size={44} />
            <span className={s.rowText}>
              <span className={s.rowTitle}>
                <span className={s.ellipsis}>{c.title}</span>
                {(marks[c.id] ?? (subs.length ? 'sub' : c.id === 'kod' ? 'star' : 'sub')) === 'star' ? <Star size={14} className={s.rowStar} fill="currentColor" /> : null}
              </span>
              <span className={s.rowSub}>{fmtSubs(c.subscribers)}</span>
            </span>
            <span className={s.rowValue}>{c.topic}</span>
            <ChevronRight size={18} className={s.rowChevron} />
          </button>
        ))}
      </div>
      <p className={s.footnote}>Свайпай вправо — канал попадёт сюда. ⭐ — в избранное, автор увидит, что тебе очень понравилось.</p>
      <ChannelSheet c={open} onClose={() => setOpen(null)} onSub={(c) => mark(c.id, store.marks[c.id] ? null : 'sub')} />
    </div>
  )
}

// ---------- таб-бар (как в Telegram iOS) ----------

export type HomeTab = 'swipe' | 'mine' | 'more'

const TABS: Array<{ id: HomeTab; label: string; icon: typeof Heart }> = [
  { id: 'swipe', label: 'Свайп', icon: Heart },
  { id: 'mine', label: 'Мои каналы', icon: Megaphone },
  { id: 'more', label: 'Функции', icon: LayoutGrid },
]

export function TabBar({ tab, setTab }: { tab: HomeTab; setTab: (t: HomeTab) => void }) {
  const marks = useMarks()
  const n = Object.keys(marks).length
  return (
    <nav className={s.tabBar}>
      {TABS.map((t) => {
        const Icon = t.icon
        return (
          <button
            key={t.id}
            type="button"
            className={`${s.tab} ${t.id === tab ? s.tabOn : ''}`}
            onClick={() => {
              hapticPress()
              setTab(t.id)
              window.scrollTo(0, 0)
            }}
          >
            <span className={s.tabIcon}>
              <Icon size={26} strokeWidth={t.id === tab ? 2.3 : 1.9} fill={t.id === tab && t.id === 'swipe' ? 'currentColor' : 'none'} />
              {t.id === 'mine' && n ? <span className={s.tabBadge}>{n}</span> : null}
            </span>
            <span>{t.label}</span>
          </button>
        )
      })}
    </nav>
  )
}

export function HomeTabs({ tab, setTab, nav, more }: { tab: HomeTab; setTab: (t: HomeTab) => void; nav: Nav; more: ReactNode }) {
  return (
    <>
      {tab === 'swipe' ? <SwipeTab nav={nav} /> : tab === 'mine' ? <MineTab nav={nav} /> : more}
      <TabBar tab={tab} setTab={setTab} />
    </>
  )
}

// ---------- «Добавить свой канал» ----------

const BOOSTS = [
  { id: 'd1', days: 1, stars: 50, reach: '~1 500 показов' },
  { id: 'd3', days: 3, stars: 120, reach: '~5 000 показов' },
  { id: 'd7', days: 7, stars: 250, reach: '~12 000 показов' },
]

export function AddChannel({ nav }: { nav: Nav }) {
  const [botAdmin, setBotAdmin] = useState(false)
  const [filter, setFilter] = useState<'all' | 'photo' | 'text'>('all')
  const [picked, setPicked] = useState<string[]>([MY_CHANNEL.posts[0].id, MY_CHANNEL.posts[1].id])
  const [topic, setTopic] = useState('Еда')
  const [boost, setBoost] = useState('d3')
  useMainButton({ text: 'Отправить на модерацию', visible: true, onClick: () => demoNotice('Макет: заявка не отправляется') })

  const posts = MY_CHANNEL.posts.filter((p) => filter === 'all' || p.kind === filter)
  const toggle = (id: string) => {
    hapticPress()
    setPicked((x) => (x.includes(id) ? x.filter((i) => i !== id) : x.length >= 2 ? [x[1], id] : [...x, id]))
  }
  const preview: Channel = {
    id: 'mine',
    title: MY_CHANNEL.title,
    username: MY_CHANNEL.username,
    avatar: MY_CHANNEL.avatar,
    colors: MY_CHANNEL.colors,
    subscribers: MY_CHANNEL.subscribers,
    topic,
    about: 'Пробую кофейни города и делюсь рецептами для дома.',
    postsPerDay: 1,
    reach: 40,
    boosted: true,
    posts: MY_CHANNEL.posts.filter((p) => picked.includes(p.id)),
  }
  const b = BOOSTS.find((x) => x.id === boost) ?? BOOSTS[1]

  return (
    <div className={s.listScreen}>
      <h1 className={s.largeTitle}>Свой канал</h1>
      <p className={s.lead}>Покажи канал тем, кто свайпает по твоей теме. Подписчики приходят сами — без рекламных постов.</p>

      <div className={s.groupTitle}>1 · Канал</div>
      <div className={s.list}>
        <div className={s.row}>
          <ChannelAvatar c={MY_CHANNEL} size={44} />
          <span className={s.rowText}>
            <span className={s.rowTitle}>{MY_CHANNEL.title}</span>
            <span className={s.rowSub}>
              @{MY_CHANNEL.username} · {fmtSubs(MY_CHANNEL.subscribers)}
            </span>
          </span>
          <span className={s.rowValue}>Сменить</span>
        </div>
      </div>

      <div className={s.groupTitle}>2 · Сделай @reshapsbot админом</div>
      <div className={s.list}>
        <div className={s.step}>
          <span className={s.stepNum}>1</span>
          <span>Канал → Управление → Администраторы</span>
        </div>
        <div className={s.step}>
          <span className={s.stepNum}>2</span>
          <span>«Добавить администратора» → @reshapsbot</span>
        </div>
        <div className={s.step}>
          <span className={s.stepNum}>3</span>
          <span>Права не нужны — бот только читает посты, которые ты выберешь</span>
        </div>
        <button
          type="button"
          className={`${s.rowBtn} ${botAdmin ? s.rowBtnOk : ''}`}
          onClick={() => {
            hapticSuccess()
            setBotAdmin(true)
          }}
        >
          {botAdmin ? (
            <>
              <Check size={18} /> Бот — админ канала
            </>
          ) : (
            'Добавить бота в канал'
          )}
        </button>
      </div>

      <div className={s.groupTitle}>3 · Посты для карточки · {picked.length}/2</div>
      <div className={s.segment}>
        {(
          [
            ['all', 'Все', null],
            ['photo', 'С фото', ImageIcon],
            ['text', 'Только текст', Type],
          ] as const
        ).map(([id, label, Icon]) => (
          <button key={id} type="button" className={`${s.segBtn} ${filter === id ? s.segOn : ''}`} onClick={() => setFilter(id)}>
            {Icon ? <Icon size={14} /> : null}
            {label}
          </button>
        ))}
      </div>
      <div className={s.list}>
        {posts.map((p) => {
          const on = picked.includes(p.id)
          return (
            <button key={p.id} type="button" className={s.row} onClick={() => toggle(p.id)}>
              <span className={`${s.check} ${on ? s.checkOn : ''}`}>{on ? <Check size={14} strokeWidth={3} /> : null}</span>
              {p.kind === 'photo' ? <img className={s.thumb} src={p.photo} alt="" /> : <span className={s.thumbText}>Aa</span>}
              <span className={s.rowText}>
                <span className={s.rowTitle}>
                  <span className={s.ellipsis}>{p.kind === 'text' && p.title ? p.title : p.text.split('\n')[0]}</span>
                </span>
                <span className={s.rowSub}>
                  {p.kind === 'photo' ? 'Фото + подпись' : 'Текстовый пост'} · <Eye size={12} /> {fmtViews(p.views)}
                </span>
              </span>
            </button>
          )
        })}
      </div>
      <p className={s.footnote}>Можно выбрать пост с фото или только текст — как удобнее. Карточка покажет до двух постов.</p>

      <div className={s.groupTitle}>Так увидят твой канал</div>
      <div className={s.previewWrap}>
        <ChannelCard c={preview} />
      </div>

      <div className={s.groupTitle}>4 · Тема</div>
      <div className={s.topics} style={{ padding: 0 }}>
        {TOPICS.slice(1).map((t) => (
          <button key={t} type="button" className={`${s.topic} ${t === topic ? s.topicOn : ''}`} onClick={() => setTopic(t)}>
            {t}
          </button>
        ))}
      </div>

      <div className={s.groupTitle}>5 · Буст в свайпе</div>
      <div className={s.list}>
        {BOOSTS.map((x) => (
          <button key={x.id} type="button" className={s.row} onClick={() => setBoost(x.id)}>
            <span className={`${s.radio} ${boost === x.id ? s.radioOn : ''}`} />
            <span className={s.rowText}>
              <span className={s.rowTitle}>
                {x.days} {x.days === 1 ? 'день' : x.days < 5 ? 'дня' : 'дней'} в начале колоды
              </span>
              <span className={s.rowSub}>{x.reach} по теме «{topic}»</span>
            </span>
            <span className={s.starPrice}>⭐ {x.stars}</span>
          </button>
        ))}
        <button type="button" className={s.starsBtn} onClick={() => demoNotice('Макет: оплата Stars отключена')}>
          <Zap size={18} fill="currentColor" /> Буст за {b.stars} ⭐
        </button>
      </div>
      <p className={s.footnote}>Без буста канал тоже попадает в колоду — по очереди. Буст оплачивается Telegram Stars.</p>
      {!isTelegramEnv() ? (
        <button type="button" className={s.fakeMain} onClick={() => demoNotice('Макет: заявка не отправляется')}>
          Отправить на модерацию
        </button>
      ) : null}
      <button type="button" className={s.backLink} onClick={nav.back}>
        Назад к свайпу
      </button>
    </div>
  )
}
