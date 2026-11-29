/**
 * Общий огонёк в Mini App: отдельный слой поверх приложения со своим маршрутом и TG BackButton.
 * Существующие экраны не меняются — сюда ведут пункт в профиле, ссылка-приглашение и кнопка из чата.
 */
import { Bell, BellOff, Gift, Leaf, Link2, MessageCircle, Moon, Send, Sparkles, Zap } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { getTelegram, hapticImpact, hapticNotification, hapticSelect, useBackButton } from '../../lib/telegram.ts'
import { shareViaBot } from '../../lib/shareViaBot.ts'
import { FlameApiError, flameApi, idemKey, onOpenFlame, type FlameResp, type FlameRoute, type FlameView, type InviteInfo, type Mood } from './api.ts'
import { MILESTONES, VISUAL_LABEL, daysWord } from './art.ts'
import { FlameArt } from './FlameArt.tsx'
import s from './flame.module.css'

function initialRoute(): FlameRoute | null {
  const q = new URLSearchParams(window.location.search)
  const start = getTelegram()?.initDataUnsafe?.start_param ?? q.get('startapp') ?? ''
  const id = q.get('flameid')
  if (id && /^\w{4,16}$/.test(id)) return { name: 'flame', id }
  const code = q.get('flame') ?? (start.startsWith('f_') ? start.slice(2) : '')
  if (code === 'new' || code === 'list') return { name: 'list' }
  if (/^\w{4,16}$/.test(code)) return { name: 'join', code }
  return null
}

export function FlameHost() {
  const [stack, setStack] = useState<FlameRoute[]>(() => {
    const r = initialRoute()
    return r ? [r] : []
  })
  useEffect(() => onOpenFlame((r) => setStack([r])), [])
  const top = stack[stack.length - 1]
  const back = useCallback(() => setStack((st) => st.slice(0, -1)), [])
  const go = useCallback((r: FlameRoute, replace = false) => setStack((st) => (replace ? [...st.slice(0, -1), r] : [...st, r])), [])
  useBackButton(Boolean(top), back)
  useEffect(() => {
    if (!top) return
    const html = document.documentElement
    const prev = html.style.overflow
    html.style.overflow = 'hidden'
    return () => {
      html.style.overflow = prev
    }
  }, [top])
  if (!top) return null
  return (
    <div className={s.layer} data-testid="flame-layer">
      {top.name === 'list' ? <FlameList go={go} /> : top.name === 'join' ? <JoinScreen code={top.code} go={go} /> : <FlamePage id={top.id} key={top.id} go={go} />}
    </div>
  )
}

type Go = (r: FlameRoute, replace?: boolean) => void

function errText(e: unknown) {
  const code = e instanceof FlameApiError ? e.code : ''
  return (
    ({
      full: 'У этого огонька уже двое участников',
      self_join: 'Это твоё приглашение — отправь его другу',
      invite_gone: 'Приглашение больше не действует',
      not_active: 'Огонёк ещё ждёт второго',
      forbidden: 'Это не твой огонёк',
      too_many_pending: 'Сначала дождись, пока примут прошлые приглашения',
      unauthorized: 'Открой огонёк из Telegram',
    } as Record<string, string>)[code] ?? 'Нет связи. Попробуй ещё раз'
  )
}

// ---------- список / создание ----------

