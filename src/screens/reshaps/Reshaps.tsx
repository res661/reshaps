import { Bell, Layers, Search, ShieldCheck, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BottomSheet } from '../../components/BottomSheet.tsx'
import { Button } from '../../components/Button.tsx'
import { Cell } from '../../components/Cell.tsx'
import { Skeleton } from '../../components/Skeleton.tsx'
import { useToast } from '../../components/useToast.ts'
import type { AppState } from '../../lib/api.ts'
import { ApiError, api, track } from '../../lib/api.ts'
import { DEMO } from '../../lib/demo.ts'
import type { CardKind } from '../../lib/api.ts'
import { AppGrid, MiniAppScreen } from './apps.tsx'
import { SpaceScreen, SpacesScreen } from './spaces.tsx'
import { AddChannel, HomeTabs, type HomeTab } from './swipe.tsx'
import type { DraftInit } from './cards.tsx'
import { getTelegram, hapticError, hapticPress, hapticSuccess, isTelegramEnv, showPopup, useBackButton, useMainButton } from '../../lib/telegram.ts'
import { CardRow, CardScreen, CardSetup, GamesHub, MyCards } from './cards.tsx'
import type { Feature, ScreenName as FeatureScreen } from './catalog.ts'
import { BANNERS, FEATURES, SECTIONS, WHERE_LABEL, WORKING } from './catalog.ts'
import { Policy, Privacy } from './privacy.tsx'
import { CategoryEditor, MyReviews, ReviewsPage } from './reviews.tsx'
import { AskReview, RateScreen } from './rate.tsx'
import styles from './reshaps.module.css'
import { Notes, Reminders } from './screens.tsx'
import { Group } from './ui.tsx'

export type ScreenName = FeatureScreen | 'privacy' | 'policy' | 'askreview' | 'spaces' | 'addchannel'

export type Route =
  | { name: 'home' }
  | { name: ScreenName }
  | { name: 'reviews'; id: string; cat?: string }
  | { name: 'catedit'; id?: string }
  | { name: 'rate'; id: string }
  | { name: 'newcard'; kind: CardKind; edit?: string; init?: DraftInit }
  | { name: 'app'; id: string; tab?: 'new' | 'mine' | 'settings' }
  | { name: 'space'; id: string; invite?: boolean }
  | { name: 'card'; id: string }

export type Act = (path: string, body: unknown, ok?: string) => Promise<AppState | null>
export type Nav = { push: (r: Route) => void; back: () => void; replace: (r: Route) => void }

function initialStack(): Route[] {
  const params = new URLSearchParams(window.location.search)
  const start = getTelegram()?.initDataUnsafe?.start_param ?? ''
  const rate = params.get('rate') ?? (start.startsWith('rate_') ? start.slice(5) : '')
  if (/^\w{4,16}$/.test(rate)) return [{ name: 'home' }, { name: 'rate', id: rate }]
  if (params.get('screen') === 'askreview' || start === 'ask') return [{ name: 'home' }, { name: 'askreview' }]
  const rvStart = start.startsWith('rv_') ? start.slice(3).split('_') : []
  const reviews = params.get('reviews') ?? rvStart[0] ?? ''
  const rvCat = params.get('cat') ?? rvStart[1]
  if (/^\d+$/.test(reviews)) return [{ name: 'home' }, { name: 'reviews', id: reviews, cat: rvCat || undefined }]
  // ссылки-приглашения: t.me/<bot>?startapp=s_<id> (пространство) / c_<id> (карточка)
  const space = params.get('space') ?? (start.startsWith('s_') ? start.slice(2) : '')
  if (/^\w{4,16}$/.test(space)) return [{ name: 'home' }, { name: 'space', id: space }]
  const card = params.get('card') ?? (start.startsWith('card_') ? start.slice(5) : start.startsWith('c_') ? start.slice(2) : '')
  if (/^\w{4,16}$/.test(card)) return [{ name: 'home' }, { name: 'card', id: card }]
  const kinds = ['list', 'spy', 'quiz', 'poll', 'test', 'mood', 'streak']
  const nk = params.get('new') ?? (start.startsWith('new_') ? start.slice(4) : '')
  if (kinds.includes(nk)) return [{ name: 'home' }, { name: 'newcard', kind: nk as CardKind }]
  const screen = params.get('screen')
  if (screen === 'streaks' || start === 'streaks') return [{ name: 'home' }, { name: 'app', id: 'streaks', tab: 'mine' }]
  const app = params.get('app') ?? (start.startsWith('app_') ? start.slice(4) : '')
  if (/^[a-z]{3,12}$/.test(app)) return [{ name: 'home' }, { name: 'app', id: app }]
  if (screen === 'addchannel') return [{ name: 'home' }, { name: 'addchannel' }]
  if (screen === 'spaces' || screen === 'notes' || screen === 'reminders' || screen === 'myreviews' || screen === 'mycards' || screen === 'games') return [{ name: 'home' }, { name: screen }]
  return [{ name: 'home' }]
}

