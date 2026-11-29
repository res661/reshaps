/** Профиль: свои посты, подписки, покупки и бусты. */
import { ChevronLeft, Flame, Star, Zap } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { useToast } from '../../../components/useToast.ts'
import type { EtherProfile, EtherState } from '../../../lib/etherApi.ts'
import { etherApi } from '../../../lib/etherApi.ts'
import { hapticPress, hapticSuccess, openStarsInvoice, openTelegramLink } from '../../../lib/telegram.ts'
import { leftLabel } from './format.ts'
import s from './pulse.module.css'

const PACKS = [
  { stars: 5, hours: 1 },
  { stars: 15, hours: 3 },
  { stars: 50, hours: 10 },
]

function Face({ name, letter, colors, photoUrl, size = 'md' }: { name: string; letter: string; colors: [string, string]; photoUrl?: string; size?: 'sm' | 'md' | 'lg' }) {
  const cls = `${s.avatar} ${size === 'lg' ? s.avLg : size === 'sm' ? s.avSm : ''}`
  if (photoUrl) return <img className={cls} src={photoUrl} alt={name} />
  return <span className={cls} style={{ background: `linear-gradient(145deg, ${colors[0]}, ${colors[1]})` } as CSSProperties}>{letter}</span>
}

function kindLabel(kind: string, hours?: number, minutes?: number) {
  if (kind === 'burn') return `Сжигание · −${minutes ?? 30} мин`
  if (kind === 'credit') return `Буст на профиль · +${hours ?? 0} ч`
  if (kind === 'react') return 'Реакция'
  return `Продление · +${hours ?? 0} ч`
}

