/** Профиль: свои посты, подписки, покупки и бусты. */
import { ChevronLeft, Flame, Share, Star, Zap } from 'lucide-react'
import { FlameEntry } from '../../../features/flame/FlameEntry.tsx'
import { useEffect, useState } from 'react'
import { BottomSheet } from '../../../components/BottomSheet.tsx'
import type { CSSProperties } from 'react'
import { useToast } from '../../../components/useToast.ts'
import type { EtherPost, EtherProfile, EtherState } from '../../../lib/etherApi.ts'
import { etherApi } from '../../../lib/etherApi.ts'
import { hapticPress, hapticSuccess, isTelegramEnv, openStarsInvoice, openTelegramLink } from '../../../lib/telegram.ts'
import { leftLabel, lifeTint } from './format.ts'
import { readPref, writePref } from './cache.ts'
import { ShareSheet } from './Share.tsx'
import { AdminPanel } from './AdminPanel.tsx'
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
  if (kind === 'credit') return `Запас часов · +${hours ?? 0} ч`
  if (kind === 'promo') return `Буст поста · ${hours ?? 1} ч`
  if (kind === 'promoall') return `Буст профиля · ${hours ?? 1} ч`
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
  // в Telegram «назад» — родная кнопка в шапке (useBackButton в PulseApp); своя — только вне клиента
  const inTg = isTelegramEnv()
  const { showToast } = useToast()
  const [prof, setProf] = useState<EtherProfile | null>(null)
  const [err, setErr] = useState(false)
  const [, setTick] = useState(0)
  const [fetchedAt, setFetchedAt] = useState(() => Date.now())
  const [promoFor, setPromoFor] = useState<EtherPost | 'profile' | null>(null)
  const [sharePost, setSharePost] = useState<EtherPost | null>(null)
  const [adminOpen, setAdminOpen] = useState(false)
  const [lastPromo, setLastPromo] = useState(() => Number(readPref('promo')) || 1)
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 1000)
    return () => window.clearInterval(id)
  }, [])

  async function reload() {
    const r = await etherApi<EtherProfile>('/api/ether/profile')
    setProf(r)
    setFetchedAt(Date.now())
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
      showToast('Часы зачислены', 'success')
    }
  }

  /** +1ч одним тапом: из запаса часов, а если пусто — сразу счёт на 5⭐. */
  async function extend(p: EtherPost) {
    if (prof && prof.credits > 0) return apply(p.id, 1)
    hapticPress()
    const inv = await etherApi<{ url: string }>('/api/ether/tip', { id: p.id, stars: 5 })
    const status = await openStarsInvoice(inv.url)
    if (status === 'paid') {
      hapticSuccess()
      await reload()
      showToast('Продлил на 1ч', 'success')
    }
  }

  async function promo(target: EtherPost | 'profile', hours: number) {
    hapticPress()
    setLastPromo(hours)
    writePref('promo', hours)
    const inv = target === 'profile'
      ? await etherApi<{ url: string }>('/api/ether/promo/profile', { hours })
      : await etherApi<{ url: string }>('/api/ether/promo', { id: target.id, hours })
    const status = await openStarsInvoice(inv.url)
    setPromoFor(null)
    if (status === 'paid') {
      hapticSuccess()
      await reload()
      showToast(target === 'profile' ? `Все посты выше на ${hours} ч` : `Пост выше на ${hours} ч`, 'success')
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
        {inTg ? null : <button type="button" className={s.back} onClick={onBack} aria-label="Назад"><ChevronLeft size={22} /></button>}
        <p className={s.hint}>Не получилось загрузить профиль.</p>
      </div>
    )
  }

  const saves = prof.posts.reduce((n, p) => n + (p.saves ?? 0), 0)
  const tiers = prof.promo ?? { post: [{ hours: 1, stars: 25 }, { hours: 3, stars: 60 }, { hours: 12, stars: 150 }], profile: [{ hours: 1, stars: 75 }, { hours: 3, stars: 180 }, { hours: 12, stars: 450 }] }
  const since = Date.now() - fetchedAt
  const profLeft = prof.profilePromoLeftMs ? Math.max(0, prof.profilePromoLeftMs - since) : 0

  return (
    <div className={s.page} data-testid="profile">
      <div className={s.profileHead}>
        {inTg ? null : <button type="button" className={s.back} onClick={onBack} aria-label="Назад"><ChevronLeft size={22} strokeWidth={1.8} /></button>}
        <div className={s.profileMe}>
          <Face name={prof.me.name} letter={prof.me.letter} colors={prof.me.colors} photoUrl={prof.me.photoUrl || mePhoto} size="lg" />
          <div>
            <h1 className={s.profileName}>{prof.me.name}</h1>
            <p className={s.meta}>{prof.liveCount} {prof.liveCount === 1 ? 'живой пост' : 'живых'}{saves ? ` · спасли ${saves} раз` : ''}{prof.credits ? ` · ${prof.credits} ч в запасе` : ''}</p>
          </div>
        </div>
      </div>

      <FlameEntry />

      {prof.posts.length ? (
        <button type="button" className={`${s.pBoost} ${profLeft > 0 ? s.pBoostOn : ''}`} data-testid="profile-boost" onClick={() => { hapticPress(); setPromoFor('profile') }}>
          <span className={s.pBoostIco}><Zap size={20} strokeWidth={2.2} fill="currentColor" /></span>
          <span className={s.pBoostBody}>
            <b>Буст профиля</b>
            <small>{profLeft > 0 ? `Все посты выше ещё ${leftLabel(profLeft)}` : `Все ${prof.posts.length} ${prof.posts.length === 1 ? 'пост' : prof.posts.length < 5 ? 'поста' : 'постов'} — выше в Ленте и Топе`}</small>
          </span>
          <span className={s.pBoostPrice}>{profLeft > 0 ? 'Продлить' : `от ${tiers.profile[0]!.stars}⭐`}</span>
        </button>
      ) : null}

      <section className={s.pSection}>
        <div className={s.pSectionHead}>Мои посты</div>
        {!prof.posts.length ? (
          <div className={`${s.card} ${s.empty}`}>
            <img className={s.emptyLogo} src="/logo-mark.png" alt="" />
            <p>Пока нет живых постов.</p>
            {onCompose ? <button type="button" className={s.cta} data-testid="profile-compose" onClick={onCompose}>Написать пост</button> : null}
          </div>
        ) : null}
        <div className={s.pGrid} data-testid="my-posts">
          {prof.posts.map((p) => {
            const left = Math.max(0, p.expiresAt - Date.now())
            const life = Math.max(0.02, Math.min(1, left / Math.max(1, p.expiresAt - p.createdAt)))
            const tint = lifeTint(left)
            const promoLeft = p.promoLeftMs ? Math.max(0, p.promoLeftMs - since) : 0
            const reacts = (p.reactions ?? []).reduce((n, r) => n + r.count, 0)
            return (
              <article key={p.id} className={s.pCard} data-testid="my-post">
                <header className={s.pCardHead}>
                  <span className={s.pKind}>{p.author.kind === 'anon' ? 'Аноним' : p.author.kind === 'channel' ? p.author.title : 'От себя'}</span>
                  {promoLeft > 0 ? <span className={s.pPromo}><Zap size={11} strokeWidth={2.4} fill="currentColor" />буст · {leftLabel(promoLeft)}</span> : null}
                  <span className={`${s.pLeft} ${s['pLeft_' + tint]}`}>{leftLabel(left)}</span>
                </header>
                <div className={s.pBody}>
                  <p className={s.pText}>{p.text || 'Фото'}</p>
                  {p.photo ? <img className={s.pThumb} src={p.photo} alt="" /> : null}
                </div>
                <div className={`${s.pBar} ${s['pBar_' + tint]}`}><i style={{ width: `${Math.round(life * 100)}%` }} /></div>
                <div className={s.pStats}>
                  <span>⭐ {p.saves ?? 0}</span>
                  <span>🔥 {p.burns ?? 0}</span>
                  <span>❤️ {reacts}</span>
                  <span>💬 {p.commentCount || 0}</span>
                </div>
                <div className={s.pActs}>
                  <button type="button" className={`${s.pAct} ${s.pActUp}`} data-testid="my-extend" onClick={() => void extend(p)}>
                    <Star size={14} strokeWidth={2} fill="currentColor" />+1ч{prof.credits > 0 ? '' : ' · 5⭐'}
                  </button>
                  <button type="button" className={`${s.pAct} ${s.pActBoost}`} data-testid="my-boost" onClick={() => { hapticPress(); setPromoFor(p) }}>
                    <Zap size={14} strokeWidth={2} fill="currentColor" />{promoLeft > 0 ? 'Ещё буст' : 'Буст'}
                  </button>
                  <button type="button" className={s.pActIcon} aria-label="Поделиться" onClick={() => { hapticPress(); setSharePost(p) }}>
                    <Share size={17} strokeWidth={1.8} />
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      </section>
      <section className={s.profileCard}>
        <div className={s.shelfHead}>Запас часов</div>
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
      {promoFor ? (
        <BottomSheet open title={promoFor === 'profile' ? 'Буст профиля' : 'Буст поста'} onClose={() => setPromoFor(null)}>
          <p className={s.pSheetNote}>{promoFor === 'profile' ? `Все твои живые посты (${prof.posts.length}) закреплены выше в Ленте и Топе.` : 'Пост закреплён выше в Ленте и Топе.'}</p>
          <div className={s.tipGrid} data-testid="promo-grid">
            {(promoFor === 'profile' ? tiers.profile : tiers.post).map((x) => (
              <button key={x.hours} type="button" className={`${s.tipTile} ${s.promoTile} ${x.hours === lastPromo ? s.promoTileOn : ''}`} data-testid={`promo-${x.hours}`} onClick={() => void promo(promoFor, x.hours)}>
                <span className={s.tipHours}>{x.hours} ч</span>
                <span className={s.tipStars}>{x.stars}⭐</span>
              </button>
            ))}
          </div>
          <p className={s.tipNote}>Звёзды идут в Reshaps. Буст не продлевает жизнь поста.</p>
        </BottomSheet>
      ) : null}
      {prof.admin ? (
        <button type="button" className={s.adminBtn} data-testid="admin-open" onClick={() => { hapticPress(); setAdminOpen(true) }}>
          🛠 Тест-панель
        </button>
      ) : null}
      {adminOpen ? <AdminPanel onClose={() => setAdminOpen(false)} onChanged={() => void reload().then((r) => r && etherApi<EtherState>('/api/ether').then(onFeed)).catch(() => {})} toast={showToast} /> : null}
      {sharePost ? <ShareSheet post={sharePost} onClose={() => setSharePost(null)} toast={showToast} /> : null}
    </div>
  )
}