export function Reshaps() {
  const { showToast } = useToast()
  const [data, setData] = useState<AppState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [stack, setStack] = useState<Route[]>(initialStack)
  const [dir, setDir] = useState<'push' | 'pop'>('push')
  const [tab, setTab] = useState<HomeTab>(() => {
    const t = new URLSearchParams(window.location.search).get('tab')
    return t === 'mine' || t === 'more' ? t : 'swipe'
  })

  const load = useCallback(async () => {
    try {
      setData(await api('/api/state'))
      setError(null)
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? 'auth' : 'network')
    }
  }, [])

  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 12_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  const nav: Nav = useMemo(
    () => ({
      push: (r) => {
        setDir('push')
        setStack((s) => [...s, r])
        window.scrollTo(0, 0)
      },
      back: () => {
        setDir('pop')
        setStack((s) => (s.length > 1 ? s.slice(0, -1) : s))
        window.scrollTo(0, 0)
      },
      replace: (r) => setStack((s) => [...s.slice(0, -1), r]),
    }),
    [],
  )

  useBackButton(stack.length > 1, nav.back)

  const act: Act = useCallback(
    async (path, body, ok) => {
      try {
        const next = await api(path, body)
        setData(next)
        hapticSuccess()
        if (ok) showToast(ok, 'success')
        return next
      } catch {
        hapticError()
        showToast('Не получилось, попробуй ещё раз', 'error')
        return null
      }
    },
    [showToast],
  )

  const route = stack[stack.length - 1]
  const key = `${stack.length}-${route.name}-${'id' in route ? route.id : ''}-${'kind' in route ? route.kind : ''}`

  if (!data) {
    return (
      <div className={styles.page}>
        {error && !isTelegramEnv() ? (
          <Group>
            <div className={styles.empty}>
              <span className={styles.emptyTitle}>Открой Reshaps в Telegram</span>
              <span>Кнопка «Reshaps» в чате с @reshapsbot</span>
            </div>
          </Group>
        ) : (
          <>
            <Skeleton height={40} width={160} radius={10} />
            <Skeleton height={190} radius={26} />
            <Skeleton height={60 * 2} radius={26} />
            <Skeleton height={60 * 2} radius={26} />
          </>
        )}
      </div>
    )
  }

  const props = { data, act, nav }
  let screen
  switch (route.name) {
    case 'home':
      screen = <HomeTabs tab={tab} setTab={setTab} nav={nav} more={<Home data={data} nav={nav} />} />
      break
    case 'addchannel':
      screen = <AddChannel nav={nav} />
      break
    case 'reminders':
      screen = <Reminders {...props} />
      break
    case 'notes':
      screen = <Notes {...props} />
      break
    case 'privacy':
      screen = <Privacy onWiped={() => void load()} onPolicy={() => nav.push({ name: 'policy' })} />
      break
    case 'policy':
      screen = <Policy />
      break
    case 'myreviews':
      screen = <MyReviews {...props} />
      break
    case 'reviews':
      screen = <ReviewsPage data={data} nav={nav} id={route.id} cat={route.cat} />
      break
    case 'catedit':
      screen = <CategoryEditor {...props} id={route.id} />
      break
    case 'askreview':
      screen = <AskReview {...props} />
      break
    case 'rate':
      screen = <RateScreen data={data} nav={nav} id={route.id} />
      break
    case 'newcard':
      screen = <CardSetup data={data} nav={nav} kind={route.kind} edit={route.edit} init={route.init} reload={() => void load()} />
      break
    case 'card':
      screen = <CardScreen data={data} nav={nav} id={route.id} reload={() => void load()} />
      break
    case 'app':
      screen = <MiniAppScreen data={data} nav={nav} id={route.id} tab={route.tab} reload={() => void load()} />
      break
    case 'spaces':
      screen = <SpacesScreen data={data} nav={nav} reload={() => void load()} />
      break
    case 'space':
      screen = <SpaceScreen data={data} nav={nav} id={route.id} invite={route.invite} reload={() => void load()} />
      break
    case 'mycards':
      screen = <MyCards data={data} nav={nav} />
      break
    case 'games':
      screen = <GamesHub data={data} nav={nav} onSoon={() => void showPopup({ title: 'Скоро', message: 'Эта игра в работе. Пока — «Шпион» и «Викторина».' })} />
      break
  }
  return (
    <div key={key} className={stack.length > 1 || dir === 'pop' ? styles[dir] : undefined}>
      {DEMO && route.name !== 'home' && route.name !== 'addchannel' ? <div className={styles.demoBadge}>🎨 Макет дизайна · демо-данные</div> : null}
      {screen}
    </div>
  )
}

