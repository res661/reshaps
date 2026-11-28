// «Свайп каналов» — главная Reshaps. Живая колода: каналы и чаты, которые авторы опубликовали через бота.
// Свайп вправо — подписаться / вступить (реальная t.me-ссылка), влево — мимо, вверх — ⭐ в избранное.
import { BadgeCheck, Check, ChevronRight, ChevronUp, Coins, Eye, Grid3x3, Heart, Image as ImageIcon, LayoutGrid, Megaphone, MessageCircle, MessagesSquare, Plus, RefreshCw, RotateCcw, Star, Type, Users, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import { BottomSheet } from '../../components/BottomSheet.tsx'
import { ApiError } from '../../lib/api.ts'
import { demoNotice } from '../../lib/demo.ts'
import type { DeckItem, MineState, SwipePost } from '../../lib/swipeApi.ts'
import { swipeApi } from '../../lib/swipeApi.ts'
import { getTelegram, hapticPress, hapticSuccess, isTelegramEnv, useMainButton } from '../../lib/telegram.ts'
import type { Nav } from './Reshaps.tsx'
import type { Channel, Post } from './swipeData.ts'
import { TOPICS, fmtMembers, fmtSubs, fmtViews } from './swipeData.ts'
import s from './swipe.module.css'

export function fromDeck(d: DeckItem): Channel {
  return {
    id: d.id,
    kind: d.kind,
    title: d.title,
    username: d.username ?? '',
    avatar: d.avatarLetter,
    avatarUrl: d.avatar,
    colors: d.colors,
    subscribers: d.members,
    topic: d.topic,
    about: d.about,
    rules: d.rules,
    tags: d.tags,
    vibe: d.vibe,
    postsPerDay: 0,
    reach: 0,
    posts: d.posts as Post[],
    joinUrl: d.joinUrl,
    joinLabel: d.joinLabel,
    demo: d.demo,
  }
}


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
  if (c.demo || !c.joinUrl) {
    demoNotice(c.demo ? 'Это пример, не настоящий канал' : 'Ссылка для вступления пока недоступна')
    return
  }
  const url = c.joinUrl
  const tg = getTelegram()
  if (tg?.openTelegramLink && isTelegramEnv()) tg.openTelegramLink(url)
  else window.open(url, '_blank')
}

// ---------- мелкие части в стиле Telegram ----------

export function ChannelAvatar({ c, size = 48 }: { c: Pick<Channel, 'avatar' | 'colors' | 'avatarUrl'>; size?: number }) {
  return (
    <span className={s.avatar} style={{ width: size, height: size, fontSize: size * 0.44, background: `linear-gradient(180deg, ${c.colors[0]}, ${c.colors[1]})` }} aria-hidden>
      {c.avatarUrl ? <img src={c.avatarUrl} alt="" draggable={false} /> : c.avatar}
    </span>
  )
}

function Face({ item, onMore }: { item: Channel; onMore?: () => void }) {
  return item.kind === 'group' ? <GroupCard c={item} onMore={onMore} /> : <ChannelCard c={item} onMore={onMore} />
}

