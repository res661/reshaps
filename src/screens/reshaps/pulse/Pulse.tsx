/** Пульс — главный экран: комната друзей, огоньки, опрос, пинги. Свайп каналов скрыт. */
import { ChevronRight, Flame, Radio, Share, Shield, UserRound } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { BottomSheet } from '../../../components/BottomSheet.tsx'
import { ApiError } from '../../../lib/api.ts'
import type { PulseFriend, PulseState, PulseStreak } from '../../../lib/pulseApi.ts'
import { pulseApi } from '../../../lib/pulseApi.ts'
import {
  getTelegram,
  hapticNotification,
  hapticPress,
  hapticSuccess,
  openStarsInvoice,
  requestPulseGeo,
  shareLink,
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

const PINGS = [
  { kind: 'sticker' as const, emoji: '✨', label: 'Стикеры' },
  { kind: 'poke' as const, emoji: '👉', label: 'Толкнуть' },
  { kind: 'pat' as const, emoji: '🫶', label: 'Погладить' },
]

function rainFor(kind: string): string[] {
  if (kind === 'pat') return ['🫶', '🤍', '✨', '🫶', '💫']
  if (kind === 'poke') return ['👉', '💥', '✨', '⚡', '💫']
  return ['✨', '🔥', '💛', '🌟', '😄', '✨']
}

export function PulseApp({ nav }: { nav: Nav }) {
  const [tab, setTab] = useState<'pulse' | 'more'>('pulse')
  const [data, setData] = useState<PulseState | null>(null)
  const [load, setLoad] = useState<'ok' | 'wait' | 'auth' | 'err'>('wait')
  const [pick, setPick] = useState<PulseFriend | null>(null)
  const [rain, setRain] = useState<string[] | null>(null)
  const [tick, setTick] = useState(0)
  const [busy, setBusy] = useState(false)

  useMainButton({ text: '', visible: false, onClick: () => {} })

  const reload = useCallback(async (open = false) => {
    try {
      const r = open
        ? await pulseApi<PulseState>('/api/pulse/open', {})
        : await pulseApi<PulseState>('/api/pulse')
      setData(r)
      setLoad('ok')
      const pending = r.justOpened?.pings?.length ? r.justOpened.pings : r.pendingPings
      if (open && pending?.length) {
        hapticNotification('success')
        setRain(rainFor(pending[0].kind))
        window.setTimeout(() => setRain(null), 1400)
      }
    } catch (e) {
      setLoad(e instanceof ApiError && e.status === 401 ? 'auth' : 'err')
    }
  }, [])

  useEffect(() => {
    void reload(true)
    const start = getTelegram()?.initDataUnsafe?.start_param ?? new URLSearchParams(window.location.search).get('startapp') ?? ''
    if (start.startsWith('inv_')) {
      void pulseApi('/api/pulse/invite', { code: start }).then(() => reload()).catch(() => {})
    }
  }, [reload])

  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 1000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    if (!data?.me.locOptIn || data.me.ghost) return
    let stop = false
    const push = async () => {
      const geo = await requestPulseGeo()
      if (stop || !geo) return
      const r = await pulseApi<PulseState>('/api/pulse/geo', { lat: geo.lat, lon: geo.lon, acc: geo.acc, speed: geo.speed, optIn: true })
      setData(r)
    }
    void push()
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') void push() }, 45_000)
    return () => { stop = true; window.clearInterval(id) }
  }, [data?.me.locOptIn, data?.me.ghost])

  if (load === 'wait' && !data) {
    return (
      <div className={s.page}>
        <h1 className={s.title}>Пульс</h1>
        <p className={s.lead}>Собираю круг…</p>
      </div>
    )
  }
  if (load === 'auth') {
    return (
      <div className={s.page}>
        <h1 className={s.title}>Пульс</h1>
        <p className={s.lead}>Открой приложение из Telegram — кнопка «Reshaps» в чате с ботом.</p>
      </div>
    )
  }
  if (load === 'err' && !data) {
    return (
      <div className={s.page}>
        <h1 className={s.title}>Пульс</h1>
        <p className={s.lead}>Не получилось загрузить круг. Потяни вниз или открой снова.</p>
      </div>
    )
  }

  return (
    <div className={s.shell}>
      {tab === 'pulse' ? (
        <PulseHome data={data} tick={tick} onPick={setPick} onReload={reload} onInvite={() => void shareInvite(data?.me.invite)} />
      ) : (
        <MoreScreen data={data} nav={nav} onReload={reload} busy={busy} setBusy={setBusy} />
      )}
      {pick && data ? (
        <FriendSheet
          friend={pick}
          streak={data.streaks.find((x) => x.kind === 'pair' && x.members.some((m) => m.id === pick.id))}
          onClose={() => setPick(null)}
          onPing={async (kind) => {
            hapticPress()
            const r = await pulseApi<PulseState>('/api/pulse/ping', { to: pick.id, kind })
            setData(r)
            hapticSuccess()
          }}
          onShield={async () => {
            const st = data.streaks.find((x) => x.kind === 'pair' && x.members.some((m) => m.id === pick.id))
            if (!st) return
            const inv = await pulseApi<{ url: string }>('/api/pulse/shield', { streakId: st.id })
            const status = await openStarsInvoice(inv.url)
            if (status === 'paid') { hapticSuccess(); await reload() }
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
      <nav className={s.tabBar}>
        <button type="button" className={`${s.tab} ${tab === 'pulse' ? s.tabOn : ''}`} onClick={() => { hapticPress(); setTab('pulse') }}>
          <Radio size={22} strokeWidth={tab === 'pulse' ? 2.3 : 1.9} />
          Пульс
        </button>
        <button type="button" className={`${s.tab} ${tab === 'more' ? s.tabOn : ''}`} onClick={() => { hapticPress(); setTab('more') }}>
          <UserRound size={22} strokeWidth={tab === 'more' ? 2.3 : 1.9} />
          Профиль
        </button>
      </nav>
    </div>
  )
}

function shareInvite(url?: string) {
  if (!url) return
  hapticPress()
  void shareLink(url, 'Открой Пульс — будем на связи')
}

function PulseHome({
  data,
  tick,
  onPick,
  onReload,
  onInvite,
}: {
  data: PulseState | null
  tick: number
  onPick: (f: PulseFriend) => void
  onReload: () => Promise<void>
  onInvite: () => void
}) {
  const risk = data?.streaks.find((x) => x.state === 'risk')
  const meeting = data?.meetings[0]
  return (
    <div className={s.page}>
      <div className={s.top}>
        <div>
          <h1 className={s.title}>Пульс</h1>
          <p className={s.lead}>{data?.friends.length ? `${data.friends.length} в круге` : 'Твой круг друзей'}</p>
        </div>
        <button type="button" className={s.iconBtn} aria-label="Пригласить" onClick={onInvite}>
          <Share size={18} />
        </button>
      </div>

      <Room data={data} onPick={onPick} />

      {!data?.friends.length ? (
        <div className={s.card} style={{ textAlign: 'center', padding: '18px 16px 14px' }}>
          <div className={s.rowTitle}>Пока тихо</div>
          <p className={s.hint} style={{ padding: '6px 8px 10px' }}>Пригласи друга — здесь появится ваш круг, статусы и огонёк.</p>
          <button type="button" className={s.cta} onClick={onInvite}>Пригласить друга</button>
        </div>
      ) : null}

      {meeting ? (
        <div className={s.card}>
          <div className={s.rowTitle}>Встреча засчитана</div>
          <span className={s.rowSub}>С {meeting.name}. Этот день огонька идёт как ×2.</span>
        </div>
      ) : null}

      {risk ? <StreakCard st={risk} tick={tick} onShield={async () => {
        const inv = await pulseApi<{ url: string }>('/api/pulse/shield', { streakId: risk.id })
        const status = await openStarsInvoice(inv.url)
        if (status === 'paid') { hapticSuccess(); await onReload() }
      }} /> : null}

      {data && data.streaks.some((x) => x.state === 'active' && x.days > 0) && !risk ? (
        <>
          <div className={s.section}>Огоньки</div>
          <div className={s.list}>
            {data.streaks.filter((x) => x.days > 0).slice(0, 4).map((st) => (
              <div key={st.id} className={s.row}>
                <span className={s.fire}>{st.state === 'burned' ? '💨' : '🔥'}</span>
                <span className={s.rowText}>
                  <span className={s.rowTitle}>{st.kind === 'group' ? 'Общий круг' : st.members.filter((m) => m.name !== 'Ты').map((m) => m.name).join(', ') || 'Пара'}</span>
                  <span className={s.rowSub}>{st.days} дн.{st.boosted ? ' · сегодня ×2' : ''}{st.milestone ? ` · ${st.milestone} дн.` : ''}</span>
                </span>
              </div>
            ))}
          </div>
        </>
      ) : null}

      {data?.friends.length ? <PollBlock data={data} onReload={onReload} /> : null}
    </div>
  )
}

function Room({ data, onPick }: { data: PulseState | null; onPick: (f: PulseFriend) => void }) {
  const withMe = (data?.friends ?? []).filter((f) => f.together)
  const layout = useMemo(() => {
    const friends = (data?.friends ?? []).filter((f) => !f.together)
    const n = friends.length
    return friends.map((f, i) => {
      // двое вокруг широкого «вместе» в центре — слева и справа, не сверху/снизу
      const angle = n === 2 ? (i === 0 ? Math.PI : 0) : -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(n, 1)
      const r = n === 2 ? 36 : 34
      return { friend: f, left: 50 + Math.cos(angle) * r, top: 50 + Math.sin(angle) * r * (n === 2 ? 1 : 0.82) }
    })
  }, [data?.friends])

  const me = data?.me
  return (
    <div className={s.room}>
      <span className={s.ring} style={{ width: '78%', height: '78%' }} />
      <span className={s.ring} style={{ width: '48%', height: '48%' }} />
      {me && withMe.length ? (
        <button
          type="button"
          className={`${s.person} ${s.me} ${s.together}`}
          style={{ left: '50%', top: '54%' }}
          aria-label={`Ты и ${withMe.map((f) => f.name).join(', ')}`}
          onClick={() => { hapticPress(); onPick(withMe[0]) }}
        >
          {me.crown ? <span className={s.crown}>👑</span> : null}
          <span style={{ display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
            <span className={s.avatar} style={{ background: `linear-gradient(145deg, ${me.colors[0]}, ${me.colors[1]})`, width: 70, height: 70, fontSize: 26, marginRight: -16, zIndex: 1, boxShadow: '0 0 0 3px var(--bg), 0 10px 28px rgba(0,0,0,0.3)' }}>
              {me.letter}
            </span>
            {withMe.slice(0, 2).map((f, i) => (
              <span key={f.id} className={s.avatar} style={{ background: `linear-gradient(145deg, ${f.colors[0]}, ${f.colors[1]})`, width: 70, height: 70, fontSize: 26, marginLeft: i ? -16 : 0, zIndex: 2 + i, boxShadow: '0 0 0 3px #30d158, 0 10px 28px rgba(0,0,0,0.3)' }}>
                {f.letter}
                <span className={s.badge}>{f.status.emoji}</span>
              </span>
            ))}
          </span>
          <span className={s.togetherTag}>вместе</span>
          <span className={s.name}>Ты и {withMe[0].name}</span>
        </button>
      ) : me ? (
        <button type="button" className={`${s.person} ${s.me}`} style={{ left: '50%', top: '54%' }} aria-label={me.name}>
          {me.crown ? <span className={s.crown}>👑</span> : null}
          <span className={s.avatar} style={{ background: `linear-gradient(145deg, ${me.colors[0]}, ${me.colors[1]})` }}>
            {me.letter}
            <span className={s.badge}>{me.status.emoji}</span>
          </span>
          <span className={s.name}>Ты</span>
        </button>
      ) : null}
      {!data?.friends.length ? (
        [0, 1, 2].map((i) => {
          const angle = -Math.PI / 2 + ((i + 0.5) * 2 * Math.PI) / 3
          return (
            <span
              key={i}
              className={s.person}
              style={{ left: `${50 + Math.cos(angle) * 34}%`, top: `${50 + Math.sin(angle) * 28}%` }}
            >
              <span className={s.ghostAv} />
            </span>
          )
        })
      ) : (
        layout.map((node) => {
          const f = node.friend
          return (
            <button key={f.id} type="button" className={s.person} style={{ left: `${node.left}%`, top: `${node.top}%` }} onClick={() => { hapticPress(); onPick(f) }}>
              {f.crown ? <span className={s.crown}>👑</span> : null}
              <span className={s.avatar} style={{ background: `linear-gradient(145deg, ${f.colors[0]}, ${f.colors[1]})` }}>
                {f.letter}
                <span className={s.badge}>{f.status.emoji}</span>
              </span>
              <span className={s.name}>{f.name}</span>
            </button>
          )
        })
      )}
    </div>
  )
}

function StreakCard({ st, tick, onShield }: { st: PulseStreak; tick: number; onShield: () => Promise<void> }) {
  const left = st.riskUntil ? Math.max(0, st.riskUntil - Date.now()) : 0
  void tick
  const h = Math.floor(left / 3600_000)
  const m = Math.floor((left % 3600_000) / 60_000)
  const names = st.members.filter((x) => x.name !== 'Ты').map((x) => x.name).join(', ')
  return (
    <div className={s.card}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <span className={s.fire}>🔥</span>
        <span className={s.rowText}>
          <span className={s.rowTitle}>Огонёк под угрозой</span>
          <span className={s.rowSub}>{names || 'круг'} · {st.days} дн.</span>
        </span>
        <span className={s.countdown}>{h}:{String(m).padStart(2, '0')}</span>
      </div>
      <button type="button" className={s.cta} onClick={() => void onShield()}>
        <Shield size={18} style={{ marginRight: 6, verticalAlign: 'middle' }} /> Щит восстановления · 50⭐
      </button>
    </div>
  )
}

function PollBlock({ data, onReload }: { data: PulseState; onReload: () => Promise<void> }) {
  return (
    <>
      <div className={s.section}>Вопрос дня</div>
      <div className={s.card}>
        <div className={s.rowTitle}>{data.poll.question}</div>
        <p className={s.hint} style={{ padding: '8px 0 4px' }}>Один голос в день. Человека, которого выберешь, мы тихо уведомим.</p>
        <div className={s.list} style={{ background: 'transparent' }}>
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
                <span className={s.avatar} style={{ width: 40, height: 40, fontSize: 16, background: `linear-gradient(145deg, ${f.colors[0]}, ${f.colors[1]})` }}>{f.letter}</span>
                <span className={s.rowText}>
                  <span className={s.rowTitle}>{f.name}</span>
                  {n ? <span className={s.rowSub}>{n} гол.</span> : null}
                </span>
                {on ? <span style={{ color: 'var(--accent)', fontWeight: 700 }}>✓</span> : null}
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}

function FriendSheet({
  friend,
  streak,
  onClose,
  onPing,
  onShield,
}: {
  friend: PulseFriend
  streak?: PulseStreak
  onClose: () => void
  onPing: (kind: 'sticker' | 'poke' | 'pat') => Promise<void>
  onShield: () => Promise<void>
}) {
  return (
    <BottomSheet open title={friend.name} onClose={onClose}>
      <p className={s.hint}>{friend.status.emoji} {friend.status.label}{friend.distance ? ` · ${friend.distance}` : ''}{friend.crown ? ' · корона утра' : ''}{friend.together ? ' · вместе' : ''}</p>
      {streak ? (
        <div className={s.card}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Flame size={20} color={streak.state === 'risk' ? '#ff9f0a' : '#ff9f0a'} />
            <span className={s.days}>{streak.days}</span>
            <span className={s.rowSub}>дн. вместе{streak.boosted ? ' · сегодня ×2' : ''}</span>
          </div>
          {streak.state === 'risk' ? (
            <button type="button" className={s.cta} onClick={() => void onShield()}>Щит восстановления · 50⭐</button>
          ) : null}
        </div>
      ) : null}
      <div className={s.pings}>
        {PINGS.map((p) => (
          <button key={p.kind} type="button" className={s.ping} onClick={() => void onPing(p.kind)}>
            <span>{p.emoji}</span>
            {p.label}
          </button>
        ))}
      </div>
    </BottomSheet>
  )
}

function MoreScreen({
  data,
  nav,
  onReload,
  busy,
  setBusy,
}: {
  data: PulseState | null
  nav: Nav
  onReload: () => Promise<void>
  busy: boolean
  setBusy: (v: boolean) => void
}) {
  if (!data) return <div className={s.page}><h1 className={s.title}>Профиль</h1></div>
  const set = async (path: string, body: unknown) => {
    setBusy(true)
    try {
      await pulseApi(path, body)
      await onReload()
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={s.page}>
      <h1 className={s.title}>{data.me.name}</h1>
      <p className={s.lead}>{data.me.crown ? 'Сегодня у тебя корона утра.' : 'Один профиль на весь круг.'}</p>

      <div className={s.section}>Сейчас</div>
      <div className={s.statuses}>
        {STATUSES.map((st) => (
          <button
            key={st.kind}
            type="button"
            className={`${s.status} ${data.me.status.kind === st.kind && !data.me.status.auto ? s.statusOn : ''}`}
            onClick={() => void set('/api/pulse/status', { kind: st.kind, emoji: st.emoji })}
          >
            {st.emoji} {st.label}
          </button>
        ))}
      </div>

      <div className={s.list}>
        <div className={s.switchRow}>
          <span className={s.rowText}>
            <span className={s.rowTitle}>Радар</span>
            <span className={s.rowSub}>Только последняя точка, без истории</span>
          </span>
          <button type="button" className={`${s.toggle} ${data.me.locOptIn && !data.me.ghost ? s.toggleOn : ''}`} aria-label="Радар" disabled={busy} onClick={() => {
            const on = !(data.me.locOptIn && !data.me.ghost)
            void (async () => {
              if (on && data.me.ghost) await set('/api/pulse/ghost', { on: false })
              await set('/api/pulse/geo', { optIn: on })
            })()
          }} />
        </div>
        <div className={s.switchRow}>
          <span className={s.rowText}>
            <span className={s.rowTitle}>Режим призрака</span>
            <span className={s.rowSub}>Скрыть точку с радара сразу</span>
          </span>
          <button type="button" className={`${s.toggle} ${data.me.ghost ? s.toggleOn : ''}`} aria-label="Призрак" disabled={busy} onClick={() => void set('/api/pulse/ghost', { on: !data.me.ghost })} />
        </div>
      </div>
      <p className={s.hint}>Для фона можно прислать боту живую геолокацию Telegram. Зарядку телефона Mini App не видит — авто-статусы по активности и скорости.</p>

      <div className={s.section}>Круг</div>
      <div className={s.list}>
        <button type="button" className={s.row} onClick={() => void shareInvite(data.me.invite)}>
          <Share size={18} />
          <span className={s.rowText}>
            <span className={s.rowTitle}>Пригласить друга</span>
            <span className={s.rowSub}>Ссылка откроет Пульс и добавит вас друг к другу</span>
          </span>
          <ChevronRight size={18} className={s.chev} />
        </button>
      </div>

      <div className={s.section}>Ещё</div>
      <div className={s.list}>
        <div className={s.row}>
          <span className={s.rowText}>
            <span className={s.rowTitle}>Оформление</span>
            <span className={s.rowSub}>Рамки и темы — скоро, за Stars</span>
          </span>
        </div>
        <button type="button" className={s.row} onClick={() => nav.push({ name: 'privacy' })}>
          <span className={s.rowText}>
            <span className={s.rowTitle}>Приватность</span>
            <span className={s.rowSub}>Что хранит Reshaps и удаление данных</span>
          </span>
          <ChevronRight size={18} className={s.chev} />
        </button>
      </div>
    </div>
  )
}
