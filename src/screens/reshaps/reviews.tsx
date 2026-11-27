import { Link2, MessageSquare, Pencil, Plus, Share2, Star, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Cell } from '../../components/Cell.tsx'
import { Skeleton } from '../../components/Skeleton.tsx'
import { useToast } from '../../components/useToast.ts'
import type { AppState, PublicReviews, ReviewCat } from '../../lib/api.ts'
import { api, fmtAgo, track } from '../../lib/api.ts'
import { canShareMessage, hapticNotification, hapticPress, hapticSuccess, shareMessage, showConfirm, switchInline, useMainButton } from '../../lib/telegram.ts'
import type { Act, Nav } from './Reshaps.tsx'
import styles from './reviews.module.css'
import { ActionRow, BrowserMain, Group, LargeHeader } from './ui.tsx'

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

const countLabel = (n: number) => `${n} ${plural(n, 'отзыв', 'отзыва', 'отзывов')}`
const short = (c: { rating: number; count: number }) => (c.count ? `${c.rating.toFixed(1)} · ${c.count}` : 'Нет отзывов')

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

function EmojiTile({ emoji }: { emoji: string }) {
  return <span className={styles.emojiTile}>{emoji}</span>
}

async function askReview(data: AppState, categoryId?: string) {
  hapticPress()
  track('reviews.ask')
  try {
    const next = await api<AppState>('/api/review-request', { categoryId })
    const id = next.created!
    if (canShareMessage()) {
      const { id: msgId } = await api<{ id: string }>(`/api/prepare/${id}`, {})
      await shareMessage(msgId)
      return
    }
    switchInline(`#${id}`, `https://t.me/${data.bot}`)
  } catch {
    switchInline('отзыв', `https://t.me/${data.bot}`)
  }
}

function copy(link: string, showToast: (t: string, k?: 'success' | 'error') => void) {
  void navigator.clipboard?.writeText(link)
  hapticSuccess()
  showToast('Ссылка скопирована', 'success')
}

/** «Мои отзывы»: общий рейтинг и категории */
export function MyReviews({ data, nav }: { data: AppState; act: Act; nav: Nav }) {
  const { showToast } = useToast()
  const cats = data.categories
  useMainButton({ text: cats.length ? 'Попросить отзыв' : 'Новая категория', visible: true, onClick: () => (cats.length ? void askReview(data, cats.length === 1 ? cats[0].id : undefined) : nav.push({ name: 'catedit' })) })
  return (
    <div className={styles.page}>
      <LargeHeader title="Мои отзывы" onAdd={() => nav.push({ name: 'catedit' })} />
      <button type="button" className={styles.heroBtn} onClick={() => nav.push({ name: 'reviews', id: String(data.me.id) })}>
        <Hero rating={data.reviewSummary.rating} count={data.reviewSummary.count} />
      </button>

      <Group title="Категории" footer="У каждой категории свой рейтинг, свои отзывы и своя ссылка. Отзыв оставляют только по карточке — один на карточку.">
        {cats.map((c) => (
          <Cell key={c.id} leading={<EmojiTile emoji={c.emoji} />} title={c.name} value={short(c)} chevron onClick={() => nav.push({ name: 'reviews', id: String(data.me.id), cat: c.id })} />
        ))}
        <ActionRow icon={<Plus size={20} />} onClick={() => nav.push({ name: 'catedit' })}>
          Новая категория
        </ActionRow>
      </Group>

      <Group>
        <Cell icon={<Share2 />} iconColor="orange" title="Попросить отзыв" chevron onClick={() => void askReview(data, cats.length === 1 ? cats[0].id : undefined)} />
        <Cell icon={<Link2 />} iconColor="blue" title="Ссылка на все отзывы" onClick={() => copy(data.reviewsLink, showToast)} />
      </Group>

      <Group title="Где попросить">
        <Cell icon={<MessageSquare />} iconColor="cyan" title="В личке" value={cats[0] ? `.отзыв ${cats[0].name}` : '.отзыв'} />
        <Cell icon={<Star />} iconColor="purple" title="В любом чате" value="@reshapsbot отзыв" />
      </Group>
    </div>
  )
}

const EMOJI = ['⭐', '🎨', '🖼', '🎬', '✂️', '📸', '💻', '🎵', '✍️', '📱', '🧩', '🎮', '💅', '🏠', '🚗', '📦']