// ---------- Главная ----------

function count(data: AppState, f: Feature): string | undefined {
  if (f.id === 'reminders') return data.reminders.length ? String(data.reminders.length) : undefined
  if (f.id === 'notes') return data.notes.length ? String(data.notes.length) : undefined
  if (f.id === 'reviews') return data.reviewSummary.count ? `${data.reviewSummary.rating.toFixed(1)} ★` : undefined
  if (f.card) {
    const n = data.cards.filter((x) => x.kind === f.card && x.own).length
    return n ? String(n) : undefined
  }
  if (f.id === 'games') {
    const n = data.cards.filter((x) => (x.kind === 'spy' || x.kind === 'quiz') && x.own).length
    return n ? String(n) : undefined
  }
  return undefined
}

const Soon = () => <span className={styles.soon}>Скоро</span>

function FeatureRow({ f, data, open }: { f: Feature; data: AppState; open: (f: Feature) => void }) {
  const Icon = f.icon
  const live = WORKING.has(f.id)
  return <Cell icon={<Icon />} iconColor={f.color} title={f.title} subtitle={f.tagline} value={live ? count(data, f) : undefined} badge={live ? undefined : <Soon />} chevron onClick={() => open(f)} />
}

function Banners({ open }: { open: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onScroll = () => setActive(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)))
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [])
  return (
    <div>
      <div className={styles.carousel} ref={ref}>
        {BANNERS.map((b) => {
          const Icon = b.icon
          return (
            <button
              key={b.id}
              type="button"
              className={styles.banner}
              style={{ background: `linear-gradient(135deg, ${b.from}, ${b.to})` }}
              onClick={() => {
                hapticPress()
                track(`banner.${b.id}`)
                open(b.feature)
              }}
            >
              <span className={styles.bannerIcon} aria-hidden>
                <Icon size={132} strokeWidth={1.4} />
              </span>
              <span className={styles.bannerLabel}>{b.label}</span>
              <span className={styles.bannerTitle}>{b.title}</span>
            </button>
          )
        })}
      </div>
      <div className={styles.dots} aria-hidden>
        {BANNERS.map((b, i) => (
          <span key={b.id} className={`${styles.dot} ${i === active ? styles.dotActive : ''}`} />
        ))}
      </div>
    </div>
  )
}

