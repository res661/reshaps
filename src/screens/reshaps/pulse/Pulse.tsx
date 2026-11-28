/** Друзья и Эфир — два раздела, сплошной таб-бар. */
import { ChevronLeft, Flag, Heart, PenLine, Plus, Share, Sparkles, Star, Users } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { BottomSheet } from '../../../components/BottomSheet.tsx'
import { ApiError } from '../../../lib/api.ts'
import type { EtherChannel, EtherPost, EtherState } from '../../../lib/etherApi.ts'
import { etherApi } from '../../../lib/etherApi.ts'
import type { PulseFriend, PulseState } from '../../../lib/pulseApi.ts'
import { pulseApi } from '../../../lib/pulseApi.ts'
import {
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
import s from './pulse.module.css'

const STATUSES = [
  { kind: 'sleep', emoji: '😴', label: 'Сплю' },
  { kind: 'transit', emoji: '🚗', label: 'В пути' },
  { kind: 'study', emoji: '📚', label: 'Учёба' },
  { kind: 'free', emoji: '🌿', label: 'Свободен' },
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

function Avatar({
  name,
  letter,
  colors,
  photoUrl,
  size = 'md',
}: {
  name: string
  letter: string
  colors: [string, string]
  photoUrl?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const cls = `${s.avatar} ${size === 'lg' ? s.avLg : size === 'sm' ? s.avSm : ''}`
  if (photoUrl) return <img className={cls} src={photoUrl} alt={name} />
  return <span className={cls} style={{ background: `linear-gradient(145deg, ${colors[0]}, ${colors[1]})` }}>{letter}</span>
}

export function PulseApp({ nav }: { nav: Nav }) {
  const [tab, setTab] = useState<'friends' | 'ether'>('friends')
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
  const [meOpen, setMeOpen] = useState(false)
  const [rain, setRain] = useState<string[] | null>(null)
  const [tick, setTick] = useState(0)

  useMainButton({ text: '', visible: false, onClick: () => {} })
  useBackButton(view.name !== 'home' || compose || meOpen, () => {
    if (compose) setCompose(false)
    else if (meOpen) setMeOpen(false)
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
      <div className={s.page}>
        <div className={s.skelTitle} />
        <div className={s.skel} /><div className={s.skel} /><div className={s.skel} />
      </div>
    )
  }
  if (load === 'auth') {
    return (
      <div className={s.page}>
        <h1 className={s.title}>Друзья</h1>
        <p className={s.lead}>Открой приложение из Telegram — кнопка «Reshaps» в чате с ботом.</p>
      </div>
    )
  }
  if (load === 'err' && !data) {
    return (
      <div className={s.page}>
        <h1 className={s.title}>Друзья</h1>
        <p className={s.lead}>Не получилось загрузить. Открой снова.</p>
      </div>
    )
  }

  const friend = view.name === 'friend' ? data?.friends.find((f) => f.id === view.id) : undefined

  return (
    <div className={s.shell}>
      {view.name === 'friend' && friend && data ? (
        <FriendDetail
          me={data.me}
          friend={friend}
          tick={tick}
          onBack={() => setView({ name: 'home' })}
          onReload={reloadPulse}
        />
      ) : view.name === 'channels' ? (
        <ChannelScreen feed={feed} onBack={() => setView({ name: 'home' })} onReload={() => reloadEther()} />
      ) : tab === 'ether' ? (
        <EtherHome
          feed={feed}
          sort={sort}
          tick={tick}
          onSort={(v) => { setSort(v); void reloadEther(v) }}
          onCompose={() => setCompose(true)}
          onChannels={() => setView({ name: 'channels' })}
          onChange={setFeed}
        />
      ) : (
        <FriendsHome
          data={data}
          onPick={(f) => { hapticPress(); setView({ name: 'friend', id: f.id }) }}
          onAdd={() => setView({ name: 'add' })}
          onMe={() => setMeOpen(true)}
          onReload={reloadPulse}
        />
      )}

      {view.name === 'add' && data ? (
        <AddSheet invite={data.me.invite} onClose={() => setView({ name: 'home' })} />
      ) : null}
      {compose && feed ? (
        <ComposeSheet
          feed={feed}
          tick={tick}
          onClose={() => setCompose(false)}
          onPosted={(r) => { setFeed(r); setCompose(false) }}
        />
      ) : null}
      {meOpen && data ? (
        <MeSheet data={data} nav={nav} onClose={() => setMeOpen(false)} onReload={reloadPulse} />
      ) : null}

      {rain ? (
        <div className={s.rain} aria-hidden>
          {rain.concat(rain).map((e, i) => (
            <span key={i} className={s.drop} style={{ left: `${8 + (i * 13) % 84}%`, animationDelay: `${i * 0.07}s` }}>{e}</span>
          ))}
        </div>
      ) : null}

      {view.name === 'home' || view.name === 'add' ? (
        <nav className={s.tabBar}>
          <button type="button" className={`${s.tab} ${tab === 'friends' ? s.tabOn : ''}`} onClick={() => { hapticPress(); setTab('friends'); setView({ name: 'home' }) }}>
            <span className={s.tabIco}><Users size={22} strokeWidth={tab === 'friends' ? 2.3 : 1.9} /></span>
            Друзья
          </button>
          <button type="button" className={`${s.tab} ${tab === 'ether' ? s.tabOn : ''}`} onClick={() => { hapticPress(); setTab('ether'); setView({ name: 'home' }) }}>
            <span className={s.tabIco}><Sparkles size={22} strokeWidth={tab === 'ether' ? 2.3 : 1.9} /></span>
            Эфир
          </button>
        </nav>
      ) : null}
    </div>
  )
}

function FriendsHome({
  data,
  onPick,
  onAdd,
  onMe,
  onReload,
}: {
  data: PulseState | null
  onPick: (f: PulseFriend) => void
  onAdd: () => void
  onMe: () => void
  onReload: () => Promise<unknown>
}) {
  const friends = data?.friends ?? []
  const risk = data?.streaks.find((x) => x.state === 'risk')
  return (
    <div className={s.page}>
      <div className={s.top}>
        <div>
          <h1 className={s.title}>Друзья</h1>
          <p className={s.lead}>{friends.length ? `${friends.length} на орбите` : 'Твоя орбита'}</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {data?.me ? (
            <button type="button" className={s.iconBtn} aria-label="Это ты" onClick={onMe} style={{ padding: 0, overflow: 'hidden' }}>
              <Avatar {...data.me} size="sm" />
            </button>
          ) : null}
          <button type="button" className={s.iconBtn} aria-label="Добавить друзей" onClick={() => { hapticPress(); onAdd() }}>
            <Plus size={20} />
          </button>
        </div>
      </div>

      {risk ? (
        <div className={s.card}>
          <div className={s.name}>Орбита под угрозой</div>
          <p className={s.meta} style={{ whiteSpace: 'normal' }}>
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
                <span className={s.meta}>{f.username ? `@${f.username}` : f.status.emoji + ' ' + f.status.label}</span>
                {f.username ? <span className={s.meta}>{f.status.emoji} {f.status.label}</span> : null}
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
          <p>Пока никого нет. Пригласи друга ссылкой — вы окажетесь на одной орбите и получите короткие миссии дня.</p>
          <button type="button" className={s.cta} onClick={onAdd}>Добавить друзей</button>
        </div>
      )}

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
                  {on ? <span style={{ color: 'var(--accent)', fontWeight: 700 }}>✓</span> : null}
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
      <button type="button" className={s.back} onClick={onBack}><ChevronLeft size={20} /> Друзья</button>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, margin: '8px 0 18px' }}>
        <Avatar {...friend} size="lg" />
        <div>
          <h1 className={s.title} style={{ fontSize: 28 }}>{friend.crown ? '✦ ' : ''}{friend.name}</h1>
          <p className={s.lead}>{friend.username ? `@${friend.username}` : ''}{friend.username ? ' · ' : ''}{friend.status.emoji} {friend.status.label}</p>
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
      <p className={s.hint}>Друзья в Reshaps — это те, кто открыл твою ссылку. Отправь её в чат Telegram.</p>
      <button
        type="button"
        className={s.cta}
        onClick={() => {
          hapticPress()
          inviteFriend(invite, 'Открой Reshaps — будем на одной орбите')
        }}
      >
        <Share size={18} style={{ marginRight: 6, verticalAlign: 'middle' }} />
        Пригласить в Telegram
      </button>
    </BottomSheet>
  )
}

function MeSheet({ data, nav, onClose, onReload }: { data: PulseState; nav: Nav; onClose: () => void; onReload: () => Promise<unknown> }) {
  return (
    <BottomSheet open title={data.me.name} onClose={onClose}>
      <p className={s.hint}>{data.me.crown ? 'Сегодня у тебя первый свет — ты открыл круг раньше всех.' : 'Твой статус виден друзьям.'}</p>
      <div className={s.statuses}>
        {STATUSES.map((st) => (
          <button
            key={st.kind}
            type="button"
            className={`${s.status} ${data.me.status.kind === st.kind ? s.statusOn : ''}`}
            onClick={async () => {
              hapticPress()
              await pulseApi('/api/pulse/status', { kind: st.kind, emoji: st.emoji })
              await onReload()
            }}
          >
            {st.emoji} {st.label}
          </button>
        ))}
      </div>
      <button type="button" className={s.ghostBtn} onClick={() => { onClose(); nav.push({ name: 'privacy' }) }}>Приватность</button>
    </BottomSheet>
  )
}

function EtherHome({
  feed,
  sort,
  tick,
  onSort,
  onCompose,
  onChannels,
  onChange,
}: {
  feed: EtherState | null
  sort: 'hot' | 'new'
  tick: number
  onSort: (v: 'hot' | 'new') => void
  onCompose: () => void
  onChannels: () => void
  onChange: (s: EtherState) => void
}) {
  void tick
  const posts = feed?.posts ?? []
  return (
    <div className={s.page}>
      <div className={s.top}>
        <div>
          <h1 className={s.title}>Эфир</h1>
          <p className={s.lead}>Посты живут недолго, потом исчезают навсегда</p>
        </div>
      </div>
      <div className={s.chips}>
        <button type="button" className={`${s.chip} ${sort === 'hot' ? s.chipOn : ''}`} onClick={() => onSort('hot')}>Горячее</button>
        <button type="button" className={`${s.chip} ${sort === 'new' ? s.chipOn : ''}`} onClick={() => onSort('new')}>Новое</button>
        <button type="button" className={s.chip} onClick={onChannels}>Каналы</button>
      </div>
      {!feed ? (
        <><div className={s.skel} /><div className={s.skel} /><div className={s.skel} /></>
      ) : posts.length ? (
        posts.map((p) => <PostCard key={p.id} post={p} starsPerHour={feed.starsPerHour} amounts={feed.tipAmounts} onChange={onChange} sort={sort} />)
      ) : (
        <div className={`${s.card} ${s.empty}`}>
          <p>Пока тихо. Напиши первый пост — на час или на сутки. Когда время выйдет, он исчезнет навсегда.</p>
          <button type="button" className={s.cta} onClick={onCompose}>Написать в эфир</button>
        </div>
      )}
      {feed ? (
        <button type="button" className={s.fab} onClick={() => { hapticPress(); onCompose() }}>
          <PenLine size={18} /> Написать
        </button>
      ) : null}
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
  const left = Math.max(0, post.expiresAt - Date.now())
  const life = post.life
  const fade = Math.max(0.42, Math.min(1, 0.4 + life * 0.7))
  return (
    <>
      <article className={s.post} style={{ opacity: fade }}>
        <div className={s.postHead}>
          <Avatar name={post.author.title} letter={post.author.letter} colors={post.author.colors} photoUrl={post.author.photoUrl} size="sm" />
          <span className={s.body}>
            <span className={s.name}>{post.author.title}{post.author.mine ? ' · ты' : ''}</span>
            <span className={s.meta}>{post.author.kind === 'channel' ? (post.author.username ? `@${post.author.username}` : 'канал') : post.author.kind === 'anon' ? 'анонимно' : post.author.username ? `@${post.author.username}` : 'в эфире'}</span>
          </span>
        </div>
        <p className={s.postText}>{post.text}</p>
        <div className={s.life}><i style={{ width: `${Math.round(Math.max(2, life * 100))}%` }} /></div>
        <div className={s.postFoot}>
          <button
            type="button"
            className={`${s.act} ${post.liked ? s.actOn : ''}`}
            onClick={async () => {
              hapticPress()
              onChange(await etherApi<EtherState>('/api/ether/like', { id: post.id, sort }))
            }}
          >
            <Heart size={15} fill={post.liked ? 'currentColor' : 'none'} /> {post.likes || ''}
          </button>
          <button type="button" className={s.act} onClick={() => { hapticPress(); setTip(true) }}>
            <Star size={15} /> {post.stars ? `${post.stars}⭐` : 'Звёзды'}
          </button>
          {!post.author.mine && !post.reported ? (
            <button
              type="button"
              className={s.act}
              aria-label="Пожаловаться"
              onClick={async () => {
                hapticPress()
                onChange(await etherApi<EtherState>('/api/ether/report', { id: post.id, sort }))
              }}
            >
              <Flag size={15} />
            </button>
          ) : null}
          <span className={`${s.timer} ${left < 15 * 60_000 ? s.timerLow : ''}`}>{leftLabel(left)}</span>
        </div>
      </article>
      {tip ? (
        <BottomSheet open title="Поддержать пост" onClose={() => setTip(false)}>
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
    </>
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
  void tick
  const ch = feed.channels.find((c) => c.id === channel)
  const blocked = Boolean(ch?.active)
  const left = ch?.active ? Math.max(0, ch.active.expiresAt - Date.now()) : 0

  return (
    <BottomSheet open title="Новый пост" onClose={onClose}>
      <textarea className={s.area} maxLength={500} placeholder="Что слышно в эфире?" value={text} onChange={(e) => setText(e.target.value)} />
      <div className={s.meta} style={{ margin: '8px 0 14px', textAlign: 'right' }}>{text.length}/500</div>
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
            <span className={s.meta}>Имя скроем, пост всё равно исчезнет вовремя</span>
          </span>
          <button type="button" className={`${s.toggle} ${anon ? s.toggleOn : ''}`} aria-label="Анонимно" onClick={() => setAnon((v) => !v)} />
        </div>
      ) : null}
      {err ? <p className={s.hint} style={{ color: 'var(--danger)' }}>{err}</p> : null}
      <p className={s.hint}>Когда время выйдет, пост удалится навсегда. Звёзды могут продлить жизнь (+1 ч за {feed.starsPerHour}⭐).</p>
      <button
        type="button"
        className={s.cta}
        disabled={busy || !text.trim() || blocked}
        onClick={async () => {
          setBusy(true)
          setErr('')
          try {
            const r = await etherApi<EtherState>('/api/ether/post', { text, hours, anon, channelId: channel ?? undefined, sort: feed.sort })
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
      <button type="button" className={s.back} onClick={onBack}><ChevronLeft size={20} /> Эфир</button>
      <h1 className={s.title}>Каналы</h1>
      <p className={s.lead}>Подключи канал, в котором ты админ. В эфире — один живой пост за раз.</p>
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
            <div key={c.id} className={s.friend}>
              <Avatar name={c.title} letter={c.letter} colors={c.colors} />
              <span className={s.body}>
                <span className={s.name}>{c.title}</span>
                <span className={s.meta}>
                  {c.username ? `@${c.username} · ` : ''}
                  {c.active ? `в эфире ещё ${leftLabel(Math.max(0, c.active.expiresAt - Date.now()))}` : 'можно публиковать'}
                </span>
              </span>
            </div>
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
