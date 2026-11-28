/** Рестайм — лента коротких постов. Раздел «Друзья» скрыт флагом. */
import { Bell, ChevronLeft, Flag, Flame, ImagePlus, Info, MessageCircle, MoreHorizontal, Plus, Share, Star } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useToast } from '../../../components/useToast.ts'
import { BottomSheet } from '../../../components/BottomSheet.tsx'
import { ApiError } from '../../../lib/api.ts'
import type { ChannelPick, EtherChannel, EtherEvent, EtherPost, EtherState, EtherStory, FeedSort } from '../../../lib/etherApi.ts'
import { etherApi } from '../../../lib/etherApi.ts'
import type { PulseFriend, PulseState } from '../../../lib/pulseApi.ts'
import { pulseApi } from '../../../lib/pulseApi.ts'
import {
  getInitData,
  getTelegram,
  hapticNotification,
  hapticPress,
  hapticSuccess,
  inviteFriend,
  openStarsInvoice,
  openTelegramLink,
  useBackButton,
  useMainButton,
} from '../../../lib/telegram.ts'
import type { Nav } from '../Reshaps.tsx'
import { Explainer } from './Explainer.tsx'
import { NoticesSheet } from './Notices.tsx'
import { Profile } from './Profile.tsx'
import { Dissolve } from './Dissolve.tsx'
import { Island, MorphSheet } from './Island.tsx'
import { compactCount, leftLabel, splitReactions, topReactions } from './format.ts'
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
  const [feed, setFeed] = useState<EtherState | null>(null)
  const [sort, setSort] = useState<FeedSort>('new')
  const [load, setLoad] = useState<'ok' | 'wait' | 'auth' | 'err'>('wait')
  const [view, setView] = useState<
    | { name: 'home' }
    | { name: 'friend'; id: number }
    | { name: 'channels' }
    | { name: 'add' }
    | { name: 'profile' }
  >({ name: 'home' })
  const [flashes, setFlashes] = useState<Record<string, 'extend' | 'burn'>>({})
  const seenEvents = useRef(new Set<string>())
  const primedEvents = useRef(false)
  const [compose, setCompose] = useState(false)
  const [composeOrigin, setComposeOrigin] = useState<DOMRect | null>(null)
  const [activity, setActivity] = useState(false)
  const [explainer, setExplainer] = useState(false)
  const [rain, setRain] = useState<string[] | null>(null)
  const [tick, setTick] = useState(0)

  useMainButton({ text: '', visible: false, onClick: () => {} })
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
    if (start.startsWith('inv_')) {
      void pulseApi('/api/pulse/invite', { code: start }).then(() => reloadPulse()).catch(() => {})
    }
  }, [reloadPulse])

  useEffect(() => {
    if (tab !== 'ether' && view.name !== 'channels' && view.name !== 'profile') return
    void reloadEther().catch(() => {})
  }, [tab, view.name, reloadEther])

  useEffect(() => {
    const tickPoll = () => {
      if (document.hidden) return
      if (tab !== 'ether') return
      if (view.name !== 'home' && view.name !== 'channels' && view.name !== 'profile') return
      void reloadEther().catch(() => {})
    }
    const id = window.setInterval(tickPoll, 3500)
    document.addEventListener('visibilitychange', tickPoll)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', tickPoll)
    }
  }, [tab, view.name, reloadEther])

  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 1000)
    return () => window.clearInterval(id)
  }, [])

  if (load === 'wait' && !data) {
    return (
      <div className={s.shell}>
        <div className={s.skelTitle} />
        <div className={s.skel} /><div className={s.skel} /><div className={s.skel} />
      </div>
    )
  }
  if (load === 'auth' || (load === 'err' && !data)) {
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
    <div className={s.shell}>
      {friends && view.name === 'friend' && friend && data ? (
        <FriendDetail me={data.me} friend={friend} tick={tick} onBack={() => setView({ name: 'home' })} onReload={reloadPulse} />
      ) : view.name === 'profile' ? (
        <Profile mePhoto={mePhoto} onBack={() => setView({ name: 'home' })} onFeed={setFeed} />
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
          data={data}
          mePhoto={mePhoto}
          sort={sort}
          tick={tick}
          unread={unread}
          flashes={flashes}
          onBell={() => {
            setActivity(true)
            void etherApi<EtherState>('/api/ether/notices/read', {}).then(setFeed).catch(() => {})
          }}
          onInfo={() => setExplainer(true)}
          onProfile={() => setView({ name: 'profile' })}
          onSort={(v) => { setSort(v); void reloadEther(v) }}
          onCompose={() => setCompose(true)}
          onChange={setFeed}
        />
      )}

      {friends && view.name === 'add' && data ? (
        <AddSheet invite={data.me.invite} onClose={() => setView({ name: 'home' })} />
      ) : null}
      {compose && feed ? (
        <ComposeSheet feed={feed} tick={tick} origin={composeOrigin} onClose={() => setCompose(false)} onPosted={(r) => { setFeed(r); setCompose(false) }} />
      ) : null}
      {activity && friends && data ? (
        <ActivitySheet friends={friends} data={data} onClose={() => setActivity(false)} onOpen={(id) => { setActivity(false); setTab('friends'); setView({ name: 'friend', id }) }} onPrivacy={() => { setActivity(false); nav.push({ name: 'privacy' }) }} />
      ) : activity ? (
        <NoticesSheet open notices={feed?.notices ?? []} onClose={() => setActivity(false)} />
      ) : null}
      {explainer ? <Explainer open onClose={() => setExplainer(false)} /> : null}

      {rain ? (
        <div className={s.rain} aria-hidden>
          {rain.concat(rain).map((e, i) => (
            <span key={i} className={s.drop} style={{ left: `${8 + (i * 13) % 84}%`, animationDelay: `${i * 0.07}s` }}>{e}</span>
          ))}
        </div>
      ) : null}

      {showIsland ? (
        <Island
          quiet={compose}
          onCompose={(origin) => {
            setComposeOrigin(origin)
            setCompose(true)
          }}
        />
      ) : null}
    </div>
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
      <button type="button" className={s.back} onClick={onBack}><ChevronLeft size={20} strokeWidth={1.7} /> Друзья</button>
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

function CometsHome({
  feed,
  data,
  mePhoto,
  sort,
  tick,
  unread,
  flashes,
  onBell,
  onInfo,
  onProfile,
  onSort,
  onCompose,
  onChange,
}: {
  feed: EtherState | null
  data: PulseState | null
  mePhoto?: string
  sort: FeedSort
  tick: number
  unread: number
  flashes: Record<string, 'extend' | 'burn'>
  onBell: () => void
  onInfo: () => void
  onProfile: () => void
  onSort: (v: FeedSort) => void
  onCompose: () => void
  onChange: (s: EtherState) => void
}) {
  void data
  void tick
  const allPosts = feed?.posts ?? []
  const hall = feed?.hall ?? null
  const posts = allPosts.filter((p) => p.id !== hall?.id)
  const me = feed?.me
  return (
    <div className={s.page}>
      <div className={s.head}>
        <div className={s.headLeft}>
          <button type="button" className={s.bellPill} onClick={() => { hapticPress(); onBell() }} aria-label="Уведомления">
            <Bell size={18} strokeWidth={1.7} />
            {unread ? <i>{unread}</i> : null}
          </button>
          <button type="button" className={s.infoBtn} aria-label="Как это работает" onClick={() => { hapticPress(); onInfo() }}>
            <Info size={16} strokeWidth={1.7} />
          </button>
        </div>
        <div className={s.headRight}>
          <button type="button" className={s.meBtn} aria-label="Профиль" onClick={() => { hapticPress(); onProfile() }}>
            <Avatar name={me?.name ?? 'Я'} letter={me?.letter ?? '•'} colors={me?.colors ?? ['#5e5ce6', '#0a84ff']} photoUrl={me?.photoUrl || mePhoto} size="sm" />
          </button>
        </div>
      </div>
      <div className={s.sortSeg} role="tablist" aria-label="Сортировка" data-testid="sort-seg">
        <button type="button" role="tab" aria-selected={sort === 'new'} className={`${s.sortBtn} ${sort === 'new' ? s.sortOn : ''}`} data-testid="sort-lenta" onClick={() => onSort('new')}>Лента</button>
        <button type="button" role="tab" aria-selected={sort === 'hot'} className={`${s.sortBtn} ${sort === 'hot' ? s.sortOn : ''}`} data-testid="sort-top" onClick={() => onSort('hot')}>Топ</button>
        <button type="button" role="tab" aria-selected={sort === 'final'} className={`${s.sortBtn} ${sort === 'final' ? s.sortOn : ''}`} data-testid="sort-tayut" onClick={() => onSort('final')}>Тают</button>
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
        <><div className={s.skel} /><div className={s.skel} /><div className={s.skel} /></>
      ) : posts.length ? (
        posts.map((p) => <PostCard key={p.id} post={p} starsPerHour={feed.starsPerHour} amounts={feed.tipAmounts} onChange={onChange} sort={sort} flash={flashes[p.id]} follows={feed.follows} />)
      ) : (
        <div className={`${s.card} ${s.empty}`}>
          <p>Пока тихо. Напиши первый пост — на час или на сутки.</p>
          <button type="button" className={s.cta} onClick={onCompose}>Написать</button>
        </div>
      )}
    </div>
  )
}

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