function FlameList({ go }: { go: Go }) {
  const [flames, setFlames] = useState<FlameView[] | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    flameApi<{ flames: FlameView[] }>('list')
      .then((r) => {
        setFlames(r.flames)
        if (r.flames.length === 1) go({ name: 'flame', id: r.flames[0]!.id }, true)
      })
      .catch((e) => setErr(errText(e)))
  }, [go])
  const create = async () => {
    setBusy(true)
    hapticImpact('medium')
    try {
      const r = await flameApi<FlameResp>('create', {})
      go({ name: 'flame', id: r.flame.id }, true)
    } catch (e) {
      setErr(errText(e))
      setBusy(false)
    }
  }
  if (!flames && !err) return <div className={s.center}><FlameArt visual="wait" tier={0} mood="calm" size={160} /></div>
  if (!flames?.length)
    return (
      <div className={s.page} data-testid="flame-intro">
        <div className={s.hero}><FlameArt visual="wait" tier={0} mood="calm" size={250} /></div>
        <h1 className={s.title}>Общий огонёк</h1>
        <p className={s.lead}>Одна живая искра на двоих. Она разгорается, когда вы оба заглядываете к ней — хоть на секунду в день.</p>
        <ul className={s.points}>
          <li><span className={s.dot} />Один тап в день от каждого</li>
          <li><span className={s.dot} />Искры, тепло и совместные прикосновения</li>
          <li><span className={s.dot} />С каждым этапом огонёк меняется</li>
        </ul>
        {err ? <p className={s.err}>{err}</p> : null}
        <button type="button" className={s.cta} disabled={busy} onClick={() => void create()} data-testid="flame-create">Создать огонёк</button>
      </div>
    )
  return (
    <div className={s.page} data-testid="flame-list">
      <h1 className={s.title}>Огоньки</h1>
      <div className={s.list}>
        {flames.map((f) => (
          <button key={f.id} type="button" className={s.listItem} onClick={() => go({ name: 'flame', id: f.id })}>
            <FlameArt visual={f.status === 'pending' ? 'wait' : f.visual} tier={f.tier} mood={f.mood} size={56} />
            <span className={s.listBody}>
              <b>{f.partner ? `Ты и ${f.partner.name}` : 'Ждёт второго'}</b>
              <small>{f.status === 'pending' ? 'Приглашение отправлено' : f.streak ? `${f.streak} ${daysWord(f.streak)} вместе` : VISUAL_LABEL[f.visual]}</small>
            </span>
          </button>
        ))}
      </div>
      <button type="button" className={s.ghost} disabled={busy} onClick={() => void create()}>Создать ещё один</button>
      {err ? <p className={s.err}>{err}</p> : null}
    </div>
  )
}

// ---------- приглашение ----------

function JoinScreen({ code, go }: { code: string; go: Go }) {
  const [info, setInfo] = useState<InviteInfo | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    flameApi<InviteInfo>(`invite?code=${encodeURIComponent(code)}`)
      .then((r) => {
        if ((r.state === 'member' || r.state === 'self') && r.flameId) go({ name: 'flame', id: r.flameId }, true)
        else setInfo(r)
      })
      .catch((e) => setErr(errText(e)))
  }, [code, go])
  const join = async () => {
    setBusy(true)
    hapticImpact('medium')
    try {
      const r = await flameApi<FlameResp>('join', { code })
      hapticNotification('success')
      go({ name: 'flame', id: r.flame.id }, true)
    } catch (e) {
      setErr(errText(e))
      setBusy(false)
    }
  }
  const open = info?.state === 'open'
  return (
    <div className={s.page} data-testid="flame-join">
      <div className={s.hero}><FlameArt visual={open ? 'small' : 'wait'} tier={0} mood="playful" size={240} /></div>
      {!info && !err ? null : open ? (
        <>
          <p className={s.kicker}>Приглашение</p>
          <h1 className={s.title}>{info!.inviter} зовёт тебя разжечь общий огонёк</h1>
          <p className={s.lead}>Он будет принадлежать вам двоим и расти от ваших маленьких действий. Только двое — больше никого.</p>
          {err ? <p className={s.err}>{err}</p> : null}
          <button type="button" className={s.cta} disabled={busy} onClick={() => void join()} data-testid="flame-join-confirm">Присоединиться</button>
          <button type="button" className={s.ghost} onClick={() => go({ name: 'list' }, true)}>Не сейчас</button>
        </>
      ) : (
        <>
          <h1 className={s.title}>{info?.state === 'full' ? 'Этот огонёк уже на двоих' : 'Приглашение не действует'}</h1>
          <p className={s.lead}>{err || 'Попроси новую ссылку или создай свой огонёк.'}</p>
          <button type="button" className={s.cta} onClick={() => go({ name: 'list' }, true)}>Мои огоньки</button>
        </>
      )}
    </div>
  )
}

// ---------- сам огонёк ----------

