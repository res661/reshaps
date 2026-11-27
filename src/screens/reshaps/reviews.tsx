import { Copy, Link2, MessageSquare, Plus, Share2, Star, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Cell } from '../../components/Cell.tsx'
import { Skeleton } from '../../components/Skeleton.tsx'
import { useToast } from '../../components/useToast.ts'
import type { AppState, PublicReviews } from '../../lib/api.ts'
import { api, fmtAgo, track } from '../../lib/api.ts'
import { canShareMessage, hapticNotification, hapticPress, hapticSuccess, shareMessage, switchInline, useMainButton } from '../../lib/telegram.ts'
import type { Act, Nav } from './Reshaps.tsx'
import styles from './reviews.module.css'
import { Group, LargeHeader } from './ui.tsx'

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

const countLabel = (n: number) => `${n} ${plural(n, 'отзыв', 'отзыва', 'отзывов')}`

function StarsLine({ value, size = 16 }: { value: number; size?: number }) {
  return (
    <span className={styles.stars} aria-label={`${value} из 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={size} strokeWidth={0} fill={n <= Math.round(value) ? '#ffd60a' : 'rgba(120,120,128,.36)'} />
      ))}
    </span>
  )
}

function Hero({ rating, count }: { rating: number; count: number }) {
  return (
    <div className={styles.hero}>
      <span className={styles.rating}>{count ? rating.toFixed(1) : '—'}</span>
      <StarsLine value={rating} size={22} />
      <span className={styles.count}>{count ? countLabel(count) : 'Пока нет отзывов'}</span>
    </div>
  )
}

async function askReview(data: AppState, service?: string) {
  hapticPress()
  track('reviews.ask')
  try {
    const next = await api<AppState>('/api/review-request', { service })
    const id = next.created!
    if (canShareMessage()) {
      const { id: msgId } = await api<{ id: string }>(`/api/prepare/${id}`, {})
      await shareMessage(msgId)
      return
    }
    switchInline(`#${id}`, `https://t.me/${data.bot}`)
  } catch {
    switchInline(`отзыв ${service ?? ''}`.trim(), `https://t.me/${data.bot}`)
  }
}

/** «Мои отзывы»: рейтинг, услуги, попросить отзыв, ссылка */
export function MyReviews({ data, act, nav }: { data: AppState; act: Act; nav: Nav }) {
  const { showToast } = useToast()
  const [draft, setDraft] = useState('')
  const services = data.services
  const add = () => {
    const v = draft.trim()
    if (!v) return
    if (services.includes(v)) return setDraft('')
    void act('/api/services', { services: [...services, v] }, 'Услуга добавлена')
    setDraft('')
  }
  useMainButton({ text: 'Попросить отзыв', visible: true, onClick: () => void askReview(data, services.length === 1 ? services[0] : undefined) })
  return (
    <div className={styles.page}>
      <LargeHeader title="Мои отзывы" />
      <button type="button" className={styles.heroBtn} onClick={() => nav.push({ name: 'reviews', id: String(data.me.id) })}>
        <Hero rating={data.reviewSummary.rating} count={data.reviewSummary.count} />
      </button>

      <Group title="Услуги" footer="Клиент выберет услугу на карточке. Отзыв можно оставить только по карточке — один на карточку.">
        {services.map((s) => (
          <div key={s} className={styles.svcRow}>
            <span className={styles.svcText}>{s}</span>
            <button
              type="button"
              className={styles.svcX}
              aria-label="Удалить"
              onClick={() => {
                hapticNotification('warning')
                void act('/api/services', { services: services.filter((x) => x !== s) })
              }}
            >
              <X size={16} />
            </button>
          </div>
        ))}
        <div className={styles.svcRow}>
          <Plus size={18} className={styles.svcPlus} />
          <input
            className={styles.svcInput}
            value={draft}
            maxLength={40}
            placeholder="Например: Дизайн аватарки"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') add()
            }}
            onBlur={add}
          />
        </div>
      </Group>

      <Group>
        <Cell icon={<Share2 />} iconColor="orange" title="Попросить отзыв" chevron onClick={() => void askReview(data, services.length === 1 ? services[0] : undefined)} />
        <Cell icon={<Star />} iconColor="yellow" title="Моя страница отзывов" chevron onClick={() => nav.push({ name: 'reviews', id: String(data.me.id) })} />
        <Cell
          icon={<Link2 />}
          iconColor="blue"
          title="Скопировать ссылку"
          onClick={() => {
            void navigator.clipboard?.writeText(data.reviewsLink)
            hapticSuccess()
            showToast('Ссылка скопирована', 'success')
          }}
        />
      </Group>

      <Group title="Где попросить">
        <Cell icon={<MessageSquare />} iconColor="cyan" title="В личке" value=".отзыв" />
        <Cell icon={<Copy />} iconColor="purple" title="В любом чате" value="@reshapsbot отзыв" />
        <Cell icon={<Star />} iconColor="green" title="Готовый заказ" value="звёзды на карточке" />
      </Group>
    </div>
  )
}

/** Публичная страница отзывов */
export function ReviewsPage({ id }: { id: string }) {
  const [page, setPage] = useState<PublicReviews | null>(null)
  const [failed, setFailed] = useState(false)
  const { showToast } = useToast()
  useEffect(() => {
    api<PublicReviews>(`/api/reviews/${id}`).then(setPage, () => setFailed(true))
  }, [id])
  useMainButton({
    text: 'Поделиться',
    visible: Boolean(page?.own),
    onClick: () => {
      void navigator.clipboard?.writeText(page?.link ?? '')
      hapticSuccess()
      showToast('Ссылка скопирована', 'success')
    },
  })
  if (failed) return <div className={styles.page}><LargeHeader title="Отзывы" subtitle="Не удалось загрузить" /></div>
  if (!page)
    return (
      <div className={styles.page}>
        <Skeleton height={160} radius={26} />
        <Skeleton height={62 * 3} radius={26} />
      </div>
    )
  const dist = [5, 4, 3, 2, 1].map((n, i) => ({ n, c: page.dist?.[i] ?? page.reviews.filter((r) => r.stars === n).length }))
  return (
    <div className={styles.page}>
      <LargeHeader title={page.name} subtitle={page.own ? 'Так видят твои отзывы' : 'Отзывы'} />
      <div className={styles.card}>
        <div className={styles.summary}>
          <Hero rating={page.rating} count={page.count} />
          <div className={styles.dist}>
            {dist.map((d) => (
              <div key={d.n} className={styles.distRow}>
                <span>{d.n}</span>
                <span className={styles.bar}>
                  <span style={{ width: `${page.count ? (d.c / page.count) * 100 : 0}%` }} />
                </span>
              </div>
            ))}
          </div>
        </div>
        {page.services.length ? (
          <div className={styles.chips}>
            {page.services.map((s) => (
              <span key={s} className={styles.chip}>
                {s}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      {page.reviews.length ? (
        <Group>
          {page.reviews.map((r) => (
            <div key={r.id} className={styles.review}>
              <div className={styles.reviewHead}>
                <StarsLine value={r.stars} size={14} />
                <span className={styles.reviewService}>{r.service}</span>
              </div>
              {r.comment ? <p className={styles.reviewText}>{r.comment}</p> : null}
              <span className={styles.reviewMeta}>
                {r.author} · {fmtAgo(r.createdAt)}
              </span>
            </div>
          ))}
        </Group>
      ) : (
        <Group>
          <div className={styles.empty}>{page.own ? 'Попроси первый отзыв — отправь клиенту карточку «Оцени работу»' : 'Отзывов пока нет'}</div>
        </Group>
      )}
    </div>
  )
}