function PostCard({
  post,
  starsPerHour,
  amounts,
  onChange,
  sort,
  hall = false,
  flash,
  follows,
}: {
  post: EtherPost
  starsPerHour: number
  amounts: number[]
  onChange: (s: EtherState) => void
  sort: FeedSort
  hall?: boolean
  flash?: 'extend' | 'burn'
  follows?: number[]
}) {
  const { showToast } = useToast()
  const [tip, setTip] = useState(false)
  const [burnOpen, setBurnOpen] = useState(false)
  const [reactOpen, setReactOpen] = useState<'pos' | 'neg' | 'all' | null>(null)
  const [more, setMore] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [comments, setComments] = useState(false)
  const [dissolving, setDissolving] = useState(false)
  const [gone, setGone] = useState(false)
  const [grow, setGrow] = useState(false)
  const [burnFlash, setBurnFlash] = useState(false)
  const box = useRef<HTMLElement>(null)
  const left = Math.max(0, post.expiresAt - Date.now())
  const life = hall ? 1 : Math.max(0, Math.min(1, post.leftMs > 0 ? left / Math.max(1, post.expiresAt - post.createdAt) : 0))
  const burn = hall ? 0 : 1 - life
  const fade = hall ? 1 : Math.max(0.38, Math.min(1, 0.38 + life * 0.62))
  const where =
    post.author.kind === 'channel'
      ? `В канале ${post.author.username ? '@' + post.author.username : post.author.title}`
      : post.author.kind === 'anon'
        ? 'Анонимно'
        : 'Рестайм'
  const openChannel = () => {
    if (post.author.link) openTelegramLink(post.author.link)
  }
  const liked = post.likedBy ?? []
  const reactions = post.reactions ?? []
  const sides = splitReactions(reactions)
  const posLead = topReactions(sides.positive, 2)
  const negLead = topReactions(sides.negative, 2)
  const reactLead = topReactions(reactions)
  const isAnon = post.author.kind === 'anon'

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
    if (flash === 'extend') {
      setGrow(true)
      const t = window.setTimeout(() => setGrow(false), 1400)
      return () => window.clearTimeout(t)
    }
    setBurnFlash(true)
    const t = window.setTimeout(() => setBurnFlash(false), 1600)
    return () => window.clearTimeout(t)
  }, [flash])

  if (gone) return null
  return (
    <>
      <div className={s.postWrap} style={{ position: 'relative' }} data-dissolving={dissolving ? '1' : undefined}>
      <article
        ref={box}
        id={`post-${post.id}`}
        className={`${s.post} ${dissolving ? s.dissolving : ''} ${hall ? s.hallCard : ''}`}
        style={{
          opacity: dissolving ? 0.35 : fade,
          filter: hall ? undefined : `grayscale(${Math.min(1, burn * 1.05) * 100}%) saturate(${Math.max(0.2, 1 - burn * 0.85)})`,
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
            <Avatar name={post.author.title} letter={post.author.letter} colors={post.author.colors} photoUrl={post.author.photoUrl} size="sm" />
            <span className={s.body}>
              <span className={s.name}>{post.author.title}{post.author.mine ? ' · ты' : ''}</span>
              <span className={s.meta}>{where} · {timeAgo(post.createdAt)}</span>
            </span>
          </button>
          <button type="button" className={s.cardMore} data-testid="post-more" aria-label="Ещё" onClick={() => { hapticPress(); setMore(true) }}>
            <MoreHorizontal size={20} strokeWidth={1.7} />
          </button>
        </div>
        {post.text ? <p className={s.postText}><RichText text={post.text} /></p> : null}
        {post.photo ? (
          <button type="button" className={s.media} onClick={() => { hapticPress(); if (post.author.kind === 'channel') openChannel() }}>
            <img src={post.photo} alt="" />
          </button>
        ) : null}
        <div className={`${s.life} ${grow ? s.lifeGrow : ''} ${burnFlash ? s.lifeBurnFlash : ''}`} data-testid="life-bar" data-flash={grow ? 'extend' : burnFlash ? 'burn' : undefined}><i style={{ width: `${Math.round(Math.max(2, life * 100))}%` }} />{burnFlash ? <span className={s.fireBurst} aria-hidden>🔥🔥🔥</span> : null}</div>
        <div className={s.postFoot} data-testid="post-foot">
          <div className={s.footMain}>
            {isAnon ? (
              <>
                <button
                  type="button"
                  className={`${s.reactPill} ${sides.positive.some((r) => r.mine) ? s.reactPillOn : ''}`}
                  data-testid="react-pill-pos"
                  aria-label="Положительные реакции"
                  onClick={() => { hapticPress(); setReactOpen('pos') }}
                >
                  <span className={s.reactStack} aria-hidden>
                    {(posLead.emojis.length ? posLead.emojis : ['❤️']).map((e) => (
                      <span key={e}>{e}</span>
                    ))}
                  </span>
                  {posLead.total ? compactCount(posLead.total) : ''}
                </button>
                <button
                  type="button"
                  className={`${s.reactPill} ${s.reactPillNeg} ${sides.negative.some((r) => r.mine) ? s.reactPillOn : ''}`}
                  data-testid="react-pill-neg"
                  aria-label="Негативные реакции"
                  onClick={() => { hapticPress(); setReactOpen('neg') }}
                >
                  <span className={s.reactStack} aria-hidden>
                    {(negLead.emojis.length ? negLead.emojis : ['👎']).map((e) => (
                      <span key={e}>{e}</span>
                    ))}
                  </span>
                  {negLead.total ? compactCount(negLead.total) : ''}
                </button>
              </>
            ) : (
              <button
                type="button"
                className={`${s.reactPill} ${reactions.some((r) => r.mine) ? s.reactPillOn : ''}`}
                data-testid="react-pill"
                aria-label="Реакции"
                onClick={() => { hapticPress(); setReactOpen('all') }}
              >
                <span className={s.reactStack} aria-hidden>
                  {(reactLead.emojis.length ? reactLead.emojis : (post.reactionMode === 'stars' ? ['⭐'] : ['❤️'])).map((e) => (
                    <span key={e}>{e}</span>
                  ))}
                </span>
                {reactLead.total ? compactCount(reactLead.total) : ''}
              </button>
            )}
            <button type="button" className={s.act} aria-label="Комментарии" onClick={() => { hapticPress(); setComments(true) }}>
              <MessageCircle size={17} strokeWidth={1.7} /> {post.commentCount ? compactCount(post.commentCount) : ''}
            </button>
            <button type="button" className={s.act} aria-label="Продлить" data-testid="extend-btn" onClick={() => { hapticPress(); setTip(true) }}>
              <Star size={17} strokeWidth={1.7} /> {post.stars ? compactCount(post.stars) : ''}
            </button>
            {isAnon && !hall ? (
              <button type="button" className={`${s.act} ${s.actIcon}`} aria-label="Сжечь" data-testid="burn-btn" onClick={() => { hapticPress(); setBurnOpen(true) }}>
                <Flame size={17} strokeWidth={1.7} />
              </button>
            ) : null}
          </div>
          <span className={`${s.timer} ${!hall && left < 15 * 60_000 ? s.timerLow : ''}`} data-testid="timer">{hall ? leftLabel(Math.max(0, (post.hallUntil ?? 0) - Date.now())) : leftLabel(left)}</span>
        </div>
      </article>
        <Dissolve play={dissolving} onDone={() => setGone(true)} />
      </div>
      {tip ? (
        <BottomSheet open title="Продлить пост" onClose={() => setTip(false)}>
          <p className={s.hint}>Звёзды идут в Reshaps и продлевают жизнь поста: {starsPerHour}⭐ = +1 час. Вывода автору нет.</p>
          <div className={s.pills} style={{ marginTop: 12 }}>
            {amounts.map((n) => (
              <button
                key={n}
                type="button"
                className={s.pill}
                onClick={async () => {
                  const inv = await etherApi<{ url: string }>('/api/ether/tip', { id: post.id, stars: n })
                  const status = await openStarsInvoice(inv.url)
                  if (status === 'paid') {
                    hapticSuccess()
                    const hours = Math.floor(n / starsPerHour)
                    setGrow(true)
                    window.setTimeout(() => setGrow(false), 1200)
                    onChange(await etherApi<EtherState>(`/api/ether?sort=${sort}`))
                    if (hours) showToast(`Ты продлил на ${hours}ч`, 'success')
                  }
                  setTip(false)
                }}
              >
                {n}⭐ · +{Math.floor(n / starsPerHour)} ч
              </button>
            ))}
          </div>
        </BottomSheet>
      ) : null}
      {reactOpen ? (
        <BottomSheet open title={reactOpen === 'neg' ? 'Негативные реакции' : reactOpen === 'pos' ? 'Положительные реакции' : 'Реакции'} onClose={() => setReactOpen(null)}>
          <div className={s.reactPicker} data-testid="react-picker">
            {(reactOpen === 'pos' ? sides.positive : reactOpen === 'neg' ? sides.negative : reactions).map((r) => (
              <button
                key={r.emoji}
                type="button"
                className={`${s.reactPick} ${r.mine ? s.actOn : ''}`}
                title={r.paid ? `${r.stars}⭐` : undefined}
                onClick={async () => {
                  hapticPress()
                  if (r.paid) {
                    const inv = await etherApi<{ url: string }>('/api/ether/react', { id: post.id, emoji: r.emoji, paid: true })
                    const status = await openStarsInvoice(inv.url)
                    if (status === 'paid') {
                      hapticSuccess()
                      onChange(await etherApi<EtherState>(`/api/ether?sort=${sort}`))
                    }
                    return
                  }
                  onChange(await etherApi<EtherState>('/api/ether/react', { id: post.id, emoji: r.emoji, sort }))
                }}
              >
                <span className={s.reactEmo}>{r.emoji}</span>
                {r.count ? compactCount(r.count) : ''}
                {r.paid ? <span className={s.meta}>{r.stars}⭐</span> : null}
              </button>
            ))}
          </div>
        </BottomSheet>
      ) : null}
      {burnOpen ? (

        <BottomSheet open title="Сжечь 30 мин" onClose={() => setBurnOpen(false)}>
          <div data-testid="burn-sheet">
            <p className={s.hint}>10⭐ снимают 30 минут жизни анонимного поста. Один раз с человека. Нельзя в первые и последние 10 минут — тогда только продлить. Звёзды идут в Reshaps, вывода нет.</p>
            {post.burnReason === 'too_soon' ? <p className={s.hint}>Ещё рано: подожди 10 минут после публикации.</p> : null}
            {post.burnReason === 'too_late' ? <p className={s.hint}>Осталось меньше 10 минут — сжечь нельзя, только продлить.</p> : null}
            {post.burnReason === 'already' || post.burned ? <p className={s.hint}>Ты уже сжигал этот пост.</p> : null}
            {post.canBurn ? (
              <button
                type="button"
                className={s.burnCta}
                onClick={async () => {
                  const inv = await etherApi<{ url: string }>('/api/ether/burn', { id: post.id })
                  const status = await openStarsInvoice(inv.url)
                  if (status === 'paid') {
                    hapticSuccess()
                    setBurnFlash(true)
                    window.setTimeout(() => setBurnFlash(false), 1600)
                    onChange(await etherApi<EtherState>(`/api/ether?sort=${sort}`))
                    showToast('Сожгли 30 мин', 'success')
                  }
                  setBurnOpen(false)
                }}
              >
                Сжечь за 10⭐
              </button>
            ) : null}
          </div>
        </BottomSheet>
      ) : null}
      {more ? (
        <BottomSheet open title="Пост" onClose={() => setMore(false)}>
          <div className={s.reportList} data-testid="post-menu">
          {post.author.kind === 'channel' && post.author.link ? (
            <>
              <button type="button" className={s.reportRow} onClick={() => { openChannel(); setMore(false) }}>Открыть канал</button>
              <button type="button" className={s.reportRow} onClick={() => { openChannel(); setMore(false) }}>Подписаться в Telegram</button>
              {post.author.channelId && !(follows ?? []).includes(post.author.channelId) ? (
                <button type="button" className={s.reportRow} onClick={async () => {
                  onChange(await etherApi<EtherState>('/api/ether/follow', { channelId: post.author.channelId }))
                  setMore(false)
                }}>Подписка в Рестайме</button>
              ) : null}
            </>
          ) : null}
          <button type="button" className={s.reportRow} onClick={() => { setMore(false); setTip(true) }}>Продлить звёздами</button>
          {!post.author.mine && !post.reported ? (
            <button
              type="button"
              className={s.reportRow}
              data-testid="report-open"
              onClick={() => {
                hapticPress()
                setMore(false)
                setReportOpen(true)
              }}
            >
              <Flag size={16} strokeWidth={1.5} style={{ marginRight: 6, verticalAlign: 'middle' }} /> Пожаловаться
            </button>
          ) : null}
          </div>
        </BottomSheet>
      ) : null}
      {reportOpen ? (
        <BottomSheet open title="Пожаловаться" onClose={() => setReportOpen(false)}>
          <div className={s.reportList} data-testid="report-sheet">
            <p className={s.hint}>Пост сразу исчезнет у вас. Если на него пожалуются несколько человек, он исчезнет у всех.</p>
            {REPORT_REASONS.map((r) => (
              <button
                key={r.id}
                type="button"
                className={s.reportRow}
                data-testid={`report-reason-${r.id}`}
                onClick={async () => {
                  hapticPress()
                  onChange(await etherApi<EtherState>('/api/ether/report', { id: post.id, reason: r.id, sort }))
                  setReportOpen(false)
                  showToast('Жалоба отправлена', 'success')
                }}
              >
                {r.label}
              </button>
            ))}
          </div>
        </BottomSheet>
      ) : null}
      {comments ? <CommentsSheet post={post} sort={sort} onChange={onChange} onClose={() => setComments(false)} /> : null}
    </>
  )
}

function CommentsSheet({ post, sort, onChange, onClose }: { post: EtherPost; sort: FeedSort; onChange: (s: EtherState) => void; onClose: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <BottomSheet open title="Комментарии" onClose={onClose}>
      <p className={s.hint}>Комментарии живут столько же, сколько пост, и исчезнут вместе с ним.</p>
      <div className={s.comments}>
        {post.comments.length ? post.comments.map((c) => (
          <div key={c.id} className={s.comment}>
            <Avatar name={c.author.name} letter={c.author.letter} colors={c.author.colors} photoUrl={c.author.photoUrl} size="sm" />
            <div>
              <div className={s.name} style={{ fontSize: 15 }}>{c.author.name}</div>
              <p><RichText text={c.text} /></p>
              <div className={s.cMeta}>{timeAgo(c.at)}</div>
            </div>
          </div>
        )) : <p className={s.hint}>Пока нет комментариев.</p>}
      </div>
      <form
        className={s.cForm}
        onSubmit={async (e) => {
          e.preventDefault()
          if (!text.trim() || busy) return
          setBusy(true)
          try {
            onChange(await etherApi<EtherState>('/api/ether/comment', { id: post.id, text, sort }))
            setText('')
            hapticSuccess()
          } finally {
            setBusy(false)
          }
        }}
      >
        <input value={text} maxLength={240} placeholder="Написать комментарий" onChange={(e) => setText(e.target.value)} />
        <button type="submit" disabled={busy || !text.trim()}>Отправить</button>
      </form>
    </BottomSheet>
  )
}

function ComposeSheet({
  feed,
  tick,
  origin,
  onClose,
  onPosted,
}: {
  feed: EtherState
  tick: number
  origin?: DOMRect | null
  onClose: () => void
  onPosted: (s: EtherState) => void
}) {
  const [text, setText] = useState('')
  const [hours, setHours] = useState(6)
  const [as, setAs] = useState<'anon' | 'channel'>('anon')
  const [channel, setChannel] = useState<number | null>(feed.channels[0]?.id ?? null)
  const [sourceId, setSourceId] = useState<string | null>(null)
  const [picks, setPicks] = useState<ChannelPick[]>([])
  const [picksLoad, setPicksLoad] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [photo, setPhoto] = useState<string | undefined>()
  const [preview, setPreview] = useState<string | undefined>()
  void tick
  const ch = feed.channels.find((c) => c.id === channel)
  const blocked = Boolean(ch?.active)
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
    setPhoto(j.url)
    setPreview(URL.createObjectURL(file))
  }

  return (
    <MorphSheet open title="Новый пост" origin={origin} onClose={onClose}>
      <div className={s.mTitle} style={{ marginBottom: 8 }}>От кого</div>
      <div className={s.seg} data-testid="author-seg">
        <button type="button" className={as === 'anon' ? s.segOn : s.segBtn} onClick={() => { setAs('anon'); setSourceId(null) }}>Анонимно</button>
        <button type="button" className={as === 'channel' ? s.segOn : s.segBtn} onClick={() => { setAs('channel'); setChannel(feed.channels[0]?.id ?? null) }}>От канала</button>
      </div>
      {as === 'anon' ? (
        <>
          <p className={s.hint} style={{ marginTop: 8 }}>Без имени и юзернейма — только текст и реакции.</p>
          <textarea className={s.area} maxLength={500} placeholder="Что сейчас?" value={text} onChange={(e) => setText(e.target.value)} />
          <div className={s.meta} style={{ margin: '8px 0 4px', textAlign: 'right' }}>{text.length}/500</div>
          <div className={s.photoPick}>
            <label className={s.photoBtn}>
              <ImagePlus size={16} strokeWidth={1.7} /> Фото
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void pickPhoto(f).catch(() => setErr('Не получилось загрузить фото.'))
                }}
              />
            </label>
            {preview ? <img className={s.photoPrev} src={preview} alt="" /> : null}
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
          <button key={h} type="button" className={`${s.pill} ${hours === h ? s.pillOn : ''}`} onClick={() => setHours(h)}>
            {h === 1 ? '1 час' : `${h} ч`}
          </button>
        ))}
      </div>
      {err ? <p className={s.hint} style={{ color: 'var(--danger)' }}>{err}</p> : null}
      <button
        type="button"
        className={s.cta}
        style={{ marginTop: 16 }}
        disabled={busy || blocked || (as === 'anon' ? (!text.trim() && !photo) : !channel || !sourceId || !feed.channels.length)}
        onClick={async () => {
          setBusy(true)
          setErr('')
          try {
            const r = await etherApi<EtherState>('/api/ether/post', as === 'channel'
              ? { hours, channelId: channel, sourceId, sort: feed.sort }
              : { text, hours, anon: true, photo, sort: feed.sort })
            hapticSuccess()
            onPosted(r)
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
      <button type="button" className={s.back} onClick={onBack}><ChevronLeft size={20} strokeWidth={1.7} /> Рестайм</button>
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
