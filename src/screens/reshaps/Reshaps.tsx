import { Bot, MessageSquare, Search, ShieldCheck, Smartphone, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Cell } from '../../components/Cell.tsx'
import { Skeleton } from '../../components/Skeleton.tsx'
import { useToast } from '../../components/useToast.ts'
import type { AppState } from '../../lib/api.ts'
import { ApiError, api, track } from '../../lib/api.ts'
import {
  getTelegram,
  hapticError,
  hapticPress,
  hapticSuccess,
  isTelegramEnv,
  switchInline,
  useBackButton,
  useMainButton,
} from '../../lib/telegram.ts'
import type { Feature, ScreenName, Where } from './catalog.ts'
import { BANNERS, FEATURES, SECTIONS, WHERE_LABEL } from './catalog.ts'
import { Autoreply, Unanswered } from './premium.tsx'
import { Policy, Privacy } from './privacy.tsx'
import { StatusEditor, StatusRow } from './status.tsx'
import { CategoryEditor, MyReviews, ReviewsPage } from './reviews.tsx'
import { AskReview, RateScreen } from './rate.tsx'
import styles from './reshaps.module.css'
import { CardDetail, Cards, DealDetail, Deals, Notes, ProjectDetail, Projects, Reminders, View } from './screens.tsx'
import { BrowserMain, Group, Stats } from './ui.tsx'

export type Route =
  | { name: 'home' }
  | { name: 'feature'; id: string }
  | { name: ScreenName }
  | { name: 'card'; id: string }
  | { name: 'deal'; id: string }
  | { name: 'project'; id: string }
  | { name: 'view'; id: string }
  | { name: 'reviews'; id: string; cat?: string }
  | { name: 'catedit'; id?: string }
  | { name: 'askreview' }
  | { name: 'rate'; id: string }

export type Act = (path: string, body: unknown, ok?: string) => Promise<AppState | null>
export type Nav = { push: (r: Route) => void; back: () => void; replace: (r: Route) => void }

function initialStack(): Route[] {
  const params = new URLSearchParams(window.location.search)
  const start = getTelegram()?.initDataUnsafe?.start_param ?? ''
  const card = params.get('card') ?? (start.startsWith('c_') ? start.slice(2) : '')
  if (card) return [{ name: 'home' }, { name: 'view', id: card }]
  const rate = params.get('rate') ?? (start.startsWith('rate_') ? start.slice(5) : '')
  if (/^\w{4,16}$/.test(rate)) return [{ name: 'home' }, { name: 'rate', id: rate }]
  if (params.get('screen') === 'askreview' || start === 'ask') return [{ name: 'home' }, { name: 'askreview' }]
  const rvStart = start.startsWith('rv_') ? start.slice(3).split('_') : []
  const reviews = params.get('reviews') ?? rvStart[0] ?? ''
  const rvCat = params.get('cat') ?? rvStart[1]
  if (/^\d+$/.test(reviews)) return [{ name: 'home' }, { name: 'reviews', id: reviews, cat: rvCat || undefined }]
  const screen = params.get('screen')
  if (screen === 'notes') return [{ name: 'home' }, { name: 'notes' }]
  return [{ name: 'home' }]
}

export function Reshaps() {
  const { showToast } = useToast()
  const [data, setData] = useState<AppState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [stack, setStack] = useState<Route[]>(initialStack)
  const [dir, setDir] = useState<'push' | 'pop'>('push')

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
  const key = `${stack.length}-${route.name}-${'id' in route ? route.id : ''}`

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
            <Skeleton height={148} radius={26} />
            <Skeleton height={60 * 3} radius={26} />
            <Skeleton height={60 * 4} radius={26} />
          </>
        )}
      </div>
    )
  }

  const props = { data, act, nav }
  let screen
  switch (route.name) {
    case 'home':
      screen = <Home data={data} nav={nav} act={act} />
      break
    case 'feature':
      screen = <FeatureDetail data={data} nav={nav} id={route.id} />
      break
    case 'reminders':
      screen = <Reminders {...props} />
      break
    case 'deals':
      screen = <Deals {...props} />
      break
    case 'orders':
      screen = <Cards {...props} kind="order" />
      break
    case 'tasks':
      screen = <Cards {...props} kind="task" />
      break
    case 'projects':
      screen = <Projects {...props} />
      break
    case 'notes':
      screen = <Notes {...props} />
      break
    case 'card':
      screen = <CardDetail {...props} id={route.id} />
      break
    case 'deal':
      screen = <DealDetail {...props} id={route.id} />
      break
    case 'project':
      screen = <ProjectDetail {...props} id={route.id} />
      break
    case 'view':
      screen = <View {...props} id={route.id} />
      break
    case 'autoreply':
      screen = (
        <div className={styles.page}>
          <Autoreply data={data} act={act} back={nav.back} />
        </div>
      )
      break
    case 'privacy':
      screen = <Privacy onWiped={() => void load()} onPolicy={() => nav.push({ name: 'policy' })} />
      break
    case 'policy':
      screen = <Policy />
      break
    case 'status':
      screen = <StatusEditor {...props} />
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
    case 'unanswered':
      screen = (
        <div className={styles.page}>
          <Unanswered data={data} act={act} back={nav.back} />
        </div>
      )
      break
  }
  return (
    <div key={key} className={stack.length > 1 || dir === 'pop' ? styles[dir] : undefined}>
      {screen}
    </div>
  )
}

