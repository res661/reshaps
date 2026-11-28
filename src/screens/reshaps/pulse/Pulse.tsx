/** Рестайм — лента коротких постов. Раздел «Друзья» скрыт флагом. */
import { Bell, ChevronLeft, Flag, ImagePlus, Info, MessageCircle, MoreHorizontal, Plus, Share, Star } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { BottomSheet } from '../../../components/BottomSheet.tsx'
import { ApiError } from '../../../lib/api.ts'
import type { EtherChannel, EtherPost, EtherState, EtherStory } from '../../../lib/etherApi.ts'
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
import { Dock } from './Dock.tsx'
import s from './pulse.module.css'

const SIGNALS = [
  { kind: 'sticker' as const, emoji: '✨', label: 'Вспышка' },
  { kind: 'poke' as const, emoji: '📡', label: 'Импульс' },
  { kind: 'pat' as const, emoji: '🪐', label: 'Притяжение' },
]

const PRESENCE = [
  { kind: 'online' as const, label: 'На связи', color: '#34C759', icon: '●' },
  { kind: 'idle' as const, label: 'Отошёл', color: '#FFCC00', icon: '❚❚' },
  { kind: 'dnd' as const, label: 'Не беспокоить', color: '#FF3B30', icon: '−' },
  { kind: 'invisible' as const, label: 'Невидимка', color: '#8E8E93', icon: '◌' },
]

function rainFor(kind: string) {
  if (kind === 'pat') return ['🪐', '✨', '💛', '🪐']
  if (kind === 'poke') return ['📡', '✨', '⚡', '💫']
  return ['✨', '✦', '🌟', '✨']
}