export function Profile({
  mePhoto,
  onBack,
  onFeed,
  onCompose,
}: {
  mePhoto?: string
  onBack: () => void
  onFeed: (s: EtherState) => void
  onCompose?: () => void
}) {
  const { showToast } = useToast()
  const [prof, setProf] = useState<EtherProfile | null>(null)
  const [err, setErr] = useState(false)

  async function reload() {
    const r = await etherApi<EtherProfile>('/api/ether/profile')
    setProf(r)
    return r
  }

  useEffect(() => {
    void reload().catch(() => setErr(true))
  }, [])

  async function buy(stars: number) {
    hapticPress()
    const inv = await etherApi<{ url: string }>('/api/ether/credit', { stars })
    const status = await openStarsInvoice(inv.url)
    if (status === 'paid') {
      hapticSuccess()
      await reload()
      showToast('Бусты зачислены', 'success')
    }
  }

  async function apply(id: string, hours = 1) {
    hapticPress()
    const r = await etherApi<EtherState & { profile?: EtherProfile }>('/api/ether/credit/apply', { id, hours })
    if (r.profile) setProf(r.profile)
    else await reload()
    onFeed(r)
    showToast(`Продлил на ${hours}ч`, 'success')
  }

  if (!prof && !err) {
    return (
      <div className={s.page} data-testid="profile">
        <div className={s.skelTitle} />
        <div className={s.skel} /><div className={s.skel} />
      </div>
    )
  }
  if (err || !prof) {
    return (
      <div className={s.page} data-testid="profile">
        <button type="button" className={s.back} onClick={onBack} aria-label="Назад"><ChevronLeft size={22} /></button>
        <p className={s.hint}>Не получилось загрузить профиль.</p>
      </div>
    )
  }

  return (
    <div className={s.page} data-testid="profile">
      <div className={s.profileHead}>
        <button type="button" className={s.back} onClick={onBack} aria-label="Назад"><ChevronLeft size={22} strokeWidth={1.8} /></button>
        <div className={s.profileMe}>
          <Face name={prof.me.name} letter={prof.me.letter} colors={prof.me.colors} photoUrl={prof.me.photoUrl || mePhoto} size="lg" />
          <div>
            <h1 className={s.profileName}>{prof.me.name}</h1>
            <p className={s.meta}>{prof.liveCount} живых · {prof.credits} ч бустов · {prof.spentStars}⭐</p>
          </div>
        </div>
      </div>

      <section className={s.profileCard}>
        <div className={s.shelfHead}>Купить бусты</div>
        <p className={s.hint}>Часы хранятся у тебя и применяются к любому своему живому посту. 5⭐ = +1 час.</p>
        <div className={s.pills}>
          {PACKS.map((p) => (
            <button key={p.stars} type="button" className={s.pill} onClick={() => void buy(p.stars)}>
              {p.stars}⭐ · +{p.hours} ч
            </button>
          ))}
        </div>
      </section>

      <section className={s.profileCard}>
        <div className={s.shelfHead}>Мои каналы</div>
        {!(prof.channels ?? []).length ? (
          <div className={s.guide}>
            <p className={s.hint} style={{ margin: 0 }}>Подключи канал, чтобы выпускать в Рестайм уже опубликованные там посты.</p>
            <div className={s.guideStep}><span className={s.guideNum}>1</span><span>В канале: администраторы → добавить администратора.</span></div>
            <div className={s.guideStep}><span className={s.guideNum}>2</span><span>Добавь @{prof.bot || 'reshapsbot'} с правом публиковать сообщения.</span></div>
            <div className={s.guideStep}><span className={s.guideNum}>3</span><span>Нажми кнопку — Telegram откроет выдачу прав. Канал появится здесь сам.</span></div>
            <div className={s.guideStep}><span className={s.guideNum}>4</span><span>Для закрытого канала перешли любой пост боту в личку, затем выбери его при публикации.</span></div>
            <button type="button" className={s.cta} onClick={() => { hapticPress(); if (prof.addChannel) openTelegramLink(prof.addChannel) }}>Добавить @{prof.bot || 'reshapsbot'}</button>
          </div>
        ) : (
          <>
            {(prof.channels ?? []).map((c) => (
              <div key={c.id} className={s.mineRow}>
                <span className={s.body}>
                  <span className={s.name}>{c.title}</span>
                  <span className={s.meta}>{c.username ? `@${c.username}` : 'закрытый канал'}{c.active ? ' · живой пост' : ''}</span>
                </span>
              </div>
            ))}
            <button type="button" className={s.miniBtn} style={{ marginTop: 10 }} onClick={() => { hapticPress(); if (prof.addChannel) openTelegramLink(prof.addChannel) }}>Подключить ещё</button>
          </>
        )}
      </section>

      <section>
        <div className={s.shelfHead}>Мои посты</div>
        {!prof.posts.length ? (
          <div className={`${s.card} ${s.empty}`}>
            <p>Пока нет живых постов.</p>
            {onCompose ? <button type="button" className={s.cta} data-testid="profile-compose" onClick={onCompose}>Написать пост</button> : null}
          </div>
        ) : null}
        {prof.posts.map((p) => (
          <div key={p.id} className={s.mineRow}>
            <span className={s.body}>
              <span className={s.mineText}>{p.text || 'Фото'}</span>
              <span className={s.meta}>{leftLabel(Math.max(0, p.expiresAt - Date.now()))} · {p.commentCount || 0} коммент.</span>
            </span>
            {prof.credits > 0 ? (
              <button type="button" className={s.miniBtn} onClick={() => void apply(p.id, 1)}>
                <Zap size={14} strokeWidth={2} /> +1ч
              </button>
            ) : null}
          </div>
        ))}
      </section>

      <section>
        <div className={s.shelfHead}>Подписки</div>
        {!prof.follows.length ? <p className={s.hint}>Пока нет подписок на каналы в Рестайме.</p> : null}
        {prof.follows.map((c) => (
          <div key={c.id} className={s.mineRow}>
            <button type="button" className={s.postHead} style={{ padding: 0, flex: 1 }} onClick={() => c.link && openTelegramLink(c.link)}>
              <Face name={c.title} letter={c.letter} colors={c.colors} photoUrl={c.photoUrl} size="sm" />
              <span className={s.body}>
                <span className={s.name}>{c.title}</span>
                <span className={s.meta}>{c.username ? `@${c.username}` : 'канал'}</span>
              </span>
            </button>
            <button
              type="button"
              className={s.miniBtn}
              onClick={async () => {
                hapticPress()
                await etherApi('/api/ether/unfollow', { channelId: c.id })
                await reload()
              }}
            >
              Отписка
            </button>
          </div>
        ))}
      </section>

      <section>
        <div className={s.shelfHead}>Покупки</div>
        {!prof.purchases.length ? <p className={s.hint}>Здесь будет история бустов, продлений и сжиганий.</p> : null}
        {prof.purchases.map((p) => (
          <div key={p.id} className={s.mineRow}>
            <span className={s.noticeIcon}>
              {p.kind === 'burn' ? <Flame size={16} /> : <Star size={16} />}
            </span>
            <span className={s.body}>
              <span className={s.noticeText}>{kindLabel(p.kind, p.hours, p.minutes)}</span>
              <span className={s.meta}>{p.stars}⭐</span>
            </span>
          </div>
        ))}
      </section>
    </div>
  )
}
