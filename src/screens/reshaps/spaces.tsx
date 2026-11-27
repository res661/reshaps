// Общие пространства: страница для человека или компании, открывается по ссылке t.me/<bot>?startapp=s_<id>
import { Link2, LogOut, Plus, Trash2, Users } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Cell } from '../../components/Cell.tsx'
import { useToast } from '../../components/useToast.ts'
import type { AppState, CardBrief, CardKind, SpaceDetail } from '../../lib/api.ts'
import { ApiError, api, fmtAgo, track } from '../../lib/api.ts'
import { hapticPress, hapticSuccess, shareLink, showConfirm, useMainButton } from '../../lib/telegram.ts'
import { StreakList } from './apps.tsx'
import { CardRow, KINDS, THEMES } from './cards.tsx'
import type { Nav } from './Reshaps.tsx'
import a from './apps.module.css'
import s from './spaces.module.css'
import styles from './reshaps.module.css'
import { ActionRow, BrowserMain, Empty, Group, LargeHeader } from './ui.tsx'

const first = (n: string) => n.split(' ')[0]
const ADD: CardKind[] = ['streak', 'list', 'poll', 'spy', 'quiz', 'mood', 'test']
const AV = ['#ff9f0a', '#bf5af2', '#0a84ff', '#30d158', '#ff375f', '#64d2ff', '#ffd60a']

function Faces({ people }: { people: Array<{ id: number; name: string }> }) {
  return (
    <div className={s.faces}>
      {people.slice(0, 6).map((p, i) => (
        <span key={p.id} className={s.face} style={{ background: AV[Math.abs(p.id) % AV.length], zIndex: 10 - i }}>
          {first(p.name)[0]?.toUpperCase()}
        </span>
      ))}
      {people.length > 6 ? <span className={s.face}>+{people.length - 6}</span> : null}
    </div>
  )
}

export function SpacesScreen({ data, nav, reload }: { data: AppState; nav: Nav; reload: () => void }) {
  const { showToast } = useToast()
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<'person' | 'group'>('person')
  const [busy, setBusy] = useState(false)
  const create = async () => {
    setBusy(true)
    try {
      const sp = await api<SpaceDetail>('/api/spaces', { title, kind })
      hapticSuccess()
      track(`space.create.${kind}`)
      reload()
      nav.push({ name: 'space', id: sp.id, invite: true })
    } catch {
      showToast('Не получилось', 'error')
    } finally {
      setBusy(false)
    }
  }
  useMainButton({ text: 'Создать и пригласить', enabled: !busy, loading: busy, onClick: () => void create() })
  const list = data.spaces ?? []
  return (
    <div className={styles.page}>
      <LargeHeader title="Вместе" subtitle="Общее пространство по ссылке" />
      <Group title="Новое пространство" footer="Получишь ссылку — кинь её в любой чат. По ней Reshaps откроется сразу здесь, а человек станет участником.">
        <div className={s.seg}>
          <button type="button" data-active={kind === 'person'} onClick={() => (hapticPress(), setKind('person'))}>
            💞 Для двоих
          </button>
          <button type="button" data-active={kind === 'group'} onClick={() => (hapticPress(), setKind('group'))}>
            👥 Для компании
          </button>
        </div>
        <input className={s.field} value={title} maxLength={60} placeholder={kind === 'person' ? 'Мы с Машей' : 'Наша компания'} onChange={(e) => setTitle(e.target.value)} />
      </Group>
      <Group title="Мои пространства">
        {list.length ? (
          list.map((x) => {
            const [c1, c2] = THEMES[x.theme] ?? THEMES.purple
            return (
              <Cell
                key={x.id}
                leading={<span className={s.tile} style={{ background: `linear-gradient(135deg, ${c1}, ${c2})` }}>{x.emoji}</span>}
                title={x.title}
                subtitle={`${x.members} ${x.members === 1 ? 'участник' : x.members < 5 ? 'участника' : 'участников'} · ${x.cards} карточек`}
                value={fmtAgo(x.updatedAt)}
                chevron
                onClick={() => nav.push({ name: 'space', id: x.id })}
              />
            )
          })
        ) : (
          <Empty icon={<Users size={34} />} title="Пока нет" text="Создай пространство для пары или компании" />
        )}
      </Group>
      <BrowserMain text="Создать и пригласить" onClick={() => void create()} disabled={busy} />
    </div>
  )
}

