/** Шторка «как работает Рестайм»: карточки с иконками, свайп, без простыни текста. */
import { Clock, Ghost, Hourglass, Megaphone, Sparkles, Star, ListFilter, Flame } from 'lucide-react'
import { useRef, useState } from 'react'
import { BottomSheet } from '../../../components/BottomSheet.tsx'
import { HeartPulse } from 'lucide-react'
import { hapticPress } from '../../../lib/telegram.ts'
import s from './pulse.module.css'

const CARDS = [
  {
    icon: Sparkles,
    title: 'Рестайм',
    text: 'Короткие посты появляются и исчезают.',
  },
  {
    icon: Hourglass,
    title: 'Время жизни',
    text: 'Автор выбирает: час, два, шесть или сутки. Когда время выйдет, пост исчезнет навсегда.',
  },
  {
    icon: Ghost,
    title: 'Анонимно',
    text: 'Можно написать без имени и юзернейма. Останется только текст и реакции.',
  },
  {
    icon: Megaphone,
    title: 'От канала',
    text: 'Подключи канал, добавив @reshapsbot админом. Затем выбери любой уже существующий пост — публичный читаем с t.me/s, закрытый можно переслать боту.',
  },
  {
    icon: Star,
    title: 'Звёзды',
    text: 'У постов каналов нет бесплатных реакций — только реакции за Telegram Stars.',
  },
  {
    icon: Clock,
    title: 'Продлить жизнь',
    text: 'Любой может подарить посту время: 5⭐ = +1 час. Полоска вспыхнет зелёным и отрастёт.',
  },
  {
    icon: Flame,
    title: 'Сжечь пост',
    text: 'Анонимный пост можно сжечь один раз: −30, −45 или −50 минут за 10, 15 или 20⭐. Не в первые и не в последние 10 минут. Полоска вспыхнет огнём.',
  },
  {
    icon: Flame,
    title: 'Реакции и догорание',
    text: 'Личные и анонимные посты получают свободные реакции, в том числе резкие. Карточка тускнеет и в конце растворяется.',
  },
  {
    icon: HeartPulse,
    title: 'Реакции дарят время',
    text: 'Первая положительная реакция человека дарит посту минуту — один раз. Негатив время не трогает, убавляет только сжигание.',
    visual: 'react-life' as const,
  },
  {
    icon: ListFilter,
    title: 'Лента, Топ и Сгорают',
    text: 'Лента — по времени. Топ — по лайкам и продлениям. Сгорают — сначала те посты, которым осталось меньше всего времени.',
  },
]

export function Explainer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const scroller = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState(0)

  function onScroll() {
    const el = scroller.current
    if (!el) return
    const w = el.clientWidth
    if (!w) return
    setPage(Math.round(el.scrollLeft / w))
  }

  function go(i: number) {
    const el = scroller.current
    if (!el) return
    hapticPress()
    el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' })
  }

  return (
    <BottomSheet open={open} title="Как это работает" onClose={onClose}>
      <div className={s.explain} data-testid="explainer">
        <div ref={scroller} className={s.explainTrack} onScroll={onScroll}>
          {CARDS.map((c) => {
            const Icon = c.icon
            return (
              <section key={c.title} className={s.explainCard}>
                <span className={s.explainIcon}>
                  <Icon size={28} strokeWidth={1.7} />
                </span>
                <h2>{c.title}</h2>
                {'visual' in c && c.visual === 'react-life' ? <ReactLifeVisual /> : null}
                <p>{c.text}</p>
              </section>
            )
          })}
        </div>
        <div className={s.explainDots}>
          {CARDS.map((c, i) => (
            <button key={c.title} type="button" className={page === i ? s.dotOn : s.dot} aria-label={c.title} onClick={() => go(i)} />
          ))}
        </div>
      </div>
    </BottomSheet>
  )
}

/** Наглядно: плюс-реакции чуть удлиняют полоску, минус — чуть укорачивают. Цифры из REACTION_LIFE на сервере. */
function ReactLifeVisual() {
  return (
    <div className={s.rlVis} data-testid="react-life-visual">
      <div className={s.rlRow}>
        <span className={s.rlEmo}>❤️🔥😂👍</span>
        <span className={`${s.rlBar} ${s.rlUp}`}><i /></span>
        <span className={`${s.rlTag} ${s.rlTagUp}`}>+1 мин</span>
      </div>
      <div className={s.rlRow}>
        <span className={s.rlEmo}>👎🤡💩</span>
        <span className={s.rlBar}><i /></span>
        <span className={s.rlTag} style={{ color: 'var(--p-sec)' }}>0</span>
      </div>
      <div className={s.rlRow}>
        <span className={s.rlEmo}>🔥 сжечь</span>
        <span className={`${s.rlBar} ${s.rlDown}`}><i /></span>
        <span className={`${s.rlTag} ${s.rlTagDown}`}>−30…50</span>
      </div>
      <div className={s.rlCaps}>
        <span>один раз с человека</span>
        <span>до +60 мин на пост</span>
      </div>
    </div>
  )
}