// ---------- Главная ----------

function count(data: AppState, f: Feature): number {
  switch (f.id) {
    case 'reminders':
      return data.reminders.length
    case 'deals':
      return data.deals.filter((d) => d.status !== 'done').length
    case 'orders':
      return data.orders.filter((o) => o.kind === 'order' && o.step < o.steps.length - 1).length
    case 'tasks':
      return data.orders.filter((o) => o.kind === 'task' && o.step < o.steps.length - 1).length
    case 'projects':
      return data.projects.filter((p) => p.done < p.items.length).length
    case 'notes':
      return data.notes.length
    default:
      return 0
  }
}

function FeatureRow({ f, data, nav }: { f: Feature; data: AppState; nav: Nav }) {
  const Icon = f.icon
  const n = count(data, f)
  return (
    <Cell
      icon={<Icon />}
      iconColor={f.color}
      title={f.title}
      value={f.id === 'connect' ? (data.connected ? 'Подключено' : 'Подключить') : f.live ? (n ? String(n) : undefined) : 'Скоро'}
      chevron
      onClick={() => {
        track(`row.${f.id}`)
        nav.push({ name: 'feature', id: f.id })
      }}
    />
  )
}

function Banners({ nav }: { nav: Nav }) {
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
                nav.push({ name: 'feature', id: b.feature })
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

function Home({ data, nav, act }: { data: AppState; nav: Nav; act: Act }) {
  const [query, setQuery] = useState('')
  useMainButton({ text: '', visible: false, onClick: () => {} })
  const q = query.trim().toLowerCase()
  const found = q ? FEATURES.filter((f) => `${f.title} ${f.keywords}`.toLowerCase().includes(q)) : []
  return (
    <div className={styles.page}>
      <header className={styles.largeHeader}>
        <div>
          <h1 className={styles.largeTitle}>Reshaps</h1>
          <p className={styles.subtitle}>Живые карточки для Telegram</p>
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
        found.length ? (
          <Group>
            {found.map((f) => (
              <FeatureRow key={f.id} f={f} data={data} nav={nav} />
            ))}
          </Group>
        ) : (
          <Group>
            <div className={styles.empty}>
              <span className={styles.emptyTitle}>Ничего не нашлось</span>
            </div>
          </Group>
        )
      ) : (
        <>
          <Banners nav={nav} />
          <StatusRow data={data} act={act} nav={nav} />
          {SECTIONS.map((s) => (
            <Group key={s.id} title={s.title}>
              {FEATURES.filter((f) => f.section === s.id).map((f) => (
                <FeatureRow key={f.id} f={f} data={data} nav={nav} />
              ))}
            </Group>
          ))}
          <Group>
            <Cell icon={<ShieldCheck />} iconColor="green" title="Что хранит Reshaps" chevron onClick={() => nav.push({ name: 'privacy' })} />
          </Group>
        </>
      )}
    </div>
  )
}

// ---------- Описание функции ----------

const WHERE_ICON: Record<Where, typeof Bot> = { chat: MessageSquare, app: Smartphone, bot: Bot, dm: MessageSquare }