export function SpaceScreen({ nav, id, invite, reload }: { data: AppState; nav: Nav; id: string; invite?: boolean; reload: () => void }) {
  const { showToast } = useToast()
  const [d, setD] = useState<SpaceDetail | null>(null)
  const [gone, setGone] = useState(false)
  const [joinTried, setJoinTried] = useState(false)
  const load = useCallback(async () => {
    try {
      setD(await api<SpaceDetail>(`/api/spaces/${id}`))
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setGone(true)
    }
  }, [id])
  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 5000)
    return () => clearInterval(t)
  }, [load])
  // открыли по ссылке → вступаем (сервер проверяет подпись initData)
  useEffect(() => {
    if (!d || d.member || joinTried) return
    setJoinTried(true)
    void api<SpaceDetail>(`/api/spaces/${id}`, { action: 'join' })
      .then((x) => {
        setD(x)
        if (x.joined) {
          hapticSuccess()
          showToast(`Ты в «${x.title}» 🎉`, 'success')
        }
        reload()
      })
      .catch(() => showToast('Не получилось вступить', 'error'))
  }, [d, joinTried, id, reload, showToast])
  const invitePeople = async () => {
    if (!d) return
    track('space.link')
    const r = await shareLink(d.link, d.shareText)
    if (r === 'copied') showToast('Ссылка скопирована', 'success')
  }
  useEffect(() => {
    if (invite && d?.member) void invitePeople()
    // только при первом открытии после создания
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invite, Boolean(d?.member)])
  useMainButton({ text: '🔗 Пригласить по ссылке', visible: Boolean(d?.member), onClick: () => void invitePeople() })
  if (gone)
    return (
      <div className={styles.page}>
        <Group>
          <Empty icon={<Trash2 size={36} />} title="Пространство удалили" />
        </Group>
      </div>
    )
  if (!d) return <div className={styles.page} />
  const [c1, c2] = THEMES[d.theme] ?? THEMES.purple
  const cards = d.list.filter((x): x is CardBrief => 'summary' in x)
  const streaks = cards.filter((x) => x.kind === 'streak')
  const rest = cards.filter((x) => x.kind !== 'streak')
  return (
    <div className={styles.page}>
      <header className={a.hero} style={{ background: `radial-gradient(120% 90% at 50% 0%, ${c1}66, transparent 70%)` }}>
        <span className={a.icon} style={{ width: 76, height: 76, fontSize: 38, background: `linear-gradient(145deg, ${c1}, ${c2})` }}>
          {d.emoji}
        </span>
        <h1 className={a.heroTitle}>{d.title}</h1>
        <Faces people={d.people} />
        <p className={a.heroText}>{d.people.map((p) => first(p.name)).join(', ')}</p>
      </header>
      {streaks.length ? (
        <>
          <h2 className={s.h}>🔥 Наши стрики</h2>
          <StreakList cards={streaks} nav={nav} reload={() => void load()} compact />
        </>
      ) : null}
      <Group title="Вместе">
        {rest.length ? rest.map((x) => <CardRow key={x.id} card={x} nav={nav} />) : <Empty icon={<span style={{ fontSize: 30 }}>✨</span>} title={streaks.length ? 'Добавь список или игру' : 'Пока пусто'} text="Всё, что создашь здесь, сразу видят все участники" />}
      </Group>
      <h2 className={s.h}>Добавить</h2>
      <div className={s.add}>
        {ADD.map((k) => {
          const [x1, x2] = THEMES[KINDS[k].theme]
          return (
            <button key={k} type="button" className={s.addBtn} onClick={() => (hapticPress(), track(`space.add.${k}`), nav.push({ name: 'newcard', kind: k, init: { spaceId: d.id, ...(k === 'streak' ? { title: d.title, emoji: d.emoji === '👥' ? '🔥' : d.emoji } : null) } }))}>
              <span style={{ background: `linear-gradient(145deg, ${x1}, ${x2})` }}>{KINDS[k].emoji}</span>
              {KINDS[k].label}
            </button>
          )
        })}
      </div>
      <Group footer={d.mode === 'start' ? 'Сейчас ссылка открывает чат с ботом и кнопку «Открыть». Включи Main Mini App в BotFather — и она будет открывать приложение сразу.' : 'По ссылке Reshaps откроется сразу здесь.'}>
        <ActionRow icon={<Link2 size={18} />} onClick={() => void invitePeople()}>
          Пригласить по ссылке
        </ActionRow>
        <ActionRow icon={<Plus size={18} />} onClick={() => nav.push({ name: 'spaces' })}>
          Все пространства
        </ActionRow>
        {d.own ? (
          <ActionRow
            danger
            icon={<Trash2 size={18} />}
            onClick={async () => {
              if (!(await showConfirm('Удалить пространство? Карточки останутся у авторов.'))) return
              await api(`/api/spaces/${id}`, { action: 'delete' }).catch(() => null)
              reload()
              nav.back()
            }}
          >
            Удалить пространство
          </ActionRow>
        ) : (
          <ActionRow
            danger
            icon={<LogOut size={18} />}
            onClick={async () => {
              if (!(await showConfirm('Выйти из пространства?'))) return
              await api(`/api/spaces/${id}`, { action: 'leave' }).catch(() => null)
              reload()
              nav.back()
            }}
          >
            Выйти
          </ActionRow>
        )}
      </Group>
      <BrowserMain text="🔗 Пригласить по ссылке" onClick={() => void invitePeople()} />
    </div>
  )
}