/** Превью функции, которой ещё нет: что будет и кнопка «Жду» (считаем только число нажатий) */
function SoonSheet({ f, onClose }: { f: Feature | null; onClose: () => void }) {
  const [waiting, setWaiting] = useState<Record<string, boolean>>({})
  const Icon = f?.icon
  return (
    <BottomSheet open={Boolean(f)} onClose={onClose}>
      {f && Icon ? (
        <div className={styles.soonSheet}>
          <span className={styles.heroTile} style={{ background: `var(--tile-${f.color})` }}>
            <Icon size={38} strokeWidth={2} />
          </span>
          <div className={styles.heroTitle}>
            {f.title}
            <Soon />
          </div>
          <p className={styles.heroText}>{f.tagline}</p>
          <p className={styles.soonWhat}>{f.what}</p>
          <div className={styles.soonSteps}>
            {f.steps.map((st, i) => (
              <div key={i} className={styles.stepRow}>
                <span className={styles.stepNum}>{i + 1}</span>
                <div className={styles.stepBody}>
                  <span>{st.text}</span>
                  {st.code ? <span className={styles.code}>{st.code}</span> : null}
                </div>
              </div>
            ))}
          </div>
          <div className={styles.chips}>
            {f.where.map((w) => (
              <span key={w} className={styles.chip}>
                {WHERE_LABEL[w]}
              </span>
            ))}
          </div>
          <Button
            disabled={waiting[f.id]}
            onClick={() => {
              hapticSuccess()
              track(`soon.${f.id}`)
              setWaiting((x) => ({ ...x, [f.id]: true }))
            }}
          >
            {waiting[f.id] ? '✓ Записали — ждёшь эту функцию' : <><Bell size={18} /> Жду эту функцию</>}
          </Button>
        </div>
      ) : null}
    </BottomSheet>
  )
}

function Home({ data, nav }: { data: AppState; nav: Nav }) {
  const [query, setQuery] = useState('')
  const [soon, setSoon] = useState<Feature | null>(null)
  useMainButton({ text: '✨ Новая карточка в чат', visible: !soon, onClick: () => nav.push({ name: 'mycards' }) })
  const open = (f: Feature) => {
    track(`row.${f.id}`)
    if (WORKING.has(f.id) && f.card) nav.push({ name: 'newcard', kind: f.card })
    else if (WORKING.has(f.id) && f.screen) nav.push({ name: f.screen })
    else setSoon(f)
  }
  const openId = (id: string) => {
    const f = FEATURES.find((x) => x.id === id)
    if (f) open(f)
  }
  const q = query.trim().toLowerCase()
  const found = q ? FEATURES.filter((f) => `${f.title} ${f.tagline} ${f.keywords}`.toLowerCase().includes(q)) : []
  return (
    <div className={styles.page}>
      <header className={styles.largeHeader}>
        <div>
          <h1 className={styles.largeTitle}>Reshaps</h1>
          <p className={styles.subtitle}>Второй слой Telegram</p>
        </div>
      </header>
      <label className={styles.search}>
        <Search size={18} />
        <input value={query} placeholder="Поиск" onChange={(e) => setQuery(e.target.value)} />
        {query ? (
          <button type="button" className={styles.clear} aria-label="Очистить" onClick={() => setQuery('')}>
            <X size={16} />
          </button>
        ) : null}
      </label>
      {q ? (
        <Group>
          {found.length ? (
            found.map((f) => <FeatureRow key={f.id} f={f} data={data} open={open} />)
          ) : (
            <div className={styles.empty}>
              <span className={styles.emptyTitle}>Ничего не нашлось</span>
            </div>
          )}
        </Group>
      ) : (
        <>
          <AppGrid data={data} nav={nav} />
          <Banners open={openId} />
          <Group title="Мои карточки">
            {data.cards.slice(0, 3).map((card) => (
              <CardRow key={card.id} card={card} nav={nav} />
            ))}
            <Cell icon={<Layers />} iconColor="purple" title={data.cards.length ? 'Все карточки' : 'Создать живую карточку'} subtitle={data.cards.length ? undefined : 'Настрой здесь → отправь в любой чат'} value={data.cards.length ? String(data.cards.length) : undefined} chevron onClick={() => nav.push({ name: 'mycards' })} />
          </Group>
          {SECTIONS.map((s) => (
            <Group key={s.id} title={s.title}>
              {FEATURES.filter((f) => f.section === s.id).map((f) => (
                <FeatureRow key={f.id} f={f} data={data} open={open} />
              ))}
            </Group>
          ))}
          <Group>
            <Cell icon={<ShieldCheck />} iconColor="green" title="Что хранит Reshaps" chevron onClick={() => nav.push({ name: 'privacy' })} />
          </Group>
        </>
      )}
      <SoonSheet f={soon} onClose={() => setSoon(null)} />
    </div>
  )
}