const MOODS: Array<{ id: Mood; label: string; Icon: typeof Leaf }> = [
  { id: 'calm', label: 'Спокойный', Icon: Leaf },
  { id: 'active', label: 'Активный', Icon: Zap },
  { id: 'playful', label: 'Игривый', Icon: Sparkles },
  { id: 'sleepy', label: 'Сонный', Icon: Moon },
]

const EVENT_TEXT: Record<string, (e: FlameView['history'][number], me: string, partner: string) => string> = {
  born: (e, me, p) => `${e.who === 'me' ? me : p} зажёг(ла) искру`,
  joined: (e, me, p) => `${e.who === 'me' ? me : p} присоединил(ась) — огонёк стал общим`,
  support: (e, me, p) => `${e.who === 'me' ? me : p} поддержал(а) огонёк`,
  joint: (e) => `Оба поддержали — ${e.n} ${daysWord(e.n ?? 0)} подряд`,
  first_joint: () => 'Первый совместный день',
  milestone: (e) => `Этап «${e.n} ${daysWord(e.n ?? 0)} вместе» — огонёк изменился`,
  level: (e) => `Уровень ${e.n}`,
  spark: (e, me, p) => `${e.who === 'me' ? me : p} подбросил(а) ${e.count && e.count > 1 ? `${e.count} искр` : 'искру'}`,
  warmth: (e, me, p) => `${e.who === 'me' ? me : p} передал(а) тепло`,
  touch: () => 'Совместное прикосновение — вспышка',
  weak: () => 'Огонёк ослаб: день без вас двоих',
  revived: () => 'Огонёк снова разгорелся',
  mood: (e, me, p) => `${e.who === 'me' ? me : p}: настроение «${MOODS.find((m) => m.id === e.mood)?.label.toLowerCase() ?? ''}»`,
}

function when(ts: number, now: number) {
  const d = Math.floor((now - ts) / 60_000)
  if (d < 1) return 'сейчас'
  if (d < 60) return `${d} мин`
  const h = Math.floor(d / 60)
  if (h < 24) return `${h} ч`
  return new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
}