function leftLabel(ms: number) {
  if (ms <= 0) return 'исчезает'
  const sec = Math.max(0, Math.floor(ms / 1000))
  if (sec < 60) return `${sec} сек`
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min} мин`
  const h = Math.floor(min / 60)
  const rm = min % 60
  return rm ? `${h} ч ${rm} мин` : `${h} ч`
}

function timeAgo(ts: number) {
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (sec < 45) return 'только что'
  if (sec < 3600) return `${Math.floor(sec / 60)} мин назад`
  if (sec < 86400) return `~${Math.floor(sec / 3600)} ч назад`
  const d = Math.floor(sec / 86400)
  return d === 1 ? 'вчера' : `${d} дн назад`
}

function presenceLabel(kind?: string) {
  return PRESENCE.find((p) => p.kind === kind)?.label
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

function StatusMenu({
  origin,
  current,
  onPick,
  onClose,
}: {
  origin: { x: number; y: number }
  current?: string
  onPick: (kind: string) => void
  onClose: () => void
}) {
  const left = Math.min(Math.max(12, origin.x - 40), window.innerWidth - 240)
  const top = Math.max(12, origin.y - 230)
  return (
    <>
      <button type="button" className={s.menuBack} aria-label="Закрыть" onClick={onClose} />
      <div className={s.menu} style={{ left, top }} role="menu">
        {PRESENCE.map((p) => (
          <button
            key={p.kind}
            type="button"
            className={s.menuItem}
            style={{ fontWeight: current === p.kind ? 600 : 400 }}
            onClick={() => { hapticPress(); onPick(p.kind) }}
          >
            <span className={s.menuDot} style={{ background: p.color }}>{p.icon}</span>
            {p.label}
          </button>
        ))}
      </div>
    </>
  )
}

export function PulseApp({ nav, friends = false }: { nav: Nav; friends?: boolean }) {
  const [tab, setTab] = useState<'friends' | 'ether'>('ether')
  const [data, setData] = useState<PulseState | null>(null)
  const [feed, setFeed] = useState<EtherState | null>(null)
  const [sort, setSort] = useState<'hot' | 'new'>('hot')
  const [load, setLoad] = useState<'ok' | 'wait' | 'auth' | 'err'>('wait')
  const [view, setView] = useState<
    | { name: 'home' }
    | { name: 'friend'; id: number }
    | { name: 'channels' }
    | { name: 'add' }
  >({ name: 'home' })
  const [compose, setCompose] = useState(false)
  const [activity, setActivity] = useState(false)
  const [statusAt, setStatusAt] = useState<{ x: number; y: number } | null>(null)
  const [rain, setRain] = useState<string[] | null>(null)
  const [tick, setTick] = useState(0)

  useMainButton({ text: '', visible: false, onClick: () => {} })
  useBackButton(view.name !== 'home' || compose || activity, () => {
    if (compose) setCompose(false)
    else if (activity) setActivity(false)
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

  const reloadEther = useCallback(async (next?: 'hot' | 'new') => {
    const q = next ?? sort
    const r = await etherApi<EtherState>(`/api/ether?sort=${q}`)
    setFeed(r)
    return r
  }, [sort])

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
    if (tab !== 'ether' && view.name !== 'channels') return
    void reloadEther().catch(() => {})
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
  const unread = data?.pendingPings.length ?? 0
  const mePhoto = data?.me.photoUrl || getTelegram()?.initDataUnsafe?.user?.photo_url
  const meAv = data?.me ? (
    <Avatar name={data.me.name} letter={data.me.letter} colors={data.me.colors} photoUrl={mePhoto} presence={data.me.presence} size="sm" />
  ) : null

  const showDock = view.name === 'home' || view.name === 'add'

  return (
    <div className={s.shell}>
      {friends && view.name === 'friend' && friend && data ? (
        <FriendDetail me={data.me} friend={friend} tick={tick} onBack={() => setView({ name: 'home' })} onReload={reloadPulse} />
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
          onBell={() => setActivity(true)}
          onMe={(o) => setStatusAt(o)}
          onSort={(v) => { setSort(v); void reloadEther(v) }}
          onCompose={() => setCompose(true)}
          onChannels={() => setView({ name: 'channels' })}
          onChange={setFeed}
        />
      )}

      {friends && view.name === 'add' && data ? (
        <AddSheet invite={data.me.invite} onClose={() => setView({ name: 'home' })} />
      ) : null}
      {compose && feed ? (
        <ComposeSheet feed={feed} tick={tick} onClose={() => setCompose(false)} onPosted={(r) => { setFeed(r); setCompose(false) }} />
      ) : null}
      {activity && data ? (
        <ActivitySheet friends={friends} data={data} onClose={() => setActivity(false)} onOpen={(id) => { if (!friends) return; setActivity(false); setTab('friends'); setView({ name: 'friend', id }) }} onPrivacy={() => { setActivity(false); nav.push({ name: 'privacy' }) }} />
      ) : null}
      {statusAt && data ? (
        <StatusMenu
          origin={statusAt}
          current={data.me.presence}
          onClose={() => setStatusAt(null)}
          onPick={async (kind) => {
            setStatusAt(null)
            const r = await pulseApi<PulseState>('/api/pulse/presence', { kind })
            setData(r)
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

      {showDock ? (
        <Dock
          tab={tab}
          friends={friends}
          onTab={(t) => { setTab(t); setView({ name: 'home' }) }}
          unread={unread}
          onBell={() => setActivity(true)}
          onCompose={() => setCompose(true)}
          onMe={(o) => setStatusAt(o)}
          me={meAv}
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
              <Avatar {...f} presence={f.presence} />
              <span className={s.body}>
                <span className={s.name}>{f.crown ? '✦ ' : ''}{f.name}</span>
                <span className={s.meta}>{presenceLabel(f.presence) ?? (f.status.emoji + ' ' + f.status.label)}</span>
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
                  <Avatar {...f} size="sm" presence={f.presence} />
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
        <Avatar {...friend} size="lg" presence={friend.presence} />
        <div>
          <h1 className={s.title} style={{ fontSize: 28, textAlign: 'left' }}>{friend.crown ? '✦ ' : ''}{friend.name}</h1>
          <p className={s.meta}>{friend.username ? `@${friend.username} · ` : ''}{presenceLabel(friend.presence) ?? `${friend.status.emoji} ${friend.status.label}`}</p>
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
  onBell,
  onMe,
  onSort,
  onCompose,
  onChannels,
  onChange,
}: {
  feed: EtherState | null
  data: PulseState | null
  mePhoto?: string
  sort: 'hot' | 'new'
  tick: number
  unread: number
  onBell: () => void
  onMe: (o: { x: number; y: number }) => void
  onSort: (v: 'hot' | 'new') => void
  onCompose: () => void
  onChannels: () => void
  onChange: (s: EtherState) => void
}) {
  void tick
  const posts = feed?.posts ?? []
  const me = data?.me ?? feed?.me
  return (
    <div className={s.page}>
      <div className={s.head}>
        <button type="button" className={s.bellPill} onClick={() => { hapticPress(); onBell() }} aria-label="Уведомления">
          <Bell size={18} strokeWidth={1.7} />
          {unread ? <i>{unread}</i> : null}
        </button>
        {me ? (
          <button
            type="button"
            style={{ border: 0, background: 'none', padding: 0 }}
            aria-label="Мой статус"
            onClick={(e) => {
              hapticPress()
              const r = e.currentTarget.getBoundingClientRect()
              onMe({ x: r.left, y: r.top })
            }}
          >
            <Avatar name={me.name} letter={me.letter} colors={me.colors} photoUrl={mePhoto || me.photoUrl} presence={'presence' in me ? (me as PulseState['me']).presence : undefined} />
          </button>
        ) : null}
      </div>
      <InfoTitle title="Рестайм">
        <p>Рестайм — короткие посты в Telegram: они появляются на час, два, шесть или сутки и исчезают навсегда. Можно написать от себя, анонимно (без имени и юзернейма) или от канала. Это слой поверх Telegram, не отдельная сеть.</p>
        <p>У анонимных и личных постов — свободные реакции, в том числе резкие. У каналов бесплатных реакций нет: только реакции за звёзды и продление жизни поста.</p>
      </InfoTitle>
      <div className={s.chips}>
        <button type="button" className={`${s.chip} ${sort === 'hot' ? s.chipOn : ''}`} onClick={() => onSort('hot')}>Горячее</button>
        <button type="button" className={`${s.chip} ${sort === 'new' ? s.chipOn : ''}`} onClick={() => onSort('new')}>Новое</button>
        <button type="button" className={s.chip} onClick={onChannels}>Каналы</button>
      </div>
      {feed?.stories?.length ? <StoryRow stories={feed.stories} /> : null}
      {!feed ? (
        <><div className={s.skel} /><div className={s.skel} /><div className={s.skel} /></>
      ) : posts.length ? (
        posts.map((p) => <PostCard key={p.id} post={p} starsPerHour={feed.starsPerHour} amounts={feed.tipAmounts} onChange={onChange} sort={sort} />)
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
          <span className={s.bubble}>
            {st.badge === 'live' ? <b>live</b> : null}
            {st.badge === 'live' ? 'только что' : 'написал пост'}
          </span>
          <span className={s.storyAv}>
            <Avatar name={st.title} letter={st.letter} colors={st.colors} photoUrl={st.photoUrl} />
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
}: {
  post: EtherPost
  starsPerHour: number
  amounts: number[]
  onChange: (s: EtherState) => void
  sort: 'hot' | 'new'
}) {
  const [tip, setTip] = useState(false)
  const [more, setMore] = useState(false)
  const [comments, setComments] = useState(false)
  const left = Math.max(0, post.expiresAt - Date.now())
  const life = post.life
  const fade = Math.max(0.42, Math.min(1, 0.4 + life * 0.7))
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
  return (
    <>
      <article className={s.post} style={{ opacity: fade }}>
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
        <button type="button" className={s.postHead} onClick={() => { hapticPress(); if (post.author.kind === 'channel') openChannel() }}>
          <Avatar name={post.author.title} letter={post.author.letter} colors={post.author.colors} photoUrl={post.author.photoUrl} size="sm" />
          <span className={s.body}>
            <span className={s.name}>{post.author.title}{post.author.mine ? ' · ты' : ''}</span>
            <span className={s.meta}>{where} · {timeAgo(post.createdAt)}</span>
          </span>
        </button>
        {post.text ? <p className={s.postText}><RichText text={post.text} /></p> : null}
        {post.photo ? (
          <button type="button" className={s.media} onClick={() => { hapticPress(); if (post.author.kind === 'channel') openChannel() }}>
            <img src={post.photo} alt="" />
          </button>
        ) : null}
        <div className={s.life}><i style={{ width: `${Math.round(Math.max(2, life * 100))}%` }} /></div>
        <div className={s.postFoot}>
          {(post.reactions ?? []).map((r) => (
            <button
              key={r.emoji}
              type="button"
              className={`${s.act} ${r.mine ? s.actOn : ''}`}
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
              {r.count || (r.paid ? r.stars + '⭐' : '')}
            </button>
          ))}
          <button type="button" className={s.act} onClick={() => { hapticPress(); setComments(true) }}>
            <MessageCircle size={18} strokeWidth={1.5} /> {post.commentCount || ''}
          </button>
          {post.reactionMode === 'stars' ? (
            <button type="button" className={s.act} onClick={() => { hapticPress(); setTip(true) }}>
              <Star size={18} strokeWidth={1.5} /> {post.stars ? `${post.stars}` : 'Продлить'}
            </button>
          ) : null}
          <span className={`${s.timer} ${left < 15 * 60_000 ? s.timerLow : ''}`}>{leftLabel(left)}</span>
          <button type="button" className={`${s.act} ${s.more}`} aria-label="Ещё" onClick={() => { hapticPress(); setMore(true) }}>
            <MoreHorizontal size={18} strokeWidth={1.5} />
          </button>
        </div>
      </article>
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
                    onChange(await etherApi<EtherState>(`/api/ether?sort=${sort}`))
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
      {more ? (
        <BottomSheet open title="Пост" onClose={() => setMore(false)}>
          {post.author.kind === 'channel' && post.author.link ? (
            <>
              <button type="button" className={s.cta} onClick={() => { openChannel(); setMore(false) }}>Открыть канал</button>
              <button type="button" className={s.ghostBtn} onClick={() => { openChannel(); setMore(false) }}>Подписаться в Telegram</button>
            </>
          ) : null}
          <button type="button" className={s.ghostBtn} onClick={() => { setMore(false); setTip(true) }}>Продлить звёздами</button>
          {!post.author.mine && !post.reported ? (
            <button
              type="button"
              className={s.ghostBtn}
              onClick={async () => {
                hapticPress()
                onChange(await etherApi<EtherState>('/api/ether/report', { id: post.id, sort }))
                setMore(false)
              }}
            >
              <Flag size={16} strokeWidth={1.5} style={{ marginRight: 6, verticalAlign: 'middle' }} /> Пожаловаться
            </button>
          ) : null}
        </BottomSheet>
      ) : null}
      {comments ? <CommentsSheet post={post} sort={sort} onChange={onChange} onClose={() => setComments(false)} /> : null}
    </>
  )
}

function CommentsSheet({ post, sort, onChange, onClose }: { post: EtherPost; sort: 'hot' | 'new'; onChange: (s: EtherState) => void; onClose: () => void }) {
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
  onClose,
  onPosted,
}: {
  feed: EtherState
  tick: number
  onClose: () => void
  onPosted: (s: EtherState) => void
}) {
  const [text, setText] = useState('')
  const [hours, setHours] = useState(6)
  const [anon, setAnon] = useState(false)
  const [channel, setChannel] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [photo, setPhoto] = useState<string | undefined>()
  const [preview, setPreview] = useState<string | undefined>()
  void tick
  const ch = feed.channels.find((c) => c.id === channel)
  const blocked = Boolean(ch?.active)
  const left = ch?.active ? Math.max(0, ch.active.expiresAt - Date.now()) : 0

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
    <BottomSheet open title="Новый пост" onClose={onClose}>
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
      <div className={s.mTitle} style={{ marginBottom: 8 }}>Сколько жить</div>
      <div className={s.pills}>
        {feed.lifetimes.map((h) => (
          <button key={h} type="button" className={`${s.pill} ${hours === h ? s.pillOn : ''}`} onClick={() => setHours(h)}>
            {h === 1 ? '1 час' : `${h} ч`}
          </button>
        ))}
      </div>
      {feed.channels.length ? (
        <div style={{ marginTop: 14 }}>
          <div className={s.mTitle} style={{ marginBottom: 8 }}>От канала</div>
          <div className={s.pills}>
            <button type="button" className={`${s.pill} ${channel == null ? s.pillOn : ''}`} onClick={() => setChannel(null)}>От себя</button>
            {feed.channels.map((c) => (
              <button key={c.id} type="button" className={`${s.pill} ${channel === c.id ? s.pillOn : ''}`} onClick={() => { setChannel(c.id); setAnon(false) }}>
                {c.title}
              </button>
            ))}
          </div>
          {blocked ? <p className={s.hint} style={{ marginTop: 8 }}>У канала уже есть живой пост. Следующий — через {leftLabel(left)}.</p> : null}
        </div>
      ) : null}
      {channel == null ? (
        <div className={s.switchRow}>
          <span className={s.body}>
            <span className={s.name}>Анонимно</span>
            <span className={s.meta}>Без имени и юзернейма — только текст</span>
          </span>
          <button type="button" className={`${s.toggle} ${anon ? s.toggleOn : ''}`} aria-label="Анонимно" onClick={() => setAnon((v) => !v)} />
        </div>
      ) : null}
      {err ? <p className={s.hint} style={{ color: 'var(--danger)' }}>{err}</p> : null}
      <button
        type="button"
        className={s.cta}
        disabled={busy || blocked || (!text.trim() && !photo)}
        onClick={async () => {
          setBusy(true)
          setErr('')
          try {
            const r = await etherApi<EtherState>('/api/ether/post', { text, hours, anon, channelId: channel ?? undefined, photo, sort: feed.sort })
            hapticSuccess()
            onPosted(r)
          } catch (e) {
            const st = e instanceof ApiError ? e.status : 0
            setErr(st === 429 ? 'Слишком часто. Подожди немного.' : st === 409 ? 'У канала уже есть живой пост.' : st === 400 ? 'Текст не проходит или пустой.' : 'Не получилось опубликовать.')
          } finally {
            setBusy(false)
          }
        }}
      >
        Опубликовать
      </button>
    </BottomSheet>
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
