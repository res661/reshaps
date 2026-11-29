/** Рестайм — лента коротких постов. Раздел «Друзья» скрыт флагом. */
import { BarChart3, BellPlus, ChevronLeft, ChevronRight, Eye, Flag, Flame, Heart, ImagePlus, Info, MessageCircle, MoreHorizontal, Plus, Share, Star, Tv } from 'lucide-react'
import { createContext, memo, useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode, type TouchEvent as ReactTouchEvent } from 'react'
import { useToast } from '../../../components/useToast.ts'
import { BottomSheet } from '../../../components/BottomSheet.tsx'
import { ApiError } from '../../../lib/api.ts'
import type { ChannelPick, EtherChannel, EtherEvent, EtherPost, EtherReaction, EtherState, EtherStory, FeedSort } from '../../../lib/etherApi.ts'
import { etherApi } from '../../../lib/etherApi.ts'
import type { PulseFriend, PulseState } from '../../../lib/pulseApi.ts'
import { pulseApi } from '../../../lib/pulseApi.ts'
import {
  getInitData,
  getTelegram,
  hapticNotification,
  hapticImpact,
  hapticPress,
  hapticSelect,
  hapticSuccess,
  inviteFriend,
  isTelegramEnv,
  openStarsInvoice,
  openTelegramLink,
  useBackButton,
  useMainButton,
  useSettingsButton,
} from '../../../lib/telegram.ts'
import type { Nav } from '../Reshaps.tsx'
import { Explainer } from './Explainer.tsx'
import { NoticesSheet } from './Notices.tsx'
import { Profile } from './Profile.tsx'
import { Dissolve } from './Dissolve.tsx'
import { Island, MorphSheet } from './Island.tsx'
import { ReactIsland } from './ReactIsland.tsx'
import { MenuIsland, type MenuItem } from './MenuIsland.tsx'
import { ShareArrow } from './icons.tsx'
import { Album, PostMedia } from './Media.tsx'
import { Poll } from './Poll.tsx'
import { LandingSheet, ShareSheet, deepPostId } from './Share.tsx'
import { isNegativeReaction, leftLabel, lifeTint, optimisticReact, pickDefault, splitReactions, swipeAction, SWIPE_TRIGGER, topReactions } from './format.ts'
import { readFeedCache, readPref, writeFeedCache, writePref } from './cache.ts'
import { Burst, PullIndicator, RollCount, SkeletonCard, lowEnd, markPerfClass, reducedMotion, useEvent, useFlip, usePullToRefresh, useVisibleTick } from './fx.tsx'
import { SendArrow } from './icons.tsx'
import s from './pulse.module.css'


const REPORT_REASONS = [
  { id: 'spam', label: 'Спам' },
  { id: 'abuse', label: 'Оскорбления/травля' },
  { id: 'adult', label: '18+' },
  { id: 'violence', label: 'Насилие' },
  { id: 'fraud', label: 'Мошенничество' },
  { id: 'privacy', label: 'Личные данные' },
  { id: 'other', label: 'Другое' },
] as const

const SIGNALS = [
  { kind: 'sticker' as const, emoji: '✨', label: 'Вспышка' },
  { kind: 'poke' as const, emoji: '📡', label: 'Импульс' },
  { kind: 'pat' as const, emoji: '🪐', label: 'Притяжение' },
]

function rainFor(kind: string) {
  if (kind === 'pat') return ['🪐', '✨', '💛', '🪐']
  if (kind === 'poke') return ['📡', '✨', '⚡', '💫']
  return ['✨', '✦', '🌟', '✨']
}

/** Открыть пост отдельной страницей (комментарии). Даёт PulseApp; в самой странице — null. */
const LOW_END = lowEnd()
const FEED_CHUNK = 10

const OpenPost = createContext<((id: string) => void) | null>(null)

/** Аноним — серый круг с белым «?», как на карточке для шеринга. */
function AnonAvatar({ size = 'sm' }: { size?: 'sm' | 'md' }) {
  return <span className={`${s.avatar} ${size === 'sm' ? s.avSm : ''} ${s.anonAv}`} aria-label="Аноним" data-testid="anon-avatar">?</span>
}

function commentWord(n: number) {
  const a = n % 100
  const b = n % 10
  if (a > 10 && a < 20) return 'комментариев'
  if (b === 1) return 'комментарий'
  if (b > 1 && b < 5) return 'комментария'
  return 'комментариев'
}