function FlamePage({ id, go }: { id: string; go: Go }) {
  const [v, setV] = useState<FlameView | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [fx, setFx] = useState({ spark: 0, burst: 0, grow: 0 })
  const prev = useRef<FlameView | null>(null)
  const busy = useRef(false)

  const apply = useCallback((r: FlameResp) => {
    const p = prev.current
    const f = r.flame
    if (p && f.rev >= p.rev) {
      setFx((x) => ({
        spark: x.spark,
        burst: f.burstAt && f.burstAt !== p.burstAt && f.serverNow - f.burstAt < 15_000 ? x.burst + 1 : x.burst,
        grow: f.total > p.total || (p.status === 'pending' && f.status === 'active') ? x.grow + 1 : x.grow,
      }))
      if (f.total > p.total) hapticNotification('success')
    }
    if (!p || f.rev >= p.rev) {
      prev.current = f
      setV(f)
      setLink(r.link)
    }
  }, [])

  const load = useCallback(async () => {
    try {
      apply(await flameApi<FlameResp>(`one?id=${encodeURIComponent(id)}`))
      setErr('')
    } catch (e) {
      // при обрыве связи показываем последнее состояние и пробуем снова на следующем тике
      if (!prev.current) setErr(errText(e))
    }
  }, [id, apply])

  useEffect(() => {
    void load()
    const t = window.setInterval(() => {
      if (!document.hidden) void load()
    }, 5000)
    const vis = () => {
      if (!document.hidden) void load()
    }
    document.addEventListener('visibilitychange', vis)
    return () => {
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', vis)
    }
  }, [load])

  const flash = (t: string) => {
    setNote(t)
    window.setTimeout(() => setNote((x) => (x === t ? '' : x)), 2600)
  }

  const act = async (path: string, body: Record<string, unknown> = {}) => {
    if (busy.current) return null
    busy.current = true
    try {
      const r = await flameApi<FlameResp>(path, { id, key: idemKey(), ...body })
      apply(r)
      return r
    } catch (e) {
      flash(errText(e))
      hapticNotification('error')
      return null
    } finally {
      busy.current = false
    }
  }

  const doSupport = async () => {
    hapticImpact('medium')
    const r = await act('support')
    if (!r?.result) return
    if (r.result.already) flash('Сегодня ты уже поддержал(а) огонёк')
    else if (r.result.milestone) flash(`Этап ${r.result.milestone} — огонёк изменился`)
    else if (r.result.joint) flash('Вы оба здесь — огонёк вырос')
    else flash(`${r.flame.partner?.name ?? 'Второй'} ещё не заходил(а) сегодня`)
  }
  const lastSpark = useRef(0)
  const doSpark = () => {
    if (!v || v.status !== 'active') return
    const t = Date.now()
    if (t - lastSpark.current < 650) return
    lastSpark.current = t
    hapticImpact('light')
    setFx((x) => ({ ...x, spark: x.spark + 1 })) // анимация сразу, прогресс — по ответу сервера
    void act('spark').then((r) => {
      if (r?.result?.burst) {
        hapticNotification('success')
        flash('Совместное прикосновение!')
      }
    })
  }
  const doWarmth = async () => {
    hapticImpact('soft')
    const r = await act('warmth')
    if (r?.result?.sent) flash(`Тепло отправлено — ${r.flame.partner?.name ?? 'второй'} увидит его у огонька`)
    else if (r?.result?.waitMs) flash(`Тепло можно передать через ${Math.ceil(r.result.waitMs / 60_000)} мин`)
  }
  const doMood = (m: Mood) => {
    if (v?.mood === m) return
    hapticSelect()
    void act('mood', { mood: m })
  }
  const toChat = async () => {
    hapticImpact('light')
    try {
      await flameApi('chat', { id })
      flash('Огонёк отправлен в чат с ботом')
    } catch {
      flash('Не получилось отправить в чат')
    }
  }
  const invite = async () => {
    if (!link) return
    hapticImpact('light')
    const text = 'Давай разожжём общий огонёк — одна живая искра на двоих ✦'
    // сообщение via @бот с картинкой и кнопкой: ссылка от незнакомца в Telegram не кликается, кнопка — всегда
    let prep: { prepared: string | null; query: string } = { prepared: null, query: v?.code ? `f_${v.code}` : '' }
    try {
      prep = await flameApi<{ prepared: string | null; query: string }>('prepare', { id })
    } catch {
      /* без подготовленного сообщения — инлайн-режим */
    }
    const r = await shareViaBot({ ...prep, link, text })
    if (r === 'sent') flash('Приглашение отправлено')
  }
  const copy = async () => {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      flash('Ссылка скопирована')
    } catch {
      flash(link)
    }
  }

  if (err) return <div className={s.page}><p className={s.err}>{err}</p><button type="button" className={s.ghost} onClick={() => go({ name: 'list' }, true)}>Мои огоньки</button></div>
  if (!v) return <div className={s.center}><FlameArt visual="wait" tier={0} mood="calm" size={160} /></div>

  if (v.status === 'pending')
    return (
      <div className={s.page} data-testid="flame-invite">
        <div className={s.hero}><FlameArt visual="wait" tier={0} mood="calm" size={250} growKey={fx.grow} /></div>
        <p className={s.kicker}>Шаг 2 из 2</p>
        <h1 className={s.title}>Огонёк ждёт второго</h1>
        <p className={s.lead}>Отправь личную ссылку тому, с кем хочешь его разжечь. Как только человек присоединится, искра станет пламенем — здесь это видно сразу.</p>
        <button type="button" className={s.cta} onClick={() => void invite()} data-testid="flame-invite-send"><Send size={18} strokeWidth={2.2} />Отправить приглашение</button>
        <button type="button" className={s.linkRow} onClick={() => void copy()} data-testid="flame-copy"><Link2 size={16} /><span>{link?.replace('https://', '')}</span></button>
        {note ? <div className={s.note} role="status">{note}</div> : null}
      </div>
    )

  const partner = v.partner?.name ?? 'Второй'
  const ms = v.next
  const both = v.me.supported && v.partner?.supported
  return (
    <div className={s.page} data-testid="flame-page" data-visual={v.visual}>
      <div className={s.top}>
        <span className={s.pair}>Ты и {partner}</span>
        <span className={s.level} data-testid="flame-level">Уровень {v.level}</span>
      </div>
      <div className={s.hero}>
        <FlameArt visual={v.visual} tier={v.tier} mood={v.mood} size={280} sparkKey={fx.spark} burstKey={fx.burst} growKey={fx.grow} warmth={Boolean(v.warmthIn && v.warmthIn.from !== v.me.id)} onTap={doSpark} label="Подбросить искру" />
      </div>
      <div className={s.stateLabel}>{VISUAL_LABEL[v.visual]}</div>
      <h1 className={s.streak} data-testid="flame-streak">
        {v.weak ? 'Огонёк ослаб' : v.streak ? <>{v.streak} <small>{daysWord(v.streak)} вместе</small></> : 'Первый день впереди'}
      </h1>
      <p className={s.sub}>{v.weak ? 'Вчера вас не было вдвоём. Поддержите его оба — и он снова разгорится.' : both ? 'Сегодня вы оба здесь. Огонёк это чувствует.' : 'Нажми на огонёк, чтобы подбросить искру.'}</p>

      <div className={s.today} data-testid="flame-today">
        <span className={`${s.chip} ${v.me.supported ? s.chipOn : ''}`}>{v.me.supported ? '✓ ' : ''}Ты{v.me.supported ? '' : ' · ещё нет'}</span>
        <span className={`${s.chip} ${v.partner?.supported ? s.chipOn : ''}`} data-testid="flame-partner-chip">{v.partner?.supported ? '✓ ' : ''}{partner}{v.partner?.supported ? '' : ' · ещё нет'}</span>
      </div>

      <button type="button" className={s.cta} disabled={v.me.supported} onClick={() => void doSupport()} data-testid="flame-support">
        {v.me.supported ? (both ? 'Сегодня вы оба поддержали' : `Ты поддержал(а) · ${partner} ещё нет`) : 'Поддержать огонёк'}
      </button>
      <div className={s.row2}>
        <button type="button" className={s.soft} onClick={() => void doWarmth()} data-testid="flame-warmth-send"><Gift size={17} />Передать тепло</button>
        <button type="button" className={s.soft} onClick={() => void toChat()}><MessageCircle size={17} />В чат</button>
      </div>
      {note ? <div className={s.note} role="status" data-testid="flame-note">{note}</div> : null}

      <section className={s.card}>
        <div className={s.cardHead}>Настроение огонька</div>
        <div className={s.moods} data-testid="flame-moods">
          {MOODS.map(({ id: m, label, Icon }) => (
            <button key={m} type="button" className={`${s.mood} ${v.mood === m ? s.moodOn : ''}`} onClick={() => doMood(m)} aria-pressed={v.mood === m}>
              <Icon size={18} strokeWidth={2} />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </section>

      <section className={s.card}>
        <div className={s.cardHead}>{ms ? `До этапа ${ms} ${daysWord(ms)}` : 'Все этапы открыты'}<span>{v.total} {daysWord(v.total)} всего</span></div>
        <div className={s.bar}><i style={{ transform: `scaleX(${Math.max(0.02, v.progress)})` }} /></div>
        <div className={s.steps}>
          {MILESTONES.map((m) => <span key={m} className={v.total >= m ? s.stepOn : ''}>{m}</span>)}
        </div>
      </section>

      <section className={s.card} data-testid="flame-history">
        <div className={s.cardHead}>История</div>
        <ol className={s.history}>
          {v.history.slice(0, 30).map((e) => (
            <li key={e.id} data-kind={e.kind}>
              <i className={s.hDot} />
              <span>{(EVENT_TEXT[e.kind] ?? (() => e.kind))(e, 'Ты', partner)}</span>
              <time>{when(e.at, v.serverNow)}</time>
            </li>
          ))}
        </ol>
      </section>

      <button type="button" className={s.notify} onClick={() => void act('notify', { on: !v.notify })} data-testid="flame-notify">
        {v.notify ? <Bell size={17} /> : <BellOff size={17} />}
        <span>{v.notify ? 'Уведомления об огоньке включены' : 'Уведомления выключены'}</span>
      </button>
    </div>
  )
}