function featureStats(data: AppState, f: Feature): Array<{ value: number | string; label: string }> | null {
  switch (f.id) {
    case 'connect':
      return [
        { value: data.connected ? '✓' : '—', label: data.connected ? 'подключено' : 'не подключено' },
        { value: [data.rights.canReply, data.rights.canDeleteAll].filter(Boolean).length + '/2', label: 'нужных прав' },
      ]
    case 'unanswered':
      return [{ value: data.unanswered.length, label: 'ждут ответа' }]
    case 'reviews':
      return [
        { value: data.reviewSummary.count ? data.reviewSummary.rating.toFixed(1) : '—', label: 'рейтинг' },
        { value: data.reviewSummary.count, label: 'отзывов' },
        { value: data.categories.length, label: 'категорий' },
      ]
    case 'autoreply':
      return [{ value: data.settings.autoreply.enabled ? 'Вкл' : 'Выкл', label: 'автоответ' }]
    case 'reminders':
      return [{ value: data.reminders.length, label: 'активных' }]
    case 'notes':
      return [
        { value: data.notes.length, label: 'сохранено' },
        { value: new Set(data.notes.map((n) => n.tag).filter(Boolean)).size, label: 'папок' },
      ]
    case 'deals': {
      const done = data.deals.filter((d) => d.status === 'done').length
      return [
        { value: data.deals.length - done, label: 'активных' },
        { value: done, label: 'выполнено' },
      ]
    }
    case 'orders':
    case 'tasks': {
      const list = data.orders.filter((o) => o.kind === (f.id === 'orders' ? 'order' : 'task'))
      const done = list.filter((o) => o.step === o.steps.length - 1).length
      return [
        { value: list.length - done, label: 'в работе' },
        { value: done, label: f.id === 'orders' ? 'сдано' : 'готово' },
        { value: list.reduce((a, o) => a + o.shares, 0), label: 'в чатах' },
      ]
    }
    case 'projects': {
      const done = data.projects.filter((p) => p.done === p.items.length).length
      return [
        { value: data.projects.length - done, label: 'активных' },
        { value: data.projects.reduce((a, p) => a + p.done, 0), label: 'пунктов готово' },
      ]
    }
    default:
      return null
  }
}

function FeatureDetail({ data, nav, id }: { data: AppState; nav: Nav; id: string }) {
  const f = FEATURES.find((x) => x.id === id) ?? FEATURES[0]
  const Icon = f.icon
  const stats = f.live ? featureStats(data, f) : null
  const canOpen = Boolean(f.live && f.screen)
  const open = () => {
    if (f.screen && canOpen) nav.push({ name: f.screen })
    else if (f.tryInline) switchInline(f.tryInline, `https://t.me/${data.bot}`)
  }
  useMainButton({ text: f.screen === 'autoreply' || f.screen === 'unanswered' ? 'Настроить' : 'Открыть', visible: canOpen, onClick: open })
  return (
    <div className={styles.page}>
      <div className={styles.hero}>
        <span className={styles.heroTile} style={{ background: `var(--tile-${f.color})` }}>
          <Icon size={38} strokeWidth={2} />
        </span>
        <div className={styles.heroTitle}>
          {f.title}
          {!f.live ? <span className={styles.soon}>Скоро</span> : null}
        </div>
        <p className={styles.heroText}>{f.tagline}</p>
      </div>

      {stats ? <Stats items={stats} /> : null}

      <Group title="Что делает">
        <div className={styles.cardPad}>
          <p className={styles.paragraph}>{f.what}</p>
        </div>
      </Group>

      <Group title="Как пользоваться" footer={f.steps.some((s) => s.code) ? (f.section === 'auto' ? 'Нажми на команду, чтобы скопировать' : 'Нажми на команду — она появится в поле ввода') : undefined}>
        {f.steps.map((s, i) => (
          <div key={i} className={styles.stepRow}>
            <span className={styles.stepNum}>{i + 1}</span>
            <div className={styles.stepBody}>
              <span>{s.text}</span>
              {s.code ? (
                <button
                  type="button"
                  className={styles.code}
                  onClick={() => {
                    if (/^[./]/.test(s.code!)) {
                      void navigator.clipboard?.writeText(s.code!)
                      hapticSuccess()
                      return
                    }
                    hapticPress()
                    switchInline(s.code!.replace(/^@\w+\s*/, ''), `https://t.me/${data.bot}`)
                  }}
                >
                  {s.code}
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </Group>

      {f.rights ? (
        <Group title="Права «Автоматизации чатов»" footer="Остальное можно не включать. Доступ к чатам тоже можно ограничить: исключи любые чаты в настройках.">
          {f.rights.map((r) => (
            <Cell
              key={r.name}
              title={r.name}
              subtitle={r.why}
              value={r.need === 'yes' ? 'Нужно' : r.need === 'opt' ? 'По желанию' : 'Не нужно'}
            />
          ))}
          <Cell title="Что хранит Reshaps" chevron onClick={() => nav.push({ name: 'privacy' })} />
          <Cell title="Конфиденциальность" chevron onClick={() => nav.push({ name: 'policy' })} />
        </Group>
      ) : null}

      <section className={styles.group}>
        <h2 className={styles.groupTitle}>Где работает</h2>
        <div className={styles.chips}>
          {f.where.map((w) => {
            const WI = WHERE_ICON[w]
            return (
              <span key={w} className={styles.chip}>
                <WI size={16} />
                {WHERE_LABEL[w]}
              </span>
            )
          })}
        </div>
      </section>

      {f.tryInline && f.live ? (
        <Group>
          <Cell title="Попробовать в чате" chevron onClick={() => switchInline(f.tryInline!, `https://t.me/${data.bot}`)} />
        </Group>
      ) : null}
      {canOpen ? <BrowserMain text={f.live ? 'Открыть' : 'Настроить'} onClick={open} /> : null}
    </div>
  )
}
