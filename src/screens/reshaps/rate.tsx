import { Check, Plus, Star } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Skeleton } from '../../components/Skeleton.tsx'
import { useToast } from '../../components/useToast.ts'
import type { AppState } from '../../lib/api.ts'
import { api, track } from '../../lib/api.ts'
import { canShareMessage, hapticNotification, hapticPress, hapticSuccess, shareMessage, switchInline, useMainButton } from '../../lib/telegram.ts'
import type { Act, Nav } from './Reshaps.tsx'
import styles from './rate.module.css'
import { BrowserMain, LargeHeader } from './ui.tsx'

const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}
const countLabel = (n: number) => `${n} ${plural(n, 'отзыв', 'отзыва', 'отзывов')}`

/** Отправить просьбу: подготовленное сообщение (1 тап) или инлайн с id */
export async function shareRequest(bot: string, id: string) {
  try {
    if (canShareMessage()) {
      const { id: msgId } = await api<{ id: string }>(`/api/prepare/${id}`, {})
      await shareMessage(msgId)
      return
    }
  } catch {
    /* дальше — инлайн */
  }
  switchInline(`#${id}`, `https://t.me/${bot}`)
}

const EMOJI = ['⭐', '🎨', '🎬', '📸', '💻', '✂️', '💅', '🎵', '✍️', '📦', '🏠', '🚗']

/** «Попросить отзыв» за 1–2 тапа: категория → сразу окно «Отправить» */
export function AskReview({ data, nav }: { data: AppState; act: Act; nav: Nav }) {
  const cats = data.categories
  const [adding, setAdding] = useState(cats.length === 0)
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('🎨')
  const [busy, setBusy] = useState<string | null>(null)
  const { showToast } = useToast()
  const ask = async (key: string, body: Record<string, unknown>) => {
    if (busy) return
    hapticPress()
    setBusy(key)
    track('reviews.ask')
    try {
      const next = await api<AppState>('/api/review-request', body)
      hapticSuccess()
      await shareRequest(data.bot, next.created!)
    } catch {
      hapticNotification('error')
      showToast('Не получилось, попробуй ещё раз', 'error')
    } finally {
      setBusy(null)
    }
  }
  const canCreate = name.trim().length > 0
  useMainButton({
    text: adding ? 'Создать и отправить' : 'Отправить — клиент выберет',
    visible: adding || cats.length !== 1,
    enabled: adding ? canCreate : true,
    onClick: () => (adding ? void ask('new', { newCategory: { name: name.trim(), emoji } }) : void ask('any', {})),
  })
  return (
    <div className={styles.page}>
      <LargeHeader title="Попросить отзыв" subtitle="Нажми, за что — и сразу выбери чат" />
      <div className={styles.grid}>
        {cats.map((c) => (
          <button key={c.id} type="button" className={`${styles.tile} ${busy === c.id ? styles.busy : ''}`} onClick={() => void ask(c.id, { categoryId: c.id })}>
            <span className={styles.tileEmoji}>{c.emoji}</span>
            <span className={styles.tileName}>{c.name}</span>
            <span className={styles.tileMeta}>{c.count ? `${c.rating.toFixed(1)} ★ · ${c.count}` : 'Пока без отзывов'}</span>
          </button>
        ))}
        <button
          type="button"
          className={`${styles.tile} ${styles.tileAdd} ${adding ? styles.tileOn : ''}`}
          onClick={() => {
            hapticPress()
            setAdding((v) => !v)
          }}
        >
          <span className={styles.tileEmoji}>
            <Plus size={26} strokeWidth={2.4} />
          </span>
          <span className={styles.tileName}>Новая</span>
          <span className={styles.tileMeta}>категория</span>
        </button>
      </div>

      {adding ? (
        <section className={styles.newBox}>
          <input className={styles.input} value={name} maxLength={40} autoFocus placeholder="За что отзыв? Например: Аватарки" onChange={(e) => setName(e.target.value)} />
          <div className={styles.emojiRow}>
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
        </section>
      ) : null}

      <p className={styles.footer}>
        Клиент получит ссылку «⭐ Оценить» — звёзды и пара слов за 10 секунд.
        <br />В чате быстрее всего: <b>.отзыв {cats[0]?.name.toLowerCase() ?? 'аватарки'}</b> или <b>@{data.bot} отзыв</b>
      </p>
      <BrowserMain
        text={adding ? 'Создать и отправить' : 'Отправить — клиент выберет'}
        disabled={adding && !canCreate}
        onClick={() => (adding ? void ask('new', { newCategory: { name: name.trim(), emoji } }) : void ask('any', {}))}
      />
      <button type="button" className={styles.link} onClick={() => nav.push({ name: 'myreviews' })}>
        Мои отзывы →
      </button>
    </div>
  )
}

type RateInfo = {
  id: string
  own: boolean
  owner: { id: number; name: string }
  category: { id: string; name: string; emoji: string; rating: number; count: number } | null
  choices: Array<{ id: string; name: string; emoji: string }>
  rating: number
  count: number
  done: boolean
  mine: boolean
  review: { stars: number; comment: string | null } | null
  quick: { good: string[]; bad: string[] }
  link: string
}

const LABEL = ['', 'Плохо', 'Так себе', 'Нормально', 'Хорошо', 'Отлично']