/** Карточка группы/чата — не «стена постов», а сообщество: люди, атмосфера, правила, вход. */
export function GroupCard({ c, onMore }: { c: Channel; onMore?: () => void }) {
  return (
    <div className={`${s.card} ${s.groupCard}`}>
      <div className={s.groupHero}>
        <ChannelAvatar c={c} size={76} />
        <div className={s.cardTitle} style={{ marginTop: 10, justifyContent: 'center' }}>
          <span className={s.ellipsis}>{c.title}</span>
        </div>
        <div className={s.groupMeta}>
          <Users size={14} /> {fmtMembers(c.subscribers)}
          {c.vibe ? <span className={s.dotSep}>·</span> : null}
          {c.vibe ? <span>{c.vibe}</span> : null}
        </div>
        {c.topic ? <span className={s.topicChip}>{c.topic}</span> : null}
      </div>
      {c.about ? <p className={s.groupAbout}>{c.about}</p> : null}
      {c.tags?.length ? (
        <div className={s.tags}>
          {c.tags.map((t) => (
            <span key={t} className={s.tag}>
              #{t}
            </span>
          ))}
        </div>
      ) : null}
      {c.rules ? (
        <div className={s.rules}>
          <div className={s.rulesLabel}>Правила</div>
          <div>{c.rules}</div>
        </div>
      ) : null}
      <div className={s.groupJoin}>
        <span className={s.joinHint}>Вступить — свайп вправо или кнопка ✓</span>
      </div>
      {onMore ? (
        <button type="button" className={s.more} onClick={onMore}>
          <ChevronUp size={16} /> Подробнее
        </button>
      ) : null}
    </div>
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
        {c.demo ? <span className={s.demoChip}>пример</span> : c.boosted ? <span className={s.boostChip}>Буст</span> : null}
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
        {deck.length > 2 ? <div className={`${s.slot} ${s.third}`}><Face item={deck[2]} /></div> : null}
        {deck.length > 1 ? (
          <div ref={nextRef} key={deck[1].id} className={`${s.slot} ${s.next}`}>
            <Face item={deck[1]} />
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
            <Face item={top} onMore={() => onMore(top)} />
            <span className={`${s.stamp} ${s.stampLike}`}>{top.kind === "group" ? "ВСТУПИТЬ" : "ПОДПИСКА"}</span>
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
  const group = c?.kind === 'group'
  const join = c?.joinLabel ?? (group ? 'Вступить' : 'Подписаться')
  const joined = c ? marks[c.id] : undefined
  return (
    <BottomSheet open={Boolean(c)} onClose={onClose}>
      {c ? (
        <div className={s.sheet}>
          <div className={s.sheetHero}>
            <ChannelAvatar c={c} size={84} />
            <div className={s.sheetTitle}>
              {c.title}
              {c.verified ? <BadgeCheck size={20} className={s.verified} /> : null}
              {c.demo ? <span className={s.demoChip}>пример</span> : null}
            </div>
            <div className={s.sheetSubs}>
              {c.username ? `@${c.username} · ` : ''}
              {group ? fmtMembers(c.subscribers) : fmtSubs(c.subscribers)}
              {c.vibe ? ` · ${c.vibe}` : ''}
            </div>
          </div>
          <div className={s.sheetBtns}>
            <button type="button" className={`${s.sheetBtn} ${joined ? s.sheetBtnDone : ''}`} onClick={() => onSub(c)}>
              {joined ? <Check size={22} /> : <Plus size={22} />}
              <span>{joined ? (group ? 'Вы в чате' : 'Подписан') : join}</span>
            </button>
            <button type="button" className={s.sheetBtn} onClick={() => openChannel(c)}>
              {group ? <Users size={22} /> : <Megaphone size={22} />}
              <span>Открыть</span>
            </button>
            <button type="button" className={`${s.sheetBtn} ${joined === 'star' ? s.sheetBtnDone : ''}`} onClick={() => mark(c.id, joined === 'star' ? null : 'star')}>
              <Star size={22} />
              <span>Избранное</span>
            </button>
          </div>
          <div className={s.group}>
            {c.about ? (
              <div className={s.infoRow}>
                <span className={s.infoLabel}>описание</span>
                <span>{c.about}</span>
              </div>
            ) : null}
            {c.rules ? (
              <div className={s.infoRow}>
                <span className={s.infoLabel}>правила</span>
                <span>{c.rules}</span>
              </div>
            ) : null}
            {c.tags?.length ? (
              <div className={s.infoRow}>
                <span className={s.infoLabel}>теги</span>
                <span>{c.tags.map((x) => `#${x}`).join('  ')}</span>
              </div>
            ) : null}
            <div className={s.stats}>
              <div>
                <b>{fmtViews(c.subscribers)}</b>
                <span>{group ? 'участников' : 'подписчиков'}</span>
              </div>
              <div>
                <b>{c.topic || '—'}</b>
                <span>тема</span>
              </div>
              <div>
                <b>{group ? c.vibe ?? 'чат' : `${c.posts.length}`}</b>
                <span>{group ? 'атмосфера' : 'постов в карточке'}</span>
              </div>
            </div>
          </div>
          {group ? null : (
            <>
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
            </>
          )}
          {c.posts.length ? (
            <>
              <div className={s.groupTitle}>{group ? 'От автора' : 'Посты, которые выбрал автор'}</div>
              <div className={`${s.wall} ${s.wallSheet}`}>
                {c.posts.map((p) => (
                  <PostBubble key={p.id} post={p} title={c.title} />
                ))}
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </BottomSheet>
  )
}

// ---------- вкладка «Свайп» ----------

export function SwipeTab({ nav }: { nav: Nav }) {
  const [topic, setTopic] = useState('Все')
  const [items, setItems] = useState<Channel[]>([])
  const [demo, setDemo] = useState(false)
  const [load, setLoad] = useState<'ok' | 'wait' | 'auth' | 'err'>('wait')
  const [seen, setSeen] = useState<string[]>([])
  const [history, setHistory] = useState<string[]>([])
  const [open, setOpen] = useState<Channel | null>(null)
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null)
  useMarks()

  const loadDeck = useCallback(async () => {
    try {
      const r = await swipeApi<{ items: DeckItem[]; demo: boolean }>(`/api/swipe/deck?topic=${encodeURIComponent(topic)}`)
      setItems(r.items.map(fromDeck))
      setDemo(r.demo)
      setLoad('ok')
    } catch (err) {
      setLoad(err instanceof ApiError && err.status === 401 ? 'auth' : 'err')
    }
  }, [topic])

  useEffect(() => {
    void loadDeck()
  }, [loadDeck])

  const deck = useMemo(() => items.filter((c) => !seen.includes(c.id)), [items, seen])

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
      setToast({ text: `${c.kind === 'group' ? 'Вступить' : 'Подписка'}: ${c.title}`, key: Date.now() })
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
          <small>{demo ? 'пока пусто · показаны примеры' : load === 'ok' ? `${deck.length} в колоде` : ' '}</small>
        </div>
        <button type="button" className={s.round} aria-label="Добавить свой канал" onClick={() => nav.push({ name: 'addchannel' })}>
          <Plus size={21} />
        </button>
      </header>
      <div className={s.topics}>
        {TOPICS.map((t) => (
          <button key={t} type="button" className={`${s.topic} ${t === topic ? s.topicOn : ''}`} onClick={() => { setTopic(t); setSeen([]); setHistory([]) }}>
            {t}
          </button>
        ))}
      </div>
      {load === 'wait' ? (
        <div className={s.emptyDeck}>Загружаю колоду…</div>
      ) : load === 'auth' ? (
        <div className={s.emptyDeck}>
          <b>Открой Reshaps в Telegram</b>
          <span>Кнопка «Reshaps» в чате с @reshapsbot — так мы узнаём, что это ты.</span>
        </div>
      ) : load === 'err' ? (
        <div className={s.emptyDeck}>
          <b>Не получилось загрузить</b>
          <button type="button" className={s.pill} onClick={() => void loadDeck()}>Повторить</button>
        </div>
      ) : deck.length ? (
        <SwipeDeck deck={deck} onSwipe={onSwipe} onMore={setOpen} />
      ) : (
        <div className={s.emptyDeck}>
          <span className={s.emptyEmoji}>🎉</span>
          <b>На сегодня всё</b>
          <span>Просмотрено: {seen.length}. Новые карточки появятся, когда авторы их опубликуют.</span>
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

export function MineTab({ nav }: { nav: Nav }) {
  const marks = useMarks()
  const [open, setOpen] = useState<Channel | null>(null)
  const [items, setItems] = useState<Channel[]>([])
  useEffect(() => {
    void swipeApi<{ items: DeckItem[] }>('/api/swipe/deck')
      .then((r) => setItems(r.items.filter((x) => !x.demo).map(fromDeck)))
      .catch(() => setItems([]))
  }, [])
  const saved = items.filter((c) => marks[c.id])
  const shown = saved.length ? saved : items.slice(0, 8)
  return (
    <div className={s.listScreen}>
      <h1 className={s.largeTitle}>Мои каналы</h1>
      <div className={s.groupTitle}>Свой канал или чат</div>
      <div className={s.list}>
        <button type="button" className={s.row} onClick={() => nav.push({ name: 'addchannel' })}>
          <span className={s.rowPlus}>
            <Plus size={22} />
          </span>
          <span className={s.rowText}>
            <span className={s.rowTitle} style={{ color: 'var(--link)' }}>
              Добавить канал или группу
            </span>
            <span className={s.rowSub}>Сделай @reshapsbot админом, выбери посты и опубликуй</span>
          </span>
          <ChevronRight size={18} className={s.rowChevron} />
        </button>
      </div>
      <div className={s.groupTitle}>{saved.length ? `Из свайпа · ${saved.length}` : items.length ? 'Из колоды' : 'Пока пусто'}</div>
      {shown.length ? (
        <div className={s.list}>
          {shown.map((c) => (
            <button key={c.id} type="button" className={s.row} onClick={() => setOpen(c)}>
              <ChannelAvatar c={c} size={44} />
              <span className={s.rowText}>
                <span className={s.rowTitle}>
                  <span className={s.ellipsis}>{c.title}</span>
                  {marks[c.id] === 'star' ? <Star size={14} className={s.rowStar} fill="currentColor" /> : null}
                </span>
                <span className={s.rowSub}>{c.kind === 'group' ? fmtMembers(c.subscribers) : fmtSubs(c.subscribers)}</span>
              </span>
              <span className={s.rowValue}>{c.kind === 'group' ? 'Чат' : c.topic}</span>
              <ChevronRight size={18} className={s.rowChevron} />
            </button>
          ))}
        </div>
      ) : (
        <p className={s.footnote}>Свайпай вправо — канал или чат попадёт сюда.</p>
      )}
      <p className={s.footnote}>⭐ — в избранное. Подписка и вход открывают настоящую ссылку Telegram.</p>
      <ChannelSheet c={open} onClose={() => setOpen(null)} onSub={(c) => { const was = store.marks[c.id]; mark(c.id, was ? null : 'sub'); if (!was) openChannel(c) }} />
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

export function AddChannel({ nav }: { nav: Nav }) {
  const [mine, setMine] = useState<MineState | null>(null)
  const [load, setLoad] = useState<'ok' | 'wait' | 'auth' | 'err'>('wait')
  const [pick, setPick] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'photo' | 'text'>('all')
  const [picked, setPicked] = useState<string[]>([])
  const [topic, setTopic] = useState('Другое')
  const [about, setAbout] = useState('')
  const [rules, setRules] = useState('')
  const [tags, setTags] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [err, setErr] = useState('')

  const seenIds = useRef<Set<string> | null>(null)

  const applyMine = useCallback((r: MineState) => {
    const prevIds = seenIds.current
    const first = prevIds === null
    const nextIds = new Set(r.chats.map((c) => c.id))
    seenIds.current = nextIds
    setMine(r)
    setLoad('ok')
    if (!first) {
      const fresh = r.chats.filter((c) => !prevIds.has(c.id))
      if (fresh.length) setPick((cur) => cur ?? fresh[0].id)
    }
  }, [])

  const reload = useCallback(async (silent = false) => {
    if (!silent) setLoad('wait')
    try {
      const r = await swipeApi<MineState>('/api/swipe/mine')
      applyMine(r)
    } catch (e) {
      if (!silent) setLoad(e instanceof ApiError && e.status === 401 ? 'auth' : 'err')
    }
  }, [applyMine])

  useEffect(() => {
    void reload()
  }, [reload])

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') void reload(true)
    }
    const id = window.setInterval(tick, 2500)
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('focus', tick)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
      window.removeEventListener('focus', tick)
    }
  }, [reload])

  const openTg = (url: string) => {
    hapticPress()
    const tg = getTelegram()
    if (tg?.openTelegramLink && isTelegramEnv()) tg.openTelegramLink(url)
    else window.open(url, '_blank')
  }

  const bot = mine?.bot || 'reshapsbot'
  const addChannelUrl = mine?.addChannel || `https://t.me/${bot}?startchannel&admin=post_messages+invite_users`
  const addGroupUrl = mine?.addGroup || `https://t.me/${bot}?startgroup&admin=invite_users`

  const chat = mine?.chats.find((c) => c.id === pick) ?? null
  const pool: SwipePost[] = chat
    ? [...(chat.listingPosts ?? []), ...(chat.preview ?? []), ...chat.posts, ...(mine?.forwards ?? [])].filter((p, i, a) => a.findIndex((x) => x.id === p.id) === i)
    : []
  const posts = pool.filter((p) => filter === 'all' || p.kind === filter)

  useEffect(() => {
    if (!chat) return
    setTopic(chat.topic ?? 'Другое')
    setAbout(chat.about)
    setPicked((chat.listingPosts ?? []).map((p) => p.id))
    setRules('')
    setTags('')
    setErr('')
    setDone('')
  }, [chat?.id])

  const toggle = (id: string) => {
    hapticPress()
    setPicked((x) => (x.includes(id) ? x.filter((i) => i !== id) : x.length >= 2 ? [x[1], id] : [...x, id]))
  }

  const publish = async () => {
    if (!chat) return
    setBusy(true)
    setErr('')
    try {
      await swipeApi(`/api/swipe/chat/${chat.id}`, {
        topic,
        about,
        rules: chat.kind === 'group' ? rules : undefined,
        tags: chat.kind === 'group' ? tags.split(/[,#]/).map((x) => x.trim()).filter(Boolean) : [],
        posts: picked,
      })
      hapticSuccess()
      setDone('Опубликовано. С другого аккаунта карточка появится в колоде.')
      await reload()
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0
      setErr(status === 400 ? 'Нужны 1–2 поста для канала, тема и ссылка для вступления (username или право приглашать у бота).' : status === 403 ? 'Бот больше не админ или ты не админ этого чата.' : 'Не получилось опубликовать. Попробуй ещё раз.')
    } finally {
      setBusy(false)
    }
  }

  const stickyText = chat ? (chat.published ? 'Обновить в свайпе' : 'Опубликовать в свайпе') : 'Обновить список'
  const onSticky = () => {
    if (chat) void publish()
    else void swipeApi<MineState>('/api/swipe/refresh', {}).then((r) => applyMine(r)).catch(() => void reload())
  }
  // нативная MainButton на iOS даёт серую подложку над кнопкой — рисуем свою полосу
  useMainButton({ text: stickyText, visible: false, enabled: false, onClick: onSticky })

  if (load === 'wait' && !mine) {
    return (
      <div className={s.listScreen}>
        <h1 className={s.largeTitle}>Свой канал/чат</h1>
        <p className={s.lead}>Загружаю чаты, где бот админ…</p>
      </div>
    )
  }
  if (load === 'auth') {
    return (
      <div className={s.listScreen}>
        <h1 className={s.largeTitle}>Свой канал/чат</h1>
        <p className={s.lead}>Открой приложение из Telegram — кнопка «Reshaps» в чате с @reshapsbot.</p>
        <button type="button" className={s.backLink} onClick={nav.back}>Назад к свайпу</button>
      </div>
    )
  }

  return (
    <div className={`${s.listScreen} ${s.listScreenSticky}`}>
      <div className={s.listScroll}>
      <h1 className={s.largeTitle}>Свой канал/чат</h1>
      <p className={s.lead}>Нажми «Добавить канал» или «Добавить группу» — Telegram откроет выбор чата и выдаст боту нужные права. Список обновится сам. В карточку попадут только посты, которые ты выберешь: последние из открытого канала или любые, пересланные боту.</p>

      <div className={s.groupTitle}>Добавить бота</div>
      <div className={`${s.list} ${s.addActions}`}>
        <button type="button" className={s.addBtn} onClick={() => openTg(addChannelUrl)}>
          <Megaphone size={18} /> Добавить канал
        </button>
        <button type="button" className={s.addBtn} onClick={() => openTg(addGroupUrl)}>
          <Users size={18} /> Добавить группу
        </button>
        <button
          type="button"
          className={s.rowBtn}
          onClick={() => {
            hapticPress()
            void swipeApi<MineState>('/api/swipe/refresh', {}).then((r) => applyMine(r)).catch(() => void reload())
          }}
        >
          <RefreshCw size={18} /> Обновить список
        </button>
      </div>
      <p className={s.footnote}>Можно и вручную: чат → Управление → Администраторы → @{bot}. Для канала достаточно права публиковать посты и приглашать, для группы — приглашать по ссылке.</p>

      <div className={s.groupTitle}>Где бот уже админ{mine?.chats.length ? ` · ${mine.chats.length}` : ''}</div>
      {mine?.chats.length ? (
        <div className={s.list}>
          {mine.chats.map((c) => (
            <button key={c.id} type="button" className={s.row} onClick={() => setPick(c.id)}>
              <span className={`${s.radio} ${pick === c.id ? s.radioOn : ''}`} />
              <ChannelAvatar c={{ avatar: c.avatarLetter, avatarUrl: c.avatar, colors: c.colors }} size={44} />
              <span className={s.rowText}>
                <span className={s.rowTitle}>
                  <span className={s.ellipsis}>{c.title}</span>
                </span>
                <span className={s.rowSub}>
                  {c.kind === 'group' ? 'Группа' : 'Канал'}
                  {c.username ? ' · @' + c.username : ''}
                  {c.published ? ' · в свайпе' : ''}
                </span>
              </span>
              {c.published ? <span className={s.rowValue}>опубликован</span> : null}
            </button>
          ))}
        </div>
      ) : (
        <p className={s.footnote}>Пока пусто. Нажми «Добавить канал» или «Добавить группу», выбери чат — он появится здесь сам. Если бот напишет тебе в личку, значит он уже видит чат.</p>
      )}

      {chat ? (
        <>
          <div className={s.groupTitle}>Посты для карточки · {picked.length}/2</div>
          <div className={s.segment}>
            {([['all', 'Все', null], ['photo', 'С фото', ImageIcon], ['text', 'Только текст', Type]] as const).map(([id, label, Icon]) => (
              <button key={id} type="button" className={`${s.segBtn} ${filter === id ? s.segOn : ''}`} onClick={() => setFilter(id)}>
                {Icon ? <Icon size={14} /> : null}
                {label}
              </button>
            ))}
          </div>
          {posts.length ? (
            <div className={s.list}>
              {posts.map((p) => {
                const on = picked.includes(p.id)
                return (
                  <button key={p.id} type="button" className={s.row} onClick={() => toggle(p.id)}>
                    <span className={`${s.check} ${on ? s.checkOn : ''}`}>{on ? <Check size={14} strokeWidth={3} /> : null}</span>
                    {p.kind === 'photo' && p.photo ? <img className={s.thumb} src={p.photo} alt="" /> : <span className={s.thumbText}>{p.kind === 'photo' ? '🖼' : 'Aa'}</span>}
                    <span className={s.rowText}>
                      <span className={s.rowTitle}>
                        <span className={s.ellipsis}>{p.title || p.text || (p.kind === 'photo' ? 'Фото' : 'Пост')}</span>
                      </span>
                      <span className={s.rowSub}>
                        {p.kind === 'photo' ? 'Фото + подпись' : 'Текстовый пост'} · {p.time}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          ) : (
            <p className={s.footnote}>
              {chat.kind === 'channel'
                ? (chat.username
                  ? 'Не подтянулись посты открытого канала. Перешли любой старый пост боту в личку — и выбери его здесь.'
                  : 'У закрытого канала нет публичной ленты. Перешли любой старый пост боту в личку и выбери его здесь.')
                : 'Перешли боту в личку любое старое сообщение из группы, которое хочешь показать на карточке. Чужие переписки бот не читает и не сохраняет.'}
            </p>
          )}

          <div className={s.groupTitle}>Описание и тема</div>
          <div className={s.list} style={{ padding: '8px 14px 14px' }}>
            <textarea className={s.area} rows={3} maxLength={400} value={about} onChange={(e) => setAbout(e.target.value)} placeholder="Коротко, о чём канал или чат" />
            {chat.kind === 'group' ? (
              <>
                <textarea className={s.area} rows={3} maxLength={400} value={rules} onChange={(e) => setRules(e.target.value)} placeholder="Правила чата (необязательно)" style={{ marginTop: 8 }} />
                <input className={s.input} value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Теги через запятую, например: настолки, офлайн" />
              </>
            ) : null}
          </div>
          <div className={s.topics} style={{ padding: 0 }}>
            {(mine?.topics ?? []).map((t) => (
              <button key={t} type="button" className={`${s.topic} ${t === topic ? s.topicOn : ''}`} onClick={() => setTopic(t)}>
                {t}
              </button>
            ))}
          </div>
          {!chat.username && !chat.botCanInvite ? (
            <p className={s.footnote}>Нет публичного username, и у бота нет права приглашать. Добавь право «приглашать пользователей» или задай публичную ссылку — иначе кнопку «Вступить» показать нельзя.</p>
          ) : null}
          {err ? <p className={s.err}>{err}</p> : null}
          {done ? <p className={s.ok}>{done}</p> : null}
        </>
      ) : null}

      <button type="button" className={s.backLink} onClick={nav.back}>
        Назад к свайпу
      </button>
      </div>

      {load === 'ok' ? (
        <div className={s.stickyBar}>
          <button type="button" className={s.stickyBtn} disabled={busy} onClick={onSticky}>
            {stickyText}
          </button>
        </div>
      ) : null}
    </div>
  )
}