/** Новая категория или правка */
export function CategoryEditor({ data, act, nav, id }: { data: AppState; act: Act; nav: Nav; id?: string }) {
  const cat = id ? data.categories.find((c) => c.id === id) : undefined
  const [name, setName] = useState(cat?.name ?? '')
  const [emoji, setEmoji] = useState(cat?.emoji ?? '🎨')
  const can = name.trim().length > 0
  const save = async () => {
    if (!can) return hapticNotification('error')
    const ok = await act('/api/categories', { action: cat ? 'edit' : 'add', id: cat?.id, name: name.trim(), emoji }, cat ? 'Сохранено' : 'Категория создана')
    if (ok) nav.back()
  }
  useMainButton({ text: cat ? 'Сохранить' : 'Создать категорию', visible: true, enabled: can, onClick: () => void save() })
  return (
    <div className={styles.page}>
      <LargeHeader title={cat ? 'Категория' : 'Новая категория'} />
      <div className={styles.catPreview}>
        <span className={styles.catPreviewEmoji}>{emoji}</span>
        <span className={styles.catPreviewName}>{name.trim() || 'Название'}</span>
      </div>
      <Group footer={`${name.length} из 40`}>
        <div className={styles.svcRow}>
          <input className={styles.svcInput} value={name} maxLength={40} autoFocus placeholder="Например: Аватарки" onChange={(e) => setName(e.target.value)} />
        </div>
        <div className={styles.emojiGrid}>
          {EMOJI.map((e) => (
            <button
              key={e}
              type="button"
              className={`${styles.emojiBtn} ${e === emoji ? styles.emojiOn : ''}`}
              onClick={() => {
                hapticPress()
                setEmoji(e)
              }}
            >
              {e}
            </button>
          ))}
        </div>
      </Group>
      {cat ? (
        <Group footer="Отзывы останутся в общем рейтинге">
          <ActionRow
            danger
            icon={<Trash2 size={18} />}
            onClick={async () => {
              if (!(await showConfirm(`Удалить категорию «${cat.name}»?`))) return
              const ok = await act('/api/categories', { action: 'delete', id: cat.id }, 'Категория удалена')
              if (ok) {
                nav.back()
                nav.back()
              }
            }}
          >
            Удалить категорию
          </ActionRow>
        </Group>
      ) : null}
      <BrowserMain text={cat ? 'Сохранить' : 'Создать категорию'} disabled={!can} onClick={() => void save()} />
    </div>
  )
}

/** Страница отзывов: все или одна категория */
export function ReviewsPage({ data, nav, id, cat }: { data: AppState; nav: Nav; id: string; cat?: string }) {
  const [page, setPage] = useState<PublicReviews | null>(null)
  const [failed, setFailed] = useState(false)
  const { showToast } = useToast()
  useEffect(() => {
    setPage(null)
    api<PublicReviews>(`/api/reviews/${id}${cat ? `/${cat}` : ''}`).then(setPage, () => setFailed(true))
  }, [id, cat, data.reviewSummary.count, data.categories.length])
  const own = Boolean(page?.own)
  useMainButton({
    text: own && page?.category ? 'Попросить отзыв' : 'Поделиться',
    visible: own,
    onClick: () => (page?.category ? void askReview(data, page.category.id) : copy(page?.link ?? '', showToast)),
  })
  if (failed)
    return (
      <div className={styles.page}>
        <LargeHeader title="Отзывы" subtitle="Категория не найдена" />
      </div>
    )
  if (!page)
    return (
      <div className={styles.page}>
        <Skeleton height={160} radius={26} />
        <Skeleton height={62 * 3} radius={26} />
      </div>
    )
  const dist = [5, 4, 3, 2, 1].map((n, i) => ({ n, c: page.dist?.[i] ?? 0 }))
  const showCats = !page.category && page.categories.length > 0
  return (
    <div className={styles.page}>
      <LargeHeader
        title={page.category ? `${page.category.emoji} ${page.category.name}` : page.name}
        subtitle={page.category ? page.name : own ? 'Все отзывы' : 'Отзывы'}
      />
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
      </div>

      {showCats ? (
        <Group title="Категории">
          {page.categories.map((c: ReviewCat) => (
            <Cell key={c.id} leading={<EmojiTile emoji={c.emoji} />} title={c.name} value={short(c)} chevron onClick={() => nav.push({ name: 'reviews', id, cat: c.id })} />
          ))}
        </Group>
      ) : null}

      {own && page.category ? (
        <Group>
          <Cell icon={<Share2 />} iconColor="orange" title="Попросить отзыв" chevron onClick={() => void askReview(data, page.category!.id)} />
          <Cell icon={<Link2 />} iconColor="blue" title="Скопировать ссылку" onClick={() => copy(page.link, showToast)} />
          <Cell icon={<Pencil />} iconColor="grey" title="Изменить категорию" chevron onClick={() => nav.push({ name: 'catedit', id: page.category!.id })} />
        </Group>
      ) : null}

      {page.reviews.length ? (
        <Group title={page.category ? 'Отзывы' : 'Последние отзывы'}>
          {page.reviews.map((r) => (
            <div key={r.id} className={styles.review}>
              <div className={styles.reviewHead}>
                <StarsLine value={r.stars} size={14} />
                {page.category ? null : <span className={styles.reviewService}>{r.service}</span>}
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
          <div className={styles.empty}>{own ? 'Попроси первый отзыв — отправь клиенту карточку «Оцени работу»' : 'Отзывов пока нет'}</div>
        </Group>
      )}
    </div>
  )
}