function compactViews(n: number) {
  if (n < 1000) return String(n)
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace('.', ',').replace(/,0$/, '')}K`
  if (n < 1_000_000) return `${Math.floor(n / 1000)}K`
  return `${(n / 1_000_000).toFixed(1).replace('.', ',').replace(/,0$/, '')}M`
}

function timeAgo(ts: number) {
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (sec < 45) return 'только что'
  if (sec < 3600) return `${Math.floor(sec / 60)} мин назад`
  if (sec < 86400) return `~${Math.floor(sec / 3600)} ч назад`
  const d = Math.floor(sec / 86400)
  return d === 1 ? 'вчера' : `${d} дн назад`
}

export function Avatar({
  name,
  letter,
  colors,
  photoUrl,
  size = 'md',
  presence,
  className,
}: {
  name: string
  letter: string
  colors: [string, string]
  photoUrl?: string
  size?: 'sm' | 'md' | 'lg'
  presence?: string
  className?: string
}) {
  const [failed, setFailed] = useState(false)
  const cls = `${s.avatar} ${size === 'lg' ? s.avLg : size === 'sm' ? s.avSm : ''} ${className ?? ''}`
  const src = !failed && photoUrl ? photoUrl : undefined
  const body = src ? (
    <img className={cls} src={src} alt={name} onError={() => setFailed(true)} />
  ) : (
    <span className={cls} style={{ background: `linear-gradient(145deg, ${colors[0]}, ${colors[1]})` }}>{letter}</span>
  )
  const show = presence && presence !== 'invisible' && presence !== 'offline'
  if (!show) return body
  const kind = presence === 'idle' ? s.badgeIdle : presence === 'dnd' ? s.badgeDnd : s.badgeOnline
  return (
    <span className={s.avWrap}>
      {body}
      <i className={`${s.badge} ${kind}`} aria-hidden>{presence === 'idle' ? '❚' : presence === 'dnd' ? '−' : ''}</i>
    </span>
  )
}

function InfoTitle({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className={s.titleRow}>
        <h1 className={s.title}>{title}</h1>
        <button type="button" className={s.infoBtn} aria-label="О разделе" onClick={() => { hapticPress(); setOpen(true) }}>
          <Info size={16} strokeWidth={1.7} />
        </button>
      </div>
      {open ? (
        <BottomSheet open title={title} onClose={() => setOpen(false)}>
          <div className={s.hint} style={{ fontSize: 16, lineHeight: 1.45, color: 'inherit' }}>{children}</div>
        </BottomSheet>
      ) : null}
    </>
  )
}

function RichText({ text }: { text: string }) {
  const parts = text.split(/(@[A-Za-z0-9_]{3,32})/g)
  return (
    <>
      {parts.map((p, i) => (p.startsWith('@') ? <span key={i} className={s.mention}>{p}</span> : <span key={i}>{p}</span>))}
    </>
  )
}

export function PulseApp({ nav, friends = false }: { nav: Nav; friends?: boolean }) {
  const [tab, setTab] = useState<'friends' | 'ether'>('ether')
  const [data, setData] = useState<PulseState | null>(null)
  const [feed, setFeed] = useState<EtherState | null>(() => readFeedCache('new'))
  const [sort, setSort] = useState<FeedSort>('new')
  const [load, setLoad] = useState<'ok' | 'wait' | 'auth' | 'err'>('wait')
  const [view, setView] = useState<
    | { name: 'home' }
    | { name: 'friend'; id: number }
    | { name: 'channels' }
    | { name: 'add' }
    | { name: 'profile' }
    | { name: 'post'; id: string }
  >({ name: 'home' })
  const [flashes, setFlashes] = useState<Record<string, 'extend' | 'burn'>>({})
  const seenEvents = useRef(new Set<string>())
  const primedEvents = useRef(false)
  const deepPost = useRef<string | null>(null)
  const [landing, setLanding] = useState<string | null>(null)
  const { showToast: rootToast } = useToast()
  const [compose, setCompose] = useState(false)
  const [composeOrigin, setComposeOrigin] = useState<DOMRect | null>(null)
  const [activity, setActivity] = useState(false)
  const [explainer, setExplainer] = useState(false)
  const [rain, setRain] = useState<string[] | null>(null)
  const [tick, setTick] = useState(0)

  useMainButton({ text: '', visible: false, onClick: () => {} })
  useEffect(() => markPerfClass(), [])
  // «Как это работает» — ещё и в родном меню Telegram (⋯ → Настройки)
  useSettingsButton(() => setExplainer(true))
  useBackButton(view.name !== 'home' || compose || activity || explainer, () => {
    if (compose) setCompose(false)
    else if (activity) setActivity(false)
    else if (explainer) setExplainer(false)
    else setView({ name: 'home' })
  })

  const reloadPulse = useCallback(async (open = false) => {
    const r = open
      ? await pulseApi<PulseState>('/api/pulse/open', {})
      : await pulseApi<PulseState>('/api/pulse')
    setData(r)
    const pending = r.justOpened?.pings?.length ? r.justOpened.pings : r.pendingPings
    if (open && pending?.length) {
      hapticNotification('success')
      setRain(rainFor(pending[0].kind))
      window.setTimeout(() => setRain(null), 1400)
    }
    return r
  }, [])

  const applyEvents = useCallback((events?: EtherEvent[]) => {
    if (!events?.length) return
    if (!primedEvents.current) {
      for (const e of events) seenEvents.current.add(e.id)
      primedEvents.current = true
      return
    }
    const next: Record<string, 'extend' | 'burn'> = {}
    for (const e of events) {
      if (seenEvents.current.has(e.id)) continue
      seenEvents.current.add(e.id)
      next[e.postId] = e.kind
    }
    if (!Object.keys(next).length) return
    setFlashes((prev) => ({ ...prev, ...next }))
    window.setTimeout(() => {
      setFlashes((prev) => {
        const copy = { ...prev }
        for (const id of Object.keys(next)) delete copy[id]
        return copy
      })
    }, 1600)
  }, [])

  const reloadEther = useCallback(async (next?: FeedSort) => {
    const q = next ?? sort
    const r = await etherApi<EtherState>(`/api/ether?sort=${q}`)
    applyEvents(r.events)
    setFeed(r)
    writeFeedCache(q, r)
    return r
  }, [sort, applyEvents])

  useEffect(() => {
    void (async () => {
      try {
        await reloadPulse(true)
        setLoad('ok')
      } catch (e) {
        setLoad(e instanceof ApiError && e.status === 401 ? 'auth' : 'err')
      }
    })()
    const start = getTelegram()?.initDataUnsafe?.start_param ?? new URLSearchParams(window.location.search).get('startapp') ?? ''
    const deep = deepPostId(start, new URLSearchParams(window.location.search).get('post'))
    if (deep) setLanding(deep)
    if (start.startsWith('inv_')) {
      void pulseApi('/api/pulse/invite', { code: start }).then(() => reloadPulse()).catch(() => {})
    }
  }, [reloadPulse])

  useEffect(() => {
    if (tab !== 'ether' && view.name !== 'channels' && view.name !== 'profile' && view.name !== 'post') return
    void reloadEther().catch(() => {})
  }, [tab, view.name, reloadEther])

  useEffect(() => {
    const tickPoll = () => {
      if (document.hidden) return
      if (tab !== 'ether') return
      if (view.name !== 'home' && view.name !== 'channels' && view.name !== 'profile' && view.name !== 'post') return
      void reloadEther().catch(() => {})
    }
    const id = window.setInterval(tickPoll, 3500)
    document.addEventListener('visibilitychange', tickPoll)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', tickPoll)
    }
  }, [tab, view.name, reloadEther])

  // Секундный тик нужен только экранам с живыми счётчиками вне карточек (друг, черновик).
  // Лента сама перерисовывает видимые карточки — без перерисовки всего дерева каждую секунду.
  const needTick = compose || view.name === 'friend'
  useEffect(() => {
    if (!needTick) return
    const id = window.setInterval(() => setTick((n) => n + 1), 1000)
    return () => window.clearInterval(id)
  }, [needTick])
  const openPost = useCallback((id: string) => setView({ name: 'post', id }), [])
  const onInfo = useEvent(() => setExplainer(true))
  const onSort = useEvent((v: FeedSort) => { setSort(v); const c = readFeedCache(v); if (c) setFeed({ ...c, sort: v }); void reloadEther(v) })
  const onRefresh = useEvent(() => reloadEther())
  const onComposeOpen = useEvent(() => setCompose(true))

  if (deepPost.current && feed?.posts.some((x) => x.id === deepPost.current)) {
    const id = deepPost.current
    deepPost.current = null
    window.setTimeout(() => {
      const el = document.getElementById(`post-${id}`)
      if (!el) return
      el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' })
      el.animate?.([{ boxShadow: '0 0 0 0 rgba(0,122,255,0.45)' }, { boxShadow: '0 0 0 10px rgba(0,122,255,0)' }], { duration: 1100, delay: 350 })
    }, 120)
  }
  if (load === 'wait' && !data && !feed) {
    return (
      <div className={s.shell}>
        <div className={s.page} data-testid="loading">
          <img className={s.loadLogo} src="/logo-mark.png" alt="Reshaps" />
          <SkeletonCard i={0} /><SkeletonCard i={1} /><SkeletonCard i={2} />
        </div>
      </div>
    )
  }
  if (load === 'auth' || (load === 'err' && !data && !feed)) {
    return (
      <div className={s.shell}>
        <div className={s.page}>
          <h1 className={s.title}>Рестайм</h1>
          <p className={s.hint}>{load === 'auth' ? 'Открой приложение из Telegram — кнопка «Reshaps» в чате с ботом.' : 'Не получилось загрузить. Открой снова.'}</p>
        </div>
      </div>
    )
  }

  const friend = view.name === 'friend' ? data?.friends.find((f) => f.id === view.id) : undefined
  const unread = (data?.pendingPings.length ?? 0) + (feed?.unreadNotices ?? 0)
  const mePhoto = data?.me.photoUrl || getTelegram()?.initDataUnsafe?.user?.photo_url
  const showIsland = view.name === 'home' || view.name === 'add'

  return (
    <OpenPost.Provider value={openPost}>
    <div className={s.shell}>
      {friends && view.name === 'friend' && friend && data ? (
        <FriendDetail me={data.me} friend={friend} tick={tick} onBack={() => setView({ name: 'home' })} onReload={reloadPulse} />
      ) : view.name === 'post' ? (
        <PostPage id={view.id} feed={feed} sort={sort} onChange={setFeed} />
      ) : view.name === 'profile' ? (
        <Profile mePhoto={mePhoto} onBack={() => setView({ name: 'home' })} onFeed={setFeed} onCompose={() => { hapticPress(); setView({ name: 'home' }); setCompose(true) }} />
      ) : view.name === 'channels' ? (
        <ChannelScreen feed={feed} onBack={() => { setView({ name: 'home' }); setTab('ether') }} onReload={() => reloadEther()} />
      ) : friends && tab === 'friends' ? (
        <FriendsHome
          data={data}
          onPick={(f) => { hapticPress(); setView({ name: 'friend', id: f.id }) }}
          onAdd={() => setView({ name: 'add' })}
          onReload={reloadPulse}
        />
      ) : (
        <CometsHome
          feed={feed}
          sort={sort}
          flashes={flashes}
          onInfo={onInfo}
          onSort={onSort}
          onRefresh={onRefresh}
          onCompose={onComposeOpen}
          onChange={setFeed}
        />
      )}

      {friends && view.name === 'add' && data ? (
        <AddSheet invite={data.me.invite} onClose={() => setView({ name: 'home' })} />
      ) : null}
      {compose && feed ? (
        <ComposeSheet feed={feed} tick={tick} origin={composeOrigin} onClose={() => setCompose(false)} onPosted={(r) => { setFeed(r); setCompose(false) }} onUndone={setFeed} />
      ) : null}
      {activity && friends && data ? (
        <ActivitySheet friends={friends} data={data} onClose={() => setActivity(false)} onOpen={(id) => { setActivity(false); setTab('friends'); setView({ name: 'friend', id }) }} onPrivacy={() => { setActivity(false); nav.push({ name: 'privacy' }) }} />
      ) : activity ? (
        <NoticesSheet open notices={feed?.notices ?? []} onClose={() => setActivity(false)} />
      ) : null}
      {explainer ? <Explainer open onClose={() => setExplainer(false)} /> : null}
      {landing ? (
        <LandingSheet
          id={landing}
          stars={feed?.tipAmounts?.[0] ?? 5}
          starsPerHour={feed?.starsPerHour ?? 5}
          toast={rootToast}
          onClose={() => setLanding(null)}
          onSaved={() => void reloadEther().catch(() => {})}
          onShowInFeed={(id) => {
            deepPost.current = id
            setLanding(null)
            setTick((n) => n + 1)
          }}
        />
      ) : null}

      {rain ? (
        <div className={s.rain} aria-hidden>
          {rain.concat(rain).map((e, i) => (
            <span key={i} className={s.drop} style={{ left: `${8 + (i * 13) % 84}%`, animationDelay: `${i * 0.07}s` }}>{e}</span>
          ))}
        </div>
      ) : null}

      {showIsland ? (
        <Island
          quiet={compose || activity || explainer}
          unread={unread}
          face={<Avatar name={feed?.me?.name ?? 'Я'} letter={feed?.me?.letter ?? '•'} colors={feed?.me?.colors ?? ['#5e5ce6', '#0a84ff']} photoUrl={feed?.me?.photoUrl || mePhoto} size="sm" />}
          onBell={() => {
            setActivity(true)
            void etherApi<EtherState>('/api/ether/notices/read', {}).then(setFeed).catch(() => {})
          }}
          onProfile={() => setView({ name: 'profile' })}
          onCompose={(origin) => {
            setComposeOrigin(origin)
            setCompose(true)
          }}
        />
      ) : null}
    </div>
    </OpenPost.Provider>
  )
}

function FriendsHome({
  data,
  onPick,
  onAdd,
  onReload,
}: {
  data: PulseState | null
  onPick: (f: PulseFriend) => void
  onAdd: () => void
  onReload: () => Promise<unknown>
}) {
  const friends = data?.friends ?? []
  const risk = data?.streaks.find((x) => x.state === 'risk')
  return (
    <div className={s.page}>
      <InfoTitle title="Друзья">
        <p>Друзья в Reshaps — те, кто открыл твою ссылку. Вместе вы держите орбиту: короткие миссии дня, статус и сигналы.</p>
        <p>Если день пропущен, орбита под угрозой — её можно стабилизировать звёздами.</p>
      </InfoTitle>

      {risk ? (
        <div className={s.card} style={{ marginBottom: 16 }}>
          <div className={s.name}>Орбита под угрозой</div>
          <p className={s.meta} style={{ whiteSpace: 'normal', margin: '4px 0 0' }}>
            {risk.members.filter((m) => m.name !== 'Ты').map((m) => m.name).join(', ')} · {risk.days} дн. · {risk.level.name}
          </p>
        </div>
      ) : null}

      {friends.length ? (
        <div className={s.list}>
          {friends.map((f) => (
            <button key={f.id} type="button" className={s.friend} onClick={() => onPick(f)}>
              <Avatar {...f} />
              <span className={s.body}>
                <span className={s.name}>{f.crown ? '✦ ' : ''}{f.name}</span>
                <span className={s.meta}>{f.status.emoji + ' ' + f.status.label}</span>
              </span>
              <span className={`${s.side} ${f.orbitDays ? s.sideEm : ''}`}>
                {f.orbitDays ? `${f.orbitDays} дн.` : 'новая'}
                <span className={s.meta}>{f.orbitLevel.name}</span>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className={`${s.card} ${s.empty}`}>
          <p>Пока никого нет. Пригласи друга ссылкой — вы окажетесь на одной орбите.</p>
        </div>
      )}
      <button type="button" className={s.addLink} onClick={() => { hapticPress(); onAdd() }}>
        Добавить друзей <Plus size={18} strokeWidth={1.7} />
      </button>

      {data?.friends.length && data.poll ? (
        <>
          <div className={s.section}>Созвездие дня</div>
          <div className={s.card}>
            <div className={s.name}>{data.poll.question}</div>
            <p className={s.hint} style={{ margin: '8px 0 4px' }}>Один голос. Человека, которого выберешь, мы тихо уведомим.</p>
            {data.friends.map((f) => {
              const on = data.poll.myVote === f.id
              const n = data.poll.tallies[String(f.id)] ?? 0
              return (
                <button
                  key={f.id}
                  type="button"
                  className={s.row}
                  onClick={async () => {
                    hapticPress()
                    await pulseApi('/api/pulse/poll', { friendId: f.id })
                    hapticSuccess()
                    await onReload()
                  }}
                >
                  <Avatar {...f} size="sm" />
                  <span className={s.body}>
                    <span className={s.name}>{f.name}</span>
                    {n ? <span className={s.meta}>{n} гол.</span> : null}
                  </span>
                  {on ? <span style={{ color: 'var(--p-accent)', fontWeight: 700 }}>✓</span> : null}
                </button>
              )
            })}
          </div>
        </>
      ) : null}
    </div>
  )
}

function FriendDetail({
  me,
  friend,
  tick,
  onBack,
  onReload,
}: {
  me: PulseState['me']
  friend: PulseFriend
  tick: number
  onBack: () => void
  onReload: () => Promise<unknown>
}) {
  const m = friend.mission
  const left = friend.riskUntil ? Math.max(0, friend.riskUntil - Date.now()) : 0
  void tick
  const next = friend.orbitLevel.id === 'sputnik' ? 7 : friend.orbitLevel.id === 'planet' ? 30 : friend.orbitLevel.id === 'star' ? 100 : friend.orbitDays
  const prog = Math.min(1, friend.orbitDays / Math.max(next, 1))
  const risk = friend.orbitState === 'risk' || friend.orbitState === 'burned'

  return (
    <div className={s.page}>
      {isTelegramEnv() ? null : <button type="button" className={s.back} onClick={onBack}><ChevronLeft size={20} strokeWidth={1.7} /> Друзья</button>}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, margin: '8px 0 18px' }}>
        <Avatar {...friend} size="lg" />
        <div>
          <h1 className={s.title} style={{ fontSize: 28, textAlign: 'left' }}>{friend.crown ? '✦ ' : ''}{friend.name}</h1>
          <p className={s.meta}>{friend.username ? `@${friend.username} · ` : ''}{`${friend.status.emoji} ${friend.status.label}`}</p>
        </div>
      </div>

      <div className={s.card}>
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <div className={s.orbitNum}>{friend.orbitDays}</div>
            <div className={s.meta}>дн. на орбите</div>
          </div>
          <div className={s.orbitLvl}>{friend.orbitLevel.name}</div>
        </div>
        <div className={s.bar}><div className={s.fill} style={{ width: `${Math.round(prog * 100)}%` }} /></div>
        <div className={s.meta}>{friend.orbitLevel.id === 'galaxy' ? 'Галактика' : `До следующего уровня — ${Math.max(0, next - friend.orbitDays)} дн.`}</div>
        {risk ? (
          <>
            <div className={s.risk} style={{ marginTop: 10 }}>
              {friend.orbitState === 'burned' ? 'Орбита распалась' : `Под угрозой · ${leftLabel(left)}`}
            </div>
            <button
              type="button"
              className={s.cta}
              onClick={async () => {
                const inv = await pulseApi<{ url: string }>('/api/pulse/shield', { streakId: `p:${Math.min(me.id, friend.id)}:${Math.max(me.id, friend.id)}` })
                const status = await openStarsInvoice(inv.url)
                if (status === 'paid') { hapticSuccess(); await onReload() }
              }}
            >
              Стабилизатор орбиты · 50⭐
            </button>
          </>
        ) : null}
      </div>

      <div className={s.section}>Миссии дня</div>
      <div className={s.card}>
        <div className={s.mission}>
          <div className={s.mTitle}>Обменяйтесь сигналом</div>
          <div className={s.mSub}>{m.signal.done ? 'Есть связь — день орбиты засчитан' : m.signal.me ? 'Ждём сигнал в ответ' : 'Отправь вспышку, импульс или притяжение'}</div>
          <div className={s.signals}>
            {SIGNALS.map((p) => (
              <button
                key={p.kind}
                type="button"
                className={`${s.signal} ${m.signal.me ? s.pillOk : ''}`}
                onClick={async () => {
                  hapticPress()
                  await pulseApi('/api/pulse/ping', { to: friend.id, kind: p.kind })
                  hapticSuccess()
                  await onReload()
                }}
              >
                <span>{p.emoji}</span>{p.label}
              </button>
            ))}
          </div>
        </div>
        <div className={s.mission}>
          <div className={s.mTitle}>{m.question.text}</div>
          <div className={s.mSub}>
            {m.myAnswer != null && m.theirAnswer != null
              ? m.myAnswer === m.theirAnswer ? 'Вы совпали' : `Друг выбрал: ${m.question.options[m.theirAnswer]}`
              : m.myAnswer != null ? 'Ждём ответ друга' : 'Один тап'}
          </div>
          <div className={s.pills}>
            {m.question.options.map((opt, i) => (
              <button
                key={opt}
                type="button"
                className={`${s.pill} ${m.myAnswer === i ? s.pillOn : ''}`}
                onClick={async () => {
                  hapticPress()
                  await pulseApi('/api/pulse/mission', { to: friend.id, action: 'answer', option: i })
                  hapticSuccess()
                  await onReload()
                }}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>
        <div className={s.mission}>
          <div className={s.mTitle}>Угадай ответ друга</div>
          <div className={s.mSub}>
            {m.theirAnswer == null
              ? 'Сначала друг ответит на вопрос'
              : m.guessCorrect == null
                ? 'Как кажется тебе?'
                : m.guessCorrect
                  ? 'Ты угадал'
                  : `Было: ${m.question.options[m.theirAnswer]}`}
          </div>
          <div className={s.pills}>
            {m.question.options.map((opt, i) => (
              <button
                key={opt}
                type="button"
                className={`${s.pill} ${m.myGuess === i ? s.pillOn : ''}`}
                disabled={m.theirAnswer == null}
                onClick={async () => {
                  hapticPress()
                  await pulseApi('/api/pulse/mission', { to: friend.id, action: 'guess', option: i })
                  hapticSuccess()
                  await onReload()
                }}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function AddSheet({ invite, onClose }: { invite: string; onClose: () => void }) {
  return (
    <BottomSheet open title="Добавить друзей" onClose={onClose}>
      <p className={s.hint}>Друзья в Reshaps — те, кто открыл твою ссылку. Отправь её в чат Telegram — это обычная кликабельная ссылка.</p>
      <button
        type="button"
        className={s.cta}
        onClick={() => {
          hapticPress()
          inviteFriend(invite, 'Открой Reshaps — будем на одной орбите')
        }}
      >
        <Share size={18} strokeWidth={1.7} style={{ marginRight: 6, verticalAlign: 'middle' }} />
        Пригласить в Telegram
      </button>
    </BottomSheet>
  )
}

function ActivitySheet({ friends, data, onClose, onOpen, onPrivacy }: { friends?: boolean; data: PulseState; onClose: () => void; onOpen: (id: number) => void; onPrivacy: () => void }) {
  const pings = friends ? data.pendingPings : []
  const risk = friends ? data.streaks.filter((x) => x.state === 'risk' || x.state === 'burned') : []
  return (
    <BottomSheet open title="Активность" onClose={onClose}>
      {!pings.length && !risk.length ? <p className={s.hint}>Пока тихо. Здесь появятся ответы на твои посты.</p> : null}
      {pings.map((p) => {
        const f = data.friends.find((x) => x.id === p.from)
        return (
          <button key={p.id} type="button" className={s.row} onClick={() => onOpen(p.from)}>
            {f ? <Avatar {...f} size="sm" /> : null}
            <span className={s.body}>
              <span className={s.name}>{f?.name ?? 'Друг'}</span>
              <span className={s.meta}>Сигнал · {timeAgo(p.at)}</span>
            </span>
          </button>
        )
      })}
      {risk.map((r) => (
        <div key={r.id} className={s.row}>
          <span className={s.body}>
            <span className={s.name}>Орбита под угрозой</span>
            <span className={s.meta}>{r.members.filter((m) => m.name !== 'Ты').map((m) => m.name).join(', ')} · {r.days} дн.</span>
          </span>
        </div>
      ))}
      <button type="button" className={s.ghostBtn} onClick={onPrivacy}>Приватность</button>
    </BottomSheet>
  )
}

const CometsHome = memo(function CometsHome({
  feed,
  sort,
  flashes,
  onInfo,
  onSort,
  onRefresh,
  onCompose,
  onChange,
}: {
  feed: EtherState | null
  sort: FeedSort
  flashes: Record<string, 'extend' | 'burn'>
  onInfo: () => void
  onSort: (v: FeedSort) => void
  onRefresh: () => Promise<unknown>
  onCompose: () => void
  onChange: (s: EtherState) => void
}) {
  const allPosts = feed?.posts ?? []
  const hall = feed?.hall ?? null
  const fresh = allPosts.filter((p) => p.id !== hall?.id)
  // Истёкший пост сервер убирает со следующим опросом — держим его, пока он растворяется
  const prevPosts = useRef<EtherPost[]>([])
  const ghosts = useRef(new Map<string, { post: EtherPost; at: number; idx: number }>())
  const nowMs = Date.now()
  const freshIds = new Set(fresh.map((p) => p.id))
  prevPosts.current.forEach((p, idx) => {
    if (!freshIds.has(p.id) && p.expiresAt <= nowMs + 1500 && !ghosts.current.has(p.id)) ghosts.current.set(p.id, { post: p, at: nowMs, idx })
  })
  for (const [id, g] of ghosts.current) if (freshIds.has(id) || nowMs - g.at > 2600) ghosts.current.delete(id)
  const posts = [...fresh]
  for (const g of [...ghosts.current.values()].sort((a, b) => a.idx - b.idx)) posts.splice(Math.min(g.idx, posts.length), 0, g.post)
  prevPosts.current = posts
  const list = useRef<HTMLDivElement>(null)
  const order = posts.map((p) => p.id).join(',')
  useFlip(list, order)
  // длинная лента дорисовывается порциями по мере прокрутки (первый экран — сразу)
  const [limit, setLimit] = useState(FEED_CHUNK)
  const more = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = more.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setLimit((n) => n + FEED_CHUNK) }, { rootMargin: '800px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [limit, posts.length])
  const kinds = useRef(new Map<string, 'stagger' | 'fresh'>())
  const loaded = useRef(false)
  const sortedAt = useRef(0)
  const enterOf = (id: string, i: number): { kind: 'stagger' | 'fresh' | null; i: number } => {
    let k = kinds.current.get(id)
    if (!k) {
      k = !loaded.current || Date.now() - sortedAt.current < 1200 ? 'stagger' : 'fresh'
      kinds.current.set(id, k)
    }
    return { kind: k, i }
  }
  useEffect(() => {
    if (feed) loaded.current = true
  }, [feed])
  const { pull, busy } = usePullToRefresh(onRefresh)
  const tabs: Array<[FeedSort, string, string]> = [['new', 'Лента', 'sort-lenta'], ['hot', 'Топ', 'sort-top'], ['final', 'Сгорают', 'sort-tayut']]
  const idx = Math.max(0, tabs.findIndex((x) => x[0] === sort))
  return (
    <div className={s.page}>
      <PullIndicator pull={pull} busy={busy} />
      <div className={s.head}>
        <span className={s.headSide} aria-hidden />
        <div className={s.sortSeg} role="tablist" aria-label="Сортировка" data-testid="sort-seg">
          <span className={s.sortThumb} style={{ transform: `translateX(${idx * 100}%)` }} aria-hidden data-testid="sort-thumb" />
          {tabs.map(([v, label, id]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={sort === v}
              className={`${s.sortBtn} ${sort === v ? s.sortOn : ''}`}
              data-testid={id}
              onClick={() => {
                if (sort === v) return
                hapticSelect()
                sortedAt.current = Date.now()
                onSort(v)
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" className={s.headInfo} data-testid="info-btn" aria-label="Как это работает" onClick={() => { hapticPress(); onInfo() }}>
          <Info size={16} strokeWidth={1.7} />
        </button>
      </div>
      {feed?.stories?.length ? <StoryRow stories={feed.stories} /> : null}
      {hall ? (
        <section className={s.hall} data-testid="hall">
          <div className={s.shelfHead}>Зал славы</div>
          <p className={s.shelfLead}>Самый продлённый пост дня — ещё {leftLabel(Math.max(0, (hall.hallUntil ?? 0) - Date.now()))} в зале.</p>
          <PostCard post={hall} starsPerHour={feed?.starsPerHour ?? 5} amounts={feed?.tipAmounts ?? [5, 15, 50]} onChange={onChange} sort={sort} hall flash={flashes[hall.id]} follows={feed?.follows} />
        </section>
      ) : null}
      {!feed ? (
        <><SkeletonCard i={0} /><SkeletonCard i={1} /><SkeletonCard i={2} /></>
      ) : posts.length ? (
        <div ref={list}>
          {posts.slice(0, limit).map((p, i) => <PostCard key={p.id} post={p} enter={enterOf(p.id, i)} starsPerHour={feed.starsPerHour} amounts={feed.tipAmounts} onChange={onChange} sort={sort} flash={flashes[p.id]} follows={feed.follows} bot={feed.bot} burnTiers={feed.burnTiers} />)}
          {posts.length > limit ? <div ref={more} className={s.feedMore} aria-hidden data-testid="feed-more" /> : null}
        </div>
      ) : (
        <div className={`${s.card} ${s.empty}`} data-testid="feed-empty">
          <img className={s.emptyLogo} src="/logo-mark.png" alt="" />
          <p>{sort === 'final' ? 'Сейчас ничего не сгорает.' : sort === 'hot' ? 'Топ пока пуст.' : 'Пока тихо.'}</p>
          <button type="button" className={s.cta} data-testid="empty-compose" onClick={() => { hapticPress(); onCompose() }}>Написать пост</button>
        </div>
      )}
    </div>
  )
})

function StoryRow({ stories }: { stories: EtherStory[] }) {
  return (
    <div className={s.stories}>
      {stories.map((st) => (
        <button
          key={st.id}
          type="button"
          className={s.story}
          onClick={() => { hapticPress(); if (st.link) openTelegramLink(st.link) }}
        >
          <span className={`${s.storyRing} ${st.badge === 'live' ? s.storyLive : s.storyPost}`}>
            <span className={s.storyAv}>
              <Avatar name={st.title} letter={st.letter} colors={st.colors} photoUrl={st.photoUrl} />
            </span>
            <span className={s.bubble}>{st.badge === 'live' ? 'live' : 'пост'}</span>
          </span>
          <span className={s.storyName}>{st.title}</span>
        </button>
      ))}
    </div>
  )
}

type PostCardProps = {
  burnTiers?: { minutes: number; stars: number }[]
  enter?: { kind: 'stagger' | 'fresh' | null; i: number }
  bot?: string
  post: EtherPost
  starsPerHour: number
  amounts: number[]
  onChange: (s: EtherState) => void
  sort: FeedSort
  hall?: boolean
  flash?: 'extend' | 'burn'
  follows?: number[]
}

const PostCard = memo(PostCardImpl, samePostProps)

/** Карточку перерисовываем, только если её данные правда поменялись (лента опрашивается каждые 3,5 с). */
function samePostProps(a: PostCardProps, b: PostCardProps) {
  return (
    a.sort === b.sort && a.flash === b.flash && a.hall === b.hall && a.starsPerHour === b.starsPerHour && a.onChange === b.onChange &&
    (a.post === b.post || JSON.stringify(a.post) === JSON.stringify(b.post)) &&
    String(a.amounts) === String(b.amounts) && String(a.follows) === String(b.follows) && JSON.stringify(a.burnTiers) === JSON.stringify(b.burnTiers)
  )
}

function PostCardImpl({
  post,
  starsPerHour,
  amounts,
  onChange,
  sort,
  hall = false,
  flash,
  follows,
  enter,
  burnTiers: burnTiersProp,
}: PostCardProps) {
  const { showToast } = useToast()
  const [tip, setTip] = useState(false)
  const [burnOpen, setBurnOpen] = useState(false)
  const [reactOpen, setReactOpen] = useState<'pos' | 'neg' | 'all' | null>(null)
  const [more, setMore] = useState(false)
  const moreRef = useRef<HTMLButtonElement>(null)
  const openPost = useContext(OpenPost)
  const [dissolving, setDissolving] = useState(false)
  const [gone, setGone] = useState(false)
  const [grow, setGrow] = useState(false)
  const [burnFlash, setBurnFlash] = useState(false)
  const [shake, setShake] = useState(false)
  const [ring, setRing] = useState(false)
  const [burst, setBurst] = useState<{ at: 'pos' | 'neg' | 'all' | 'star' | 'ember'; seed: number } | null>(null)
  const [opt, setOpt] = useState<EtherReaction[] | null>(null)
  const [lifeTick, setLifeTick] = useState<'up' | 'down' | null>(null)
  const [drag, setDrag] = useState(0)
  const [settling, setSettling] = useState(false)
  const touch = useRef<{ x: number; y: number; axis: 'x' | 'y' | null; armed: boolean } | null>(null)
  const longFired = useRef(false)
  const longTimer = useRef<number | null>(null)
  const lastTap = useRef(0)
  const [enterCls] = useState(() => (enter?.kind === 'fresh' ? s.cardFresh : enter?.kind === 'stagger' ? s.cardIn : ''))
  const [enterDelay] = useState(() => (enter?.kind === 'stagger' ? Math.min(enter.i, 7) * 55 : 0))
  const box = useRef<HTMLElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  // живой таймер: раз в секунду, только пока карточка на экране
  useVisibleTick(wrap)
  const posRef = useRef<HTMLButtonElement>(null)
  const negRef = useRef<HTMLButtonElement>(null)
  const allRef = useRef<HTMLButtonElement>(null)
  const starRef = useRef<HTMLButtonElement>(null)
  const bounce = (el: HTMLElement | null, big = false) => {
    if (!el || reducedMotion()) return
    el.animate(
      [{ transform: 'scale(1)' }, { transform: `scale(${big ? 1.22 : 1.14})`, offset: 0.35 }, { transform: 'scale(0.96)', offset: 0.7 }, { transform: 'scale(1)' }],
      { duration: 460, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    )
  }
  const fireBurst = (at: 'pos' | 'neg' | 'all' | 'star' | 'ember') => {
    setBurst({ at, seed: Date.now() })
    window.setTimeout(() => setBurst((b) => (b && Date.now() - b.seed > 700 ? null : b)), 800)
  }
  const lastFx = useRef({ extend: 0, burn: 0 })
  const doExtendFx = (own: boolean) => {
    if (Date.now() - lastFx.current.extend < 1800) return
    lastFx.current.extend = Date.now()
    setGrow(true)
    setRing(true)
    bounce(starRef.current, true)
    if (own) fireBurst('star')
    window.setTimeout(() => setGrow(false), 1400)
    window.setTimeout(() => setRing(false), 1000)
  }
  const doBurnFx = () => {
    if (Date.now() - lastFx.current.burn < 1800) return
    lastFx.current.burn = Date.now()
    setBurnFlash(true)
    setShake(true)
    fireBurst('ember')
    window.setTimeout(() => setBurnFlash(false), 1600)
    window.setTimeout(() => setShake(false), 520)
  }
  const finishDissolve = useCallback(() => {
    const el = wrap.current
    if (!el || reducedMotion()) {
      setGone(true)
      return
    }
    const h = el.offsetHeight
    el.style.overflow = 'hidden'
    const a = el.animate(
      [{ height: `${h}px`, marginBottom: '12px' }, { height: '0px', marginBottom: '0px' }],
      { duration: 380, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' },
    )
    a.onfinish = () => setGone(true)
  }, [])
  const left = Math.max(0, post.expiresAt - Date.now())
  const life = hall ? 1 : Math.max(0, Math.min(1, post.leftMs > 0 ? left / Math.max(1, post.expiresAt - post.createdAt) : 0))
  const burn = hall ? 0 : 1 - life
  const fade = hall ? 1 : Math.max(0.38, Math.min(1, 0.38 + life * 0.62))
  const where =
    post.author.kind === 'channel'
      ? (post.author.username ? '@' + post.author.username : 'канал')
      : post.author.kind === 'anon'
        ? ''
        : 'Рестайм'
  const openChannel = () => {
    if (post.author.link) openTelegramLink(post.author.link)
  }
  const liked = post.likedBy ?? []
  const reactions = opt ?? post.reactions ?? []
  const sides = splitReactions(reactions)
  const posLead = topReactions(sides.positive, 2)
  const negLead = topReactions(sides.negative, 2)
  const reactLead = topReactions(reactions)
  const isAnon = post.author.kind === 'anon'
  /** анонимные и канальные посты: плюс и минус отдельно */
  const split = isAnon || post.author.kind === 'channel'
  const tint = hall ? 'blue' : lifeTint(left)
  const freeReact = true

  /** Один тап — реакция сразу, без ожидания сервера. Ошибка — откат и тост. */
  const quickReact = async (emoji: string, side: 'pos' | 'neg' | 'all') => {
    const before = opt ?? post.reactions ?? []
    const adding = !before.some((r) => r.emoji === emoji && r.mine)
    hapticImpact(adding ? 'medium' : 'soft')
    setOpt(optimisticReact(before, emoji))
    // первая положительная реакция человека дарит посту минуту — крошечная зелёная вспышка полоски
    if (adding && !hall && !post.lifeGiven && !isNegativeReaction(emoji)) {
      setLifeTick('up')
      window.setTimeout(() => setLifeTick(null), 700)
    }
    window.requestAnimationFrame(() => {
      bounce(side === 'pos' ? posRef.current : side === 'neg' ? negRef.current : allRef.current, adding)
      if (adding) fireBurst(side)
    })
    try {
      onChange(await etherApi<EtherState>('/api/ether/react', { id: post.id, emoji, sort }))
    } catch {
      showToast('Не получилось. Попробуй ещё раз', 'error')
    } finally {
      setOpt(null)
    }
  }
  const sideOf = (emoji: string): 'pos' | 'neg' | 'all' => (!split ? 'all' : isNegativeReaction(emoji) ? 'neg' : 'pos')
  /** Тап по пилюле — островок с реакциями этой группы прямо над ней. */
  const tapPill = (side: 'pos' | 'neg' | 'all') => {
    if (longFired.current) {
      longFired.current = false
      return
    }
    setReactOpen((cur) => (cur === side ? null : side))
  }
  /** Долгое нажатие открывает тот же островок. */
  const pressHandlers = (side: 'pos' | 'neg' | 'all') => ({
    onPointerDown: () => {
      longFired.current = false
      if (longTimer.current) window.clearTimeout(longTimer.current)
      longTimer.current = window.setTimeout(() => {
        longFired.current = true
        hapticImpact('rigid')
        setReactOpen(side)
      }, 380)
    },
    onPointerUp: () => { if (longTimer.current) window.clearTimeout(longTimer.current) },
    onPointerLeave: () => { if (longTimer.current) window.clearTimeout(longTimer.current) },
    onPointerCancel: () => { if (longTimer.current) window.clearTimeout(longTimer.current) },
    onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
  })
  /** Двойной тап по карточке — ❤️. */
  const onCardTap = (e: { target: EventTarget | null; clientX: number; clientY: number }) => {
    if (hall || !freeReact || dissolving) return
    if ((e.target as HTMLElement | null)?.closest('button, a, input, textarea')) return
    const nowT = Date.now()
    if (nowT - lastTap.current < 300) {
      lastTap.current = 0
      const mineHeart = reactions.some((r) => r.emoji === '❤️' && r.mine)
      if (!mineHeart) void quickReact('❤️', sideOf('❤️'))
      else bounce(split ? posRef.current : allRef.current, false)
    } else lastTap.current = nowT
  }
  /** Свайп: вправо — ❤️, влево — продлить. От краёв экрана не ловим — там жесты Telegram. */
  const swipe = {
    onTouchStart: (e: ReactTouchEvent) => {
      if (hall || dissolving) return
      const t0 = e.touches[0]
      if (!t0 || t0.clientX < 24 || t0.clientX > window.innerWidth - 24) return
      touch.current = { x: t0.clientX, y: t0.clientY, axis: null, armed: false }
    },
    onTouchMove: (e: ReactTouchEvent) => {
      const st = touch.current
      const t0 = e.touches[0]
      if (!st || !t0) return
      const dx = t0.clientX - st.x
      const dy = t0.clientY - st.y
      if (!st.axis) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return
        st.axis = Math.abs(dx) > Math.abs(dy) * 1.5 ? 'x' : 'y'
      }
      if (st.axis !== 'x') return
      const lim = 110
      const eased = Math.abs(dx) > lim ? Math.sign(dx) * (lim + (Math.abs(dx) - lim) * 0.25) : dx
      const armed = Math.abs(dx) >= SWIPE_TRIGGER
      if (armed !== st.armed) {
        st.armed = armed
        if (armed) hapticSelect()
      }
      setDrag(eased)
    },
    onTouchEnd: (e: ReactTouchEvent) => {
      const st = touch.current
      touch.current = null
      const t0 = e.changedTouches[0]
      if (!st || !t0 || st.axis !== 'x') return
      const act = swipeAction(t0.clientX - st.x, t0.clientY - st.y)
      setSettling(true)
      setDrag(0)
      window.setTimeout(() => setSettling(false), 380)
      if (act === 'react') {
        if (freeReact) {
          if (!reactions.some((r) => r.emoji === '❤️' && r.mine)) void quickReact('❤️', sideOf('❤️'))
          else bounce(split ? posRef.current : allRef.current, false)
        } else setReactOpen('all')
      } else if (act === 'extend') {
        hapticPress()
        setTip(true)
      }
    },
  }
  const [lastTip, setLastTip] = useState(() => pickDefault(readPref('tip'), amounts, amounts[0] ?? 5))
  const burnTiers = burnTiersProp ?? [{ minutes: 30, stars: 10 }, { minutes: 45, stars: 15 }, { minutes: 50, stars: 20 }]
  const [lastBurn, setLastBurn] = useState(() => pickDefault(readPref('burn'), burnTiers.map((x) => x.minutes), burnTiers[0]!.minutes))
  const [shareOpen, setShareOpen] = useState(false)
  const share = () => {
    hapticPress()
    setShareOpen(true)
  }

  useEffect(() => {
    if (hall) return
    const el = box.current
    const on = () => setDissolving(true)
    el?.addEventListener('reshaps-dissolve', on)
    return () => el?.removeEventListener('reshaps-dissolve', on)
  }, [hall])

  useEffect(() => {
    if (hall || gone || dissolving) return
    if (left <= 0) setDissolving(true)
  }, [left, hall, gone, dissolving])

  useEffect(() => {
    if (!flash) return
    if (flash === 'extend') doExtendFx(false)
    else doBurnFx()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flash])

  const report = async (reason: string) => {
    try {
      const res = await etherApi<EtherState & { report?: { removed?: boolean } }>('/api/ether/report', { id: post.id, reason, sort })
      hapticSuccess()
      onChange(res)
      if (res.report?.removed) showToast('Пост удалён', 'success')
      else showToast('Пост скрыт', 'success', {
        label: 'Вернуть',
        onClick: () => {
          hapticPress()
          void etherApi<EtherState>('/api/ether/unreport', { id: post.id, sort }).then(onChange).catch(() => showToast('Уже не вернуть', 'error'))
        },
      })
    } catch {
      showToast('Не получилось. Попробуй ещё раз', 'error')
    }
  }
  const menuItems: MenuItem[] = [
    { id: 'share', label: 'Поделиться', icon: <ShareArrow size={18} />, onClick: () => setShareOpen(true) },
    ...(openPost ? [{ id: 'comments', label: 'Комментарии', icon: <MessageCircle size={18} strokeWidth={1.8} />, onClick: () => openPost(post.id) }] : []),
    { id: 'extend', label: 'Продлить звёздами', icon: <Star size={18} strokeWidth={1.8} />, onClick: () => setTip(true) },
    ...(post.author.kind === 'channel' && post.author.link
      ? [
          { id: 'channel', label: 'Открыть канал', icon: <Tv size={18} strokeWidth={1.8} />, onClick: openChannel },
          ...(post.author.channelId && !(follows ?? []).includes(post.author.channelId)
            ? [{ id: 'follow', label: 'Подписка в Рестайме', icon: <BellPlus size={18} strokeWidth={1.8} />, onClick: () => { void etherApi<EtherState>('/api/ether/follow', { channelId: post.author.channelId }).then(onChange).catch(() => {}) } }]
            : []),
        ]
      : []),
    ...(!post.author.mine && !post.reported
      ? [{
          id: 'report',
          label: 'Пожаловаться',
          danger: true,
          icon: <Flag size={18} strokeWidth={1.8} />,
          sub: { title: 'Причина жалобы', items: REPORT_REASONS.map((r) => ({ id: `reason-${r.id}`, label: r.label, onClick: () => void report(r.id) })) },
        }]
      : []),
  ]

  if (gone) return null
  return (
    <>
      <div ref={wrap} className={`${s.postWrap} ${enterCls}`} style={{ position: 'relative', animationDelay: enterDelay ? `${enterDelay}ms` : undefined }} data-pid={hall ? undefined : post.id} data-dissolving={dissolving ? '1' : undefined} {...swipe}>
      {drag ? (
        <div className={s.swipeBg} aria-hidden data-testid="swipe-bg">
          <span className={`${s.swipeIco} ${s.swipeHeart} ${drag >= SWIPE_TRIGGER ? s.swipeArmed : ''}`} style={{ opacity: Math.min(1, Math.max(0, drag) / SWIPE_TRIGGER) }}><Heart size={22} strokeWidth={2} fill="currentColor" /></span>
          <span className={`${s.swipeIco} ${s.swipeStar} ${-drag >= SWIPE_TRIGGER ? s.swipeArmed : ''}`} style={{ opacity: Math.min(1, Math.max(0, -drag) / SWIPE_TRIGGER) }}><Star size={22} strokeWidth={2} fill="currentColor" /></span>
        </div>
      ) : null}
      <article
        onClick={onCardTap}
        ref={box}
        id={`post-${post.id}`}
        className={`${s.post} ${dissolving ? s.dissolving : ''} ${hall ? s.hallCard : ''} ${shake ? s.cardShake : ''} ${ring ? s.cardExtend : ''}`}
        style={{
          opacity: fade,
          // выцветание — фильтром только когда оно заметно и телефон тянет; иначе хватает прозрачности
          filter: hall || burn < 0.04 || LOW_END ? undefined : `grayscale(${Math.round(Math.min(1, burn * 1.05) * 100)}%) saturate(${Math.max(0.2, 1 - burn * 0.85).toFixed(2)})`,
          transform: drag ? `translateX(${drag}px)` : undefined,
          transition: settling ? 'transform 0.38s cubic-bezier(0.32, 1.25, 0.42, 1)' : undefined,
          touchAction: 'pan-y',
        }}
      >
        {liked.length ? (
          <div className={s.likedRow}>
            <span className={s.likedAvs}>
              {liked.slice(0, 3).map((p) => (
                <Avatar key={p.id} name={p.name} letter={p.letter} colors={p.colors} photoUrl={p.photoUrl} size="sm" />
              ))}
            </span>
            {liked.length === 1 ? `${liked[0].name} отметил` : `${liked.length} отметили`}
          </div>
        ) : null}
        <div className={s.postHeadRow}>
          <button type="button" className={s.postHead} onClick={() => { hapticPress(); if (post.author.kind === 'channel') openChannel() }}>
            {post.author.kind === 'anon' ? <AnonAvatar /> : <Avatar name={post.author.title} letter={post.author.letter} colors={post.author.colors} photoUrl={post.author.photoUrl} size="sm" />}
            <span className={s.body}>
              <span className={s.name}>{post.author.title}{post.author.mine ? ' · ты' : ''}</span>
              <span className={s.meta}>{where ? `${where} · ` : ''}{timeAgo(post.createdAt)}{!hall && (post.promoLeftMs ?? 0) > 0 ? <span className={s.promoTag} data-testid="promo-tag"> · буст</span> : null}</span>
            </span>
          </button>
          <button ref={moreRef} type="button" className={`${s.cardMore} ${more ? s.cardMoreOn : ''}`} data-testid="post-more" aria-label="Ещё" aria-expanded={more} onClick={() => { hapticPress(); setMore((v) => !v) }}>
            <MoreHorizontal size={20} strokeWidth={1.7} />
          </button>
        </div>
        {post.album && post.album.length > 1 ? (
          <Album items={post.album} />
        ) : post.photo ? (
          <PostMedia src={post.photo} meta={post.photoMeta} onClick={() => { hapticPress(); if (post.author.kind === 'channel') openChannel() }} />
        ) : null}
        {post.text ? <p className={s.postText}><RichText text={post.text} /></p> : null}
        {post.poll ? <Poll post={post} sort={sort} onChange={onChange} /> : null}
          <div
          className={`${s.life} ${s.tgLife} ${tint === 'red' ? s.lifeRed : tint === 'amber' ? s.lifeAmber : ''} ${grow ? s.lifeGrow : ''} ${burnFlash ? s.lifeBurnFlash : ''} ${lifeTick === 'up' ? s.lifeTickUp : lifeTick === 'down' ? s.lifeTickDown : ''}`}
          data-testid="life-bar"
          data-tint={tint}
          data-flash={grow ? 'extend' : burnFlash ? 'burn' : lifeTick ? `tick-${lifeTick}` : undefined}
        >
          <i style={{ width: `${Math.round(Math.max(2, life * 100))}%` }} />
          {burnFlash ? <span className={s.fireBurst} aria-hidden>🔥🔥🔥</span> : null}
          {burst?.at === 'ember' ? <span className={s.burstAnchor} style={{ left: `${Math.round(Math.max(2, life * 100))}%` } as CSSProperties}><Burst kind="ember" seed={burst.seed} /></span> : null}
        </div>
        <div className={s.tgReacts} data-testid="post-foot">
            {split ? (
              <>
                <button
                  type="button"
                  ref={posRef}
                  className={`${s.reactPill} ${sides.positive.some((r) => r.mine) ? s.reactPillOn : ''}`}
                  data-testid="react-pill-pos"
                  aria-label="Положительные реакции"
                  onClick={() => tapPill('pos')}
                  {...pressHandlers('pos')}
                >
                  <span className={s.reactStack} aria-hidden>
                    {(posLead.emojis.length ? posLead.emojis : ['❤️']).map((e) => (
                      <span key={e}>{e}</span>
                    ))}
                  </span>
                  <RollCount value={posLead.total} />
                  {burst?.at === 'pos' ? <Burst kind="heart" seed={burst.seed} /> : null}
                </button>
                <button
                  type="button"
                  ref={negRef}
                  className={`${s.reactPill} ${s.reactPillNeg} ${sides.negative.some((r) => r.mine) ? s.reactPillOn : ''}`}
                  data-testid="react-pill-neg"
                  aria-label="Негативные реакции"
                  onClick={() => tapPill('neg')}
                  {...pressHandlers('neg')}
                >
                  <span className={s.reactStack} aria-hidden>
                    {(negLead.emojis.length ? negLead.emojis : ['👎']).map((e) => (
                      <span key={e}>{e}</span>
                    ))}
                  </span>
                  <RollCount value={negLead.total} />
                  {burst?.at === 'neg' ? <Burst kind="neg" seed={burst.seed} /> : null}
                </button>
              </>
            ) : (
              <button
                type="button"
                ref={allRef}
                className={`${s.reactPill} ${reactions.some((r) => r.mine) ? s.reactPillOn : ''}`}
                data-testid="react-pill"
                aria-label="Реакции"
                onClick={() => tapPill('all')}
                {...pressHandlers('all')}
              >
                <span className={s.reactStack} aria-hidden>
                  {(reactLead.emojis.length ? reactLead.emojis : (post.reactionMode === 'stars' ? ['⭐'] : ['❤️'])).map((e) => (
                    <span key={e}>{e}</span>
                  ))}
                </span>
                <RollCount value={reactLead.total} />
                {burst?.at === 'all' ? <Burst kind="heart" seed={burst.seed} /> : null}
              </button>
            )}
          <button ref={starRef} type="button" className={`${s.timeBtn} ${s.timeBtnUp} ${s.actRel}`} aria-label="Продлить на час" data-testid="extend-btn" onClick={() => { hapticPress(); setTip(true) }}>
            <Star size={14} strokeWidth={2} fill="currentColor" />+1ч
            {burst?.at === 'star' ? <Burst kind="star" seed={burst.seed} /> : null}
          </button>
          {isAnon && !hall && post.canBurn ? (
            <button type="button" className={`${s.timeBtn} ${s.timeBtnBurn}`} aria-label="Сжечь время" data-testid="burn-btn" onClick={() => { hapticPress(); setBurnOpen(true) }}>
              <Flame size={14} strokeWidth={2} fill="currentColor" /><span className={s.burnLabel}>Сжечь</span>
            </button>
          ) : null}
          <span className={s.tgMeta}>
            {post.views ? <span className={s.tgViews}><Eye size={13} strokeWidth={2} />{compactViews(post.views)}</span> : null}
            <span className={`${s.timer} ${!hall && left < 15 * 60_000 ? s.timerLow : ''}`} data-testid="timer">{hall ? leftLabel(Math.max(0, (post.hallUntil ?? 0) - Date.now())) : leftLabel(left)}</span>
          </span>
        </div>
        {openPost ? (
          <button type="button" className={s.tgComments} data-testid="comments-bar" onClick={() => { hapticPress(); openPost(post.id) }}>
            <MessageCircle size={20} strokeWidth={1.8} />
            <span>{post.commentCount ? `${post.commentCount} ${commentWord(post.commentCount)}` : 'Прокомментировать'}</span>
            <ChevronRight size={18} strokeWidth={2} className={s.tgChevron} />
          </button>
        ) : null}
      </article>
        {!hall ? (
          <button type="button" className={s.tgShare} aria-label="Поделиться" data-testid="share-btn" onClick={share}>
            <ShareArrow size={18} />
          </button>
        ) : null}
        <Dissolve play={dissolving} onDone={finishDissolve} />
      </div>
      {tip ? (
        <BottomSheet open title="Продлить пост" onClose={() => setTip(false)}>
          <div className={s.tipGrid} data-testid="tip-grid">
            {amounts.map((n) => (
              <button
                key={n}
                type="button"
                className={`${s.tipTile} ${n === lastTip ? s.tipTileOn : ''}`}
                data-testid={`tip-${n}`}
                onClick={async () => {
                  hapticPress()
                  setLastTip(n)
                  writePref('tip', n)
                  const inv = await etherApi<{ url: string }>('/api/ether/tip', { id: post.id, stars: n })
                  const status = await openStarsInvoice(inv.url)
                  if (status === 'paid') {
                    hapticSuccess()
                    const hours = Math.floor(n / starsPerHour)
                    doExtendFx(true)
                    onChange(await etherApi<EtherState>(`/api/ether?sort=${sort}`))
                    if (hours) showToast(`Ты продлил на ${hours}ч`, 'success')
                  }
                  setTip(false)
                }}
              >
                <span className={s.tipHours}>+{Math.floor(n / starsPerHour)} ч</span>
                <span className={s.tipStars}>{n}⭐</span>
              </button>
            ))}
          </div>
          <p className={s.tipNote}>Звёзды идут в Reshaps, автору не выводятся.</p>
        </BottomSheet>
      ) : null}
      {reactOpen ? (
        <ReactIsland
          anchor={(reactOpen === 'pos' ? posRef.current : reactOpen === 'neg' ? negRef.current : allRef.current) ?? document.body}
          items={reactOpen === 'pos' ? sides.positive : reactOpen === 'neg' ? sides.negative : reactions}
          tone={reactOpen}
          onClose={() => setReactOpen(null)}
          onPick={async (r) => {
            const side = reactOpen === 'all' ? 'all' : isNegativeReaction(r.emoji) ? 'neg' : 'pos'
            if (r.paid) {
            const inv = await etherApi<{ url: string }>('/api/ether/react', { id: post.id, emoji: r.emoji, paid: true })
            const status = await openStarsInvoice(inv.url)
            if (status === 'paid') {
              hapticSuccess()
              onChange(await etherApi<EtherState>(`/api/ether?sort=${sort}`))
            }
              return
            }
            await quickReact(r.emoji, side)
          }}
        />
      ) : null}
      {burnOpen ? (

        <BottomSheet open title="Сжечь время" onClose={() => setBurnOpen(false)}>
          <div data-testid="burn-sheet">
            {post.canBurn ? (
              <>
                <div className={s.tipGrid} data-testid="burn-grid">
                  {burnTiers.map((tier) => (
                    <button
                      key={tier.minutes}
                      type="button"
                      className={`${s.tipTile} ${s.burnTile} ${tier.minutes === lastBurn ? s.burnTileOn : ''}`}
                      data-testid={`burn-${tier.minutes}`}
                      onClick={async () => {
                        hapticImpact('heavy')
                        setLastBurn(tier.minutes)
                        writePref('burn', tier.minutes)
                        const inv = await etherApi<{ url: string }>('/api/ether/burn', { id: post.id, minutes: tier.minutes })
                        const status = await openStarsInvoice(inv.url)
                        if (status === 'paid') {
                          hapticNotification('warning')
                          doBurnFx()
                          onChange(await etherApi<EtherState>(`/api/ether?sort=${sort}`))
                          showToast(`Сожгли ${tier.minutes} мин`, 'success')
                        }
                        setBurnOpen(false)
                      }}
                    >
                      <span className={s.tipHours}>−{tier.minutes}</span>
                      <span className={s.tipStars}>мин · {tier.stars}⭐</span>
                    </button>
                  ))}
                </div>
                <p className={s.tipNote}>Один раз с человека. Звёзды идут в Reshaps.</p>
              </>
            ) : (
              <>
                <p className={s.hint}>{post.burnReason === 'too_soon' ? 'Первые 10 минут сжечь нельзя.' : post.burnReason === 'too_late' ? 'Осталось меньше 10 минут — только продлить.' : 'Ты уже сжигал этот пост.'}</p>
                <button type="button" className={s.ctaSoft} data-testid="burn-alt-extend" onClick={() => { hapticPress(); setBurnOpen(false); setTip(true) }}>
                  Продлить вместо этого
                </button>
              </>
            )}
          </div>
        </BottomSheet>
      ) : null}
      {shareOpen ? <ShareSheet post={post} onClose={() => setShareOpen(false)} toast={showToast} /> : null}
      {more && moreRef.current ? (
        <MenuIsland anchor={moreRef.current} items={menuItems} onClose={() => setMore(false)} />
      ) : null}
    </>
  )
}

/** Пост отдельной страницей: сам пост, ветка комментариев и поле ввода снизу, как обсуждение поста в Telegram.
 *  «Назад» — родная кнопка шапки Telegram (useBackButton в PulseApp). */
function PostPage({ id, feed, sort, onChange }: { id: string; feed: EtherState | null; sort: FeedSort; onChange: (s: EtherState) => void }) {
  const inFeed = feed?.posts.find((p) => p.id === id) ?? (feed?.hall?.id === id ? feed.hall : undefined)
  const [own, setOwn] = useState<EtherPost | null>(null)
  const [gone, setGone] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const post = inFeed ?? own
  const reloadOwn = useCallback(async () => {
    const r = await etherApi<{ post: EtherPost | null; gone: boolean }>(`/api/ether/one?id=${encodeURIComponent(id.replace(/:/g, '_'))}`)
    setOwn(r.post)
    setGone(r.gone)
  }, [id])
  useEffect(() => {
    if (!inFeed) void reloadOwn().catch(() => setGone(true))
  }, [inFeed, reloadOwn])
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [id])
  const send = async () => {
    const body = text.trim()
    if (!body || busy || !post) return
    setBusy(true)
    try {
      onChange(await etherApi<EtherState>('/api/ether/comment', { id: post.id, text: body, sort }))
      if (!inFeed) await reloadOwn()
      setText('')
      hapticSuccess()
      window.setTimeout(() => endRef.current?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'end' }), 60)
    } finally {
      setBusy(false)
    }
  }
  if (!post) {
    return (
      <div className={`${s.page} ${s.postPage}`} data-testid="post-page">
        {gone ? (
          <div className={`${s.card} ${s.empty}`}>
            <img className={s.emptyLogo} src="/logo-mark.png" alt="" />
            <p>Пост уже исчез.</p>
          </div>
        ) : <SkeletonCard i={0} />}
      </div>
    )
  }
  const comments = post.comments ?? []
  return (
    <div className={`${s.page} ${s.postPage}`} data-testid="post-page">
      <OpenPost.Provider value={null}>
        <PostCard post={post} starsPerHour={feed?.starsPerHour ?? 5} amounts={feed?.tipAmounts ?? [5, 15, 50]} onChange={onChange} sort={sort} follows={feed?.follows} burnTiers={feed?.burnTiers} />
      </OpenPost.Provider>
      <div className={s.thread} data-testid="comments-thread">
        <div className={s.threadHead}>{comments.length ? `${comments.length} ${commentWord(comments.length)}` : 'Комментариев пока нет'}</div>
        {comments.map((c) => (
          <div key={c.id} className={s.cRow} data-testid="comment">
            <Avatar name={c.author.name} letter={c.author.letter} colors={c.author.colors} photoUrl={c.author.photoUrl} size="sm" />
            <div className={s.cBubble}>
              <div className={s.cName}>{c.author.name}</div>
              <p className={s.cText}><RichText text={c.text} /></p>
              <span className={s.cTime}>{timeAgo(c.at)}</span>
            </div>
          </div>
        ))}
        {!comments.length ? <p className={s.threadHint}>Комментарии живут столько же, сколько пост, и исчезнут вместе с ним.</p> : null}
        <div ref={endRef} />
      </div>
      <form
        className={s.cBar}
        data-testid="comment-bar"
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <input value={text} maxLength={240} placeholder="Комментарий" aria-label="Комментарий" onChange={(e) => setText(e.target.value)} data-testid="comment-input" />
        <button type="submit" className={s.cSend} disabled={busy || !text.trim()} aria-label="Отправить" data-testid="comment-send">
          <SendArrow size={18} />
        </button>
      </form>
    </div>
  )
}

function ComposeSheet({
  feed,
  tick,
  origin,
  onClose,
  onPosted,
  onUndone,
}: {
  feed: EtherState
  tick: number
  origin?: DOMRect | null
  onClose: () => void
  onPosted: (s: EtherState) => void
  onUndone: (s: EtherState) => void
}) {
  const { showToast } = useToast()
  const [text, setText] = useState(() => (typeof readPref('draft') === 'string' ? (readPref('draft') as string) : ''))
  const [hours, setHours] = useState<number>(() => pickDefault(readPref('hours'), feed.lifetimes as number[], (feed.lifetimes as number[]).includes(6) ? 6 : (feed.lifetimes[0] as number)))
  const [as, setAs] = useState<'anon' | 'channel'>(() => (readPref('as') === 'channel' && feed.channels.length ? 'channel' : 'anon'))
  const area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    // клавиатура сразу: фокус после морфа, курсор в конец черновика
    const id = window.setTimeout(() => {
      const el = area.current
      if (!el) return
      el.focus({ preventScroll: true })
      el.setSelectionRange(el.value.length, el.value.length)
    }, reducedMotion() ? 0 : 320)
    return () => window.clearTimeout(id)
  }, [as])
  useEffect(() => {
    writePref('draft', text || undefined)
  }, [text])
  const [channel, setChannel] = useState<number | null>(feed.channels[0]?.id ?? null)
  const [sourceId, setSourceId] = useState<string | null>(null)
  const [picks, setPicks] = useState<ChannelPick[]>([])
  const [picksLoad, setPicksLoad] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  /** альбом как в Telegram: до 4 фото */
  const [shots, setShots] = useState<{ url: string; preview: string }[]>([])
  const photo = shots[0]?.url
  /** опрос: null — выключен; иначе список вариантов (2–10) */
  const [pollOpts, setPollOpts] = useState<string[] | null>(null)
  const pollReady = pollOpts ? pollOpts.filter((o) => o.trim()).length >= 2 : false
  void tick
  const ch = feed.channels.find((c) => c.id === channel)
  const blocked = as === 'channel' && Boolean(ch?.active)
  const left = ch?.active ? Math.max(0, ch.active.expiresAt - Date.now()) : 0
  const bot = feed.bot || 'reshapsbot'

  useEffect(() => {
    if (as !== 'channel' || !channel) {
      setPicks([])
      return
    }
    let gone = false
    setPicksLoad(true)
    void etherApi<{ posts: ChannelPick[] }>(`/api/ether/channel-posts?channelId=${channel}`)
      .then((r) => { if (!gone) setPicks(r.posts ?? []) })
      .catch(() => { if (!gone) setPicks([]) })
      .finally(() => { if (!gone) setPicksLoad(false) })
    return () => { gone = true }
  }, [as, channel])

  async function pickPhoto(file: File) {
    const buf = await file.arrayBuffer()
    const res = await fetch('/api/ether/photo', {
      method: 'POST',
      headers: { authorization: `tma ${getInitData()}`, 'content-type': file.type || 'image/jpeg' },
      body: buf,
    })
    if (!res.ok) throw new ApiError(res.status)
    const j = (await res.json()) as { url: string }
    setShots((cur) => [...cur, { url: j.url, preview: URL.createObjectURL(file) }].slice(0, 4))
  }

  return (
    <MorphSheet open title="Новый пост" origin={origin} onClose={onClose}>
      <div className={s.mTitle} style={{ marginBottom: 8 }}>От кого</div>
      <div className={s.seg} data-testid="author-seg">
        <button type="button" className={as === 'anon' ? s.segOn : s.segBtn} onClick={() => { hapticSelect(); setAs('anon'); setSourceId(null); writePref('as', 'anon') }}>Анонимно</button>
        <button type="button" className={as === 'channel' ? s.segOn : s.segBtn} onClick={() => { hapticSelect(); setAs('channel'); setChannel(feed.channels[0]?.id ?? null); writePref('as', 'channel') }}>От канала</button>
      </div>
      {as === 'anon' ? (
        <>
          <textarea
            ref={area}
            className={s.area}
            style={{ marginTop: 12 }}
            maxLength={500}
            placeholder="Что сейчас?"
            value={text}
            autoFocus
            enterKeyHint="send"
            data-testid="compose-text"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                document.querySelector<HTMLButtonElement>('[data-testid=compose-send]')?.click()
              }
            }}
          />
          <div className={s.meta} style={{ margin: '8px 0 4px', textAlign: 'right' }}>{text.length}/500</div>
          {pollOpts ? (
            <div className={s.pollEdit} data-testid="poll-edit">
              <div className={s.pollEditHead}>Варианты ответа</div>
              {pollOpts.map((o, i) => (
                <div key={i} className={s.pollEditRow}>
                  <input
                    className={s.pollEditInput}
                    value={o}
                    maxLength={100}
                    placeholder={`Вариант ${i + 1}`}
                    data-testid={`poll-input-${i}`}
                    onChange={(e) => setPollOpts((cur) => cur!.map((x, j) => (j === i ? e.target.value : x)))}
                  />
                  {pollOpts.length > 2 ? (
                    <button type="button" className={s.pollEditDel} aria-label="Убрать вариант" onClick={() => setPollOpts((cur) => cur!.filter((_, j) => j !== i))}>×</button>
                  ) : null}
                </div>
              ))}
              {pollOpts.length < 10 ? (
                <button type="button" className={s.pollEditAdd} data-testid="poll-add" onClick={() => { hapticSelect(); setPollOpts((cur) => [...cur!, '']) }}>+ Добавить вариант</button>
              ) : null}
              <div className={s.pollEditNote}>Голосование анонимное · текст поста — вопрос</div>
            </div>
          ) : null}
          <div className={s.photoPick}>
            {shots.length < 4 ? (
              <label className={s.photoBtn} data-testid="compose-photo">
                <ImagePlus size={16} strokeWidth={1.7} /> {shots.length ? 'Ещё' : 'Фото'}
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []).slice(0, 4 - shots.length)
                    e.target.value = ''
                    void (async () => {
                      for (const f of files) await pickPhoto(f)
                    })().catch(() => setErr('Не получилось загрузить фото.'))
                  }}
                />
              </label>
            ) : null}
            <button type="button" className={`${s.photoBtn} ${pollOpts ? s.photoBtnOn : ''}`} data-testid="compose-poll" onClick={() => { hapticSelect(); setPollOpts((cur) => (cur ? null : ['', ''])) }}>
              <BarChart3 size={16} strokeWidth={1.7} /> Опрос
            </button>
            {shots.map((x, i) => (
              <span key={x.url} className={s.photoPrevWrap}>
                <img className={s.photoPrev} src={x.preview} alt="" />
                <button type="button" className={s.photoDel} aria-label="Убрать фото" onClick={() => { hapticSelect(); setShots((cur) => cur.filter((_, j) => j !== i)) }}>×</button>
              </span>
            ))}
          </div>
        </>
      ) : (
        <div style={{ marginTop: 12 }} data-testid="channel-compose">
          {!feed.channels.length ? (
            <div className={s.guide}>
              <p className={s.hint} style={{ margin: 0 }}>Сначала подключи канал, в котором ты админ. После этого можно выбрать любой существующий пост и выпустить его в Рестайм.</p>
              <div className={s.guideStep}><span className={s.guideNum}>1</span><span>Открой свой канал в Telegram → администраторы → добавить администратора.</span></div>
              <div className={s.guideStep}><span className={s.guideNum}>2</span><span>Добавь @{bot} с правом публиковать сообщения.</span></div>
              <div className={s.guideStep}><span className={s.guideNum}>3</span><span>Нажми кнопку ниже — Telegram сам предложит права. Когда бот станет админом, канал появится здесь.</span></div>
              <button type="button" className={s.cta} onClick={() => { hapticPress(); if (feed.addChannel) openTelegramLink(feed.addChannel) }}>Добавить @{bot} в канал</button>
            </div>
          ) : (
            <>
              <div className={s.pills}>
                {feed.channels.map((c) => (
                  <button key={c.id} type="button" className={`${s.pill} ${channel === c.id ? s.pillOn : ''}`} onClick={() => { setChannel(c.id); setSourceId(null) }}>
                    {c.title}
                  </button>
                ))}
              </div>
              {blocked ? <p className={s.hint} style={{ marginTop: 8 }}>У канала уже есть живой пост. Следующий — через {leftLabel(left)}.</p> : null}
              <div className={s.mTitle} style={{ margin: '14px 0 8px' }}>Какой пост выпустить</div>
              {picksLoad ? <p className={s.hint}>Загружаю посты канала…</p> : null}
              {!picksLoad && !picks.length ? (
                <p className={s.hint}>
                  {ch?.username
                    ? 'Не удалось прочитать публичные посты. Для закрытого канала перешли любой пост боту @' + bot + ' в личку — он появится в этом списке.'
                    : 'Это закрытый канал. Перешли любой пост боту @' + bot + ' в личку, затем вернись сюда и выбери его.'}
                </p>
              ) : null}
              <div className={s.pickList}>
                {picks.map((p) => (
                  <button key={p.id} type="button" className={`${s.pickCard} ${sourceId === p.id ? s.pickOn : ''}`} onClick={() => setSourceId(p.id)}>
                    {p.photo || p.photoUrl ? <img src={p.photo || p.photoUrl} alt="" /> : null}
                    <span className={s.pickText}>{p.text || 'Фото'}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      <div className={s.mTitle} style={{ margin: '14px 0 8px' }}>Сколько жить</div>
      <div className={s.pills}>
        {feed.lifetimes.map((h) => (
          <button key={h} type="button" className={`${s.pill} ${hours === h ? s.pillOn : ''}`} data-testid={`life-${h}`} onClick={() => { hapticSelect(); setHours(h); writePref('hours', h) }}>
            {h === 1 ? '1 час' : `${h} ч`}
          </button>
        ))}
      </div>
      {err ? <p className={s.hint} style={{ color: 'var(--danger)' }}>{err}</p> : null}
      <button
        type="button"
        className={s.cta}
        style={{ marginTop: 16 }}
        data-testid="compose-send"
        disabled={busy || blocked || (as === 'anon' ? (pollOpts ? !text.trim() || !pollReady : !text.trim() && !photo) : !channel || !sourceId || !feed.channels.length)}
        onClick={async () => {
          setBusy(true)
          setErr('')
          try {
            const r = await etherApi<EtherState>('/api/ether/post', as === 'channel'
              ? { hours, channelId: channel, sourceId, sort: feed.sort }
              : { text, hours, anon: true, photo, photos: shots.map((x) => x.url), poll: pollOpts ? pollOpts.filter((o) => o.trim()) : undefined, sort: feed.sort })
            hapticSuccess()
            const draft = text
            writePref('draft', undefined)
            writePref('hours', hours)
            onPosted(r)
            if (r.posted) {
              const id = r.posted
              showToast('Опубликовано', 'default', {
                label: 'Отменить',
                onClick: () => {
                  hapticPress()
                  if (draft) writePref('draft', draft)
                  void etherApi<EtherState>('/api/ether/delete', { id, sort: feed.sort })
                    .then((x) => { onUndone(x); showToast('Пост удалён, черновик сохранён') })
                    .catch(() => showToast('Не получилось отменить', 'error'))
                },
              })
            }
          } catch (e) {
            const st = e instanceof ApiError ? e.status : 0
            setErr(st === 429 ? 'Слишком часто. Подожди немного.' : st === 409 ? 'У канала уже есть живой пост.' : st === 400 ? 'Выбери пост или напиши текст.' : 'Не получилось опубликовать.')
          } finally {
            setBusy(false)
          }
        }}
      >
        Опубликовать
      </button>
    </MorphSheet>
  )
}

function ChannelScreen({ feed, onBack, onReload }: { feed: EtherState | null; onBack: () => void; onReload: () => Promise<unknown> }) {
  useEffect(() => {
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') void onReload() }, 2500)
    const onVis = () => { if (document.visibilityState === 'visible') void onReload() }
    document.addEventListener('visibilitychange', onVis)
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', onVis) }
  }, [onReload])
  return (
    <div className={s.page}>
      {isTelegramEnv() ? null : <button type="button" className={s.back} onClick={onBack}><ChevronLeft size={20} strokeWidth={1.7} /> Рестайм</button>}
      <InfoTitle title="Каналы">
        <p>Подключи канал, в котором ты админ. От канала можно публиковать текст и фото — один живой пост за раз, его видят все. Когда время выйдет, пост исчезнет.</p>
      </InfoTitle>
      <button
        type="button"
        className={s.cta}
        onClick={() => {
          hapticPress()
          if (feed?.addChannel) openTelegramLink(feed.addChannel)
        }}
      >
        Подключить канал
      </button>
      <div className={s.section}>Подключённые</div>
      {feed?.channels.length ? (
        <div className={s.list}>
          {feed.channels.map((c: EtherChannel) => (
            <button
              key={c.id}
              type="button"
              className={s.friend}
              onClick={() => { if (c.link) openTelegramLink(c.link) }}
            >
              <Avatar name={c.title} letter={c.letter} colors={c.colors} photoUrl={c.photoUrl} />
              <span className={s.body}>
                <span className={s.name}>{c.title}</span>
                <span className={s.meta}>
                  {c.username ? `@${c.username} · ` : ''}
                  {c.active ? `живая ещё ${leftLabel(Math.max(0, c.active.expiresAt - Date.now()))}` : 'можно публиковать'}
                </span>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className={`${s.card} ${s.empty}`}>
          <p>После добавления бота админом канал появится здесь сам.</p>
        </div>
      )}
    </div>
  )
}
