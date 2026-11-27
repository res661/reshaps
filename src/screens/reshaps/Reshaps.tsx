import { BellRing, Bookmark, ChevronRight, ShieldCheck, Star } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Cell } from '../../components/Cell.tsx'
import { Skeleton } from '../../components/Skeleton.tsx'
import { useToast } from '../../components/useToast.ts'
import type { AppState } from '../../lib/api.ts'
import { ApiError, api, fmtWhen, track } from '../../lib/api.ts'
import { getTelegram, hapticError, hapticPress, hapticSuccess, isTelegramEnv, useBackButton, useMainButton } from '../../lib/telegram.ts'
import { Policy, Privacy } from './privacy.tsx'
import { CategoryEditor, MyReviews, ReviewsPage } from './reviews.tsx'
import { AskReview, RateScreen } from './rate.tsx'
import styles from './reshaps.module.css'
import { Notes, Reminders } from './screens.tsx'
import { Group } from './ui.tsx'

export type ScreenName = 'reminders' | 'notes' | 'privacy' | 'policy' | 'myreviews' | 'askreview'

export type Route =
  | { name: 'home' }
  | { name: ScreenName }
  | { name: 'reviews'; id: string; cat?: string }
  | { name: 'catedit'; id?: string }
  | { name: 'rate'; id: string }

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
  const screen = params.get('screen')
  if (screen === 'notes' || screen === 'reminders' || screen === 'myreviews') return [{ name: 'home' }, { name: screen }]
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
      screen = <Home data={data} nav={nav} />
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
  }
  return (
    <div key={key} className={stack.length > 1 || dir === 'pop' ? styles[dir] : undefined}>
      {screen}
    </div>
  )
}

// ---------- Главная ----------

const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

function Home({ data, nav }: { data: AppState; nav: Nav }) {
  const go = (name: ScreenName) => {
    hapticPress()
    track(`home.${name}`)
    nav.push({ name })
  }
  useMainButton({ text: '⭐ Попросить отзыв', visible: true, onClick: () => go('askreview') })
  const { rating, count } = data.reviewSummary
  const next = data.reminders[0]
  return (
    <div className={styles.page}>
      <header className={styles.largeHeader}>
        <div>
          <h1 className={styles.largeTitle}>Reshaps</h1>
          <p className={styles.subtitle}>Отзывы о твоей работе — в одной ссылке</p>
        </div>
      </header>

      <button type="button" className={styles.homeHero} onClick={() => go('myreviews')}>
        <span className={styles.homeHeroTop}>
          <span className={styles.homeHeroLabel}>Мой рейтинг</span>
          <ChevronRight size={18} />
        </span>
        <span className={styles.homeHeroRating}>
          {count ? rating.toFixed(1) : '—'}
          <span className={styles.homeHeroStars} aria-hidden>
            {[1, 2, 3, 4, 5].map((n) => (
              <Star key={n} size={20} strokeWidth={0} fill={n <= Math.round(rating) ? '#ffd60a' : 'rgba(255,255,255,.28)'} />
            ))}
          </span>
        </span>
        <span className={styles.homeHeroMeta}>
          {count ? `${count} ${plural(count, 'отзыв', 'отзыва', 'отзывов')}` : 'Пока нет отзывов'}
          {data.categories.length ? ` · ${data.categories.length} ${plural(data.categories.length, 'категория', 'категории', 'категорий')}` : ''}
        </span>
      </button>
      <button type="button" className={styles.homeAsk} onClick={() => go('askreview')}>
        <Star size={20} strokeWidth={0} fill="currentColor" /> Попросить отзыв
      </button>

      <Group title="Личное">
        <Cell
          icon={<BellRing />}
          iconColor="orange"
          title="Напоминания"
          subtitle={next ? `${fmtWhen(next.dueAt)} · ${next.text}` : undefined}
          value={data.reminders.length ? String(data.reminders.length) : undefined}
          chevron
          onClick={() => go('reminders')}
        />
        <Cell icon={<Bookmark />} iconColor="yellow" title="Сохранённое" value={data.notes.length ? String(data.notes.length) : undefined} chevron onClick={() => go('notes')} />
      </Group>
      <Group>
        <Cell icon={<ShieldCheck />} iconColor="green" title="Что хранит Reshaps" chevron onClick={() => go('privacy')} />
      </Group>
    </div>
  )
}