/** Экран клиента: звёзды → фразы/комментарий → готово */
export function RateScreen({ data, nav, id }: { data: AppState; nav: Nav; id: string }) {
  const [info, setInfo] = useState<RateInfo | null>(null)
  const [failed, setFailed] = useState(false)
  const [stars, setStars] = useState(0)
  const [cat, setCat] = useState<string | undefined>()
  const [picked, setPicked] = useState<string[]>([])
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  useEffect(() => {
    api<RateInfo>(`/api/rate/${id}`).then(setInfo, () => setFailed(true))
  }, [id])
  const phrases = stars >= 4 ? (info?.quick.good ?? []) : stars === 3 ? ['Нормально', 'Могло быть быстрее', 'В целом ок', 'Дорого'] : (info?.quick.bad ?? [])
  const needCat = Boolean(info && !info.category && info.choices.length > 1)
  const ready = stars > 0 && (!needCat || cat)
  const submit = async () => {
    if (!ready || sending) return hapticNotification('error')
    setSending(true)
    const comment = [...picked, text.trim()].filter(Boolean).join('. ')
    try {
      const next = await api<RateInfo>(`/api/rate/${id}`, { stars, comment, categoryId: cat })
      hapticSuccess()
      setInfo(next)
    } catch {
      hapticNotification('error')
      setFailed(true)
    } finally {
      setSending(false)
    }
  }
  const showMain = Boolean(info && !info.done && !info.own)
  useMainButton({ text: stars ? 'Отправить отзыв' : 'Выбери оценку', visible: showMain, enabled: Boolean(ready), onClick: () => void submit() })
  void data
  if (failed && !info)
    return (
      <div className={styles.page}>
        <LargeHeader title="Отзыв" subtitle="Ссылка устарела — попроси новую 🙏" />
      </div>
    )
  if (!info)
    return (
      <div className={styles.page}>
        <Skeleton height={180} radius={26} />
        <Skeleton height={120} radius={26} />
      </div>
    )
  const head = (
    <div className={styles.rateHead}>
      <span className={styles.avatar}>{info.owner.name.slice(0, 1).toUpperCase()}</span>
      <span className={styles.ownerName}>{info.owner.name}</span>
      {info.category ? (
        <span className={styles.catChip}>
          {info.category.emoji} {info.category.name}
          {info.category.count ? ` · ${info.category.rating.toFixed(1)} ★` : ''}
        </span>
      ) : null}
      <span className={styles.avg}>{info.count ? `${info.rating.toFixed(1)} ★ · ${countLabel(info.count)}` : 'Пока без отзывов — будь первым'}</span>
    </div>
  )
  if (info.own)
    return (
      <div className={styles.page}>
        {head}
        <p className={styles.footer}>Это твоя просьба об отзыве — отправь её клиенту. Себе оценку поставить нельзя.</p>
        <button type="button" className={styles.bigBtn} onClick={() => void shareRequest(data.bot, info.id)}>
          Отправить клиенту
        </button>
      </div>
    )
  if (info.done)
    return (
      <div className={styles.page}>
        <div className={styles.done}>
          <span className={styles.doneIcon}>
            <Check size={34} strokeWidth={3} />
          </span>
          <span className={styles.doneTitle}>{info.mine ? 'Спасибо за отзыв!' : 'Отзыв уже оставлен'}</span>
          {info.review ? <span className={styles.doneStars}>{'★'.repeat(info.review.stars)}</span> : null}
          {info.review?.comment ? <span className={styles.doneComment}>«{info.review.comment}»</span> : null}
          <span className={styles.avg}>
            Теперь у {info.owner.name}: <b>{info.rating.toFixed(1)} ★</b> · {countLabel(info.count)}
          </span>
        </div>
        <button type="button" className={styles.bigBtn} onClick={() => nav.push({ name: 'reviews', id: String(info.owner.id) })}>
          Все отзывы {info.owner.name}
        </button>
      </div>
    )
  return (
    <div className={styles.page}>
      {head}
      {needCat ? (
        <section className={styles.block}>
          <span className={styles.blockTitle}>За что оценка?</span>
          <div className={styles.chips}>
            {info.choices.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`${styles.chip} ${cat === c.id ? styles.chipOn : ''}`}
                onClick={() => {
                  hapticPress()
                  setCat(c.id)
                }}
              >
                {c.emoji} {c.name}
              </button>
            ))}
          </div>
        </section>
      ) : null}
      <section className={styles.block}>
        <span className={styles.blockTitle}>{stars ? LABEL[stars] : 'Как всё прошло?'}</span>
        <div className={styles.starsRow}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              aria-label={`${n} из 5`}
              className={`${styles.starBtn} ${n <= stars ? styles.starOn : ''}`}
              onClick={() => {
                hapticPress()
                if (Math.sign(stars - 3.5) !== Math.sign(n - 3.5)) setPicked([])
                setStars(n)
              }}
            >
              <Star size={40} strokeWidth={0} fill="currentColor" />
            </button>
          ))}
        </div>
      </section>
      {stars ? (
        <section className={styles.block}>
          <span className={styles.blockTitle}>Пару слов? Можно просто нажать</span>
          <div className={styles.chips}>
            {phrases.map((p) => (
              <button
                key={p}
                type="button"
                className={`${styles.chip} ${picked.includes(p) ? styles.chipOn : ''}`}
                onClick={() => {
                  hapticPress()
                  setPicked((v) => (v.includes(p) ? v.filter((x) => x !== p) : [...v, p]))
                }}
              >
                {p}
              </button>
            ))}
          </div>
          <textarea className={styles.textarea} rows={2} maxLength={300} value={text} placeholder="Свой комментарий (необязательно)" onChange={(e) => setText(e.target.value)} />
        </section>
      ) : null}
      <BrowserMain text={stars ? 'Отправить отзыв' : 'Выбери оценку'} disabled={!ready} onClick={() => void submit()} />
    </div>
  )
}
