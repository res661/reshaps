/** v24: шеринг поста (сторис / чат / картинка / «спаси меня») и экран друга, пришедшего по ссылке. */
import { CircleFadingPlus, Download, EyeOff, Link, LifeBuoy, Send, Star } from 'lucide-react'
import { useEffect, useState } from 'react'
import { BottomSheet } from '../../../components/BottomSheet.tsx'
import type { EtherPost } from '../../../lib/etherApi.ts'
import { etherApi } from '../../../lib/etherApi.ts'
import { copyText, hapticPress, hapticSelect, hapticSuccess, openStarsInvoice, saveImage, shareStory } from '../../../lib/telegram.ts'
import { shareViaBot } from '../../../lib/shareViaBot.ts'
import { leftLabel } from './format.ts'
import { readPref, writePref } from './cache.ts'
import s from './share.module.css'

export type ShareInfo = {
  story: string
  storyTeaser: string
  preview: string
  page: string
  pageTeaser: string
  deep: string
  startapp: string | null
  left: string
  anon: boolean
  mine: boolean
  inviteText: string
  shareText: string
}

export function plural(n: number, forms: [string, string, string]) {
  const a = Math.abs(n) % 100
  const b = a % 10
  if (a > 10 && a < 20) return forms[2]
  if (b > 1 && b < 5) return forms[1]
  if (b === 1) return forms[0]
  return forms[2]
}

export type Urgency = 'blue' | 'amber' | 'red'
export function urgencyOf(leftMs: number): Urgency {
  if (leftMs < 15 * 60_000) return 'red'
  if (leftMs < 60 * 60_000) return 'amber'
  return 'blue'
}

export { deepPostId } from './format.ts'

type Toast = (msg: string, tone?: 'success' | 'error') => void

export function ShareSheet({ post, onClose, toast }: { post: EtherPost; onClose: () => void; toast: Toast }) {
  const [info, setInfo] = useState<ShareInfo | null>(null)
  const [err, setErr] = useState(false)
  const [teaser, setTeaser] = useState(() => post.author.kind === 'anon' && readPref('teaser') !== 0)
  useEffect(() => {
    let off = false
    etherApi<ShareInfo>('/api/ether/share', { id: post.id }).then((x) => !off && setInfo(x)).catch(() => !off && setErr(true))
    return () => {
      off = true
    }
  }, [post.id])

  const img = info ? (teaser ? info.storyTeaser : info.story) : null
  const page = info ? (teaser ? info.pageTeaser : info.page) : ''
  const target = info ? (info.startapp ?? info.deep) : ''

  const toStory = () => {
    if (!info || !img) return
    hapticPress()
    const r = shareStory(img, teaser ? 'Открой, пока не исчез ⏳' : info.shareText, { url: target, name: 'Открыть пост' })
    if (r === 'unsupported') {
      void saveImage(img, 'restime-story.png')
      toast('Сторис недоступны — картинка сохранена', 'success')
    }
    onClose()
  }
  // в чат — сообщением via @бот (карточка поста + кнопка), голая ссылка у незнакомца не кликается
  const viaBot = async (mode: 'chat' | 'teaser' | 'invite', text: string) => {
    let prep: { prepared: string | null; query: string } = { prepared: null, query: '' }
    try {
      prep = await etherApi<{ prepared: string | null; query: string }>('/api/ether/prepare', { id: post.id, mode })
    } catch {
      /* нет связи — уйдём в t.me/share/url */
    }
    return shareViaBot({ ...prep, link: page, text })
  }
  const toChat = () => {
    if (!info) return
    hapticPress()
    void viaBot(teaser ? 'teaser' : 'chat', teaser ? 'Открой, пока не исчез ⏳' : info.shareText)
    onClose()
  }
  const invite = () => {
    if (!info) return
    hapticPress()
    void viaBot('invite', info.inviteText)
    onClose()
  }
  const save = async () => {
    if (!img) return
    hapticPress()
    const r = await saveImage(img, 'restime-story.png')
    toast(r === 'saved' ? 'Картинка сохранена' : 'Картинка открыта — сохрани её', 'success')
  }
  const copy = async () => {
    if (!info) return
    hapticSelect()
    const ok = await copyText(target)
    toast(ok ? 'Ссылка скопирована' : 'Не удалось скопировать', ok ? 'success' : 'error')
  }

  const left = Math.max(0, post.expiresAt - Date.now())
  return (
    <BottomSheet open title="Поделиться" onClose={onClose}>
      <div className={s.wrap} data-testid="share-sheet">
        <div className={s.preview}>
          {img ? <img key={img} className={s.story} src={img} alt="" data-testid="share-preview" /> : <div className={`${s.story} ${s.storySkel}`}>{err ? 'Нет связи' : ''}</div>}
        </div>
        {post.author.kind === 'anon' ? (
          <label className={s.switchRow} data-testid="teaser-toggle">
            <EyeOff size={20} strokeWidth={1.75} className={s.rowIco} />
            <span className={s.rowText}>
              <span>Интрига</span>
              <small>Видно только начало текста</small>
            </span>
            <input
              type="checkbox"
              className={s.switch}
              checked={teaser}
              onChange={(e) => {
                hapticSelect()
                setTeaser(e.target.checked)
                writePref('teaser', e.target.checked ? 1 : 0)
              }}
            />
          </label>
        ) : null}
        {post.author.mine ? (
          <button type="button" className={s.invite} data-testid="share-invite" disabled={!info} onClick={invite}>
            <LifeBuoy size={20} strokeWidth={2} />
            <span>Попросить спасти</span>
            <small>исчезнет через {leftLabel(left)}</small>
          </button>
        ) : null}
        <div className={s.list}>
          <button type="button" className={s.row} data-testid="share-story" disabled={!info} onClick={toStory}>
            <span className={`${s.badge} ${s.bStory}`}><CircleFadingPlus size={18} strokeWidth={2} /></span>В историю
          </button>
          <button type="button" className={s.row} data-testid="share-chat" disabled={!info} onClick={toChat}>
            <span className={`${s.badge} ${s.bChat}`}><Send size={17} strokeWidth={2} /></span>Отправить в чат
          </button>
          <button type="button" className={s.row} data-testid="share-save" disabled={!info} onClick={save}>
            <span className={`${s.badge} ${s.bSave}`}><Download size={18} strokeWidth={2} /></span>Сохранить картинку
            <small className={s.rowHint}>для TikTok и Reels</small>
          </button>
          <button type="button" className={s.row} data-testid="share-copy" disabled={!info} onClick={copy}>
            <span className={`${s.badge} ${s.bCopy}`}><Link size={17} strokeWidth={2} /></span>Скопировать ссылку
          </button>
        </div>
      </div>
    </BottomSheet>
  )
}

/** Экран друга: пост открыт сразу, главная кнопка — «Спасти». */
export function LandingSheet({
  id,
  stars,
  starsPerHour,
  onClose,
  onSaved,
  onShowInFeed,
  toast,
}: {
  id: string
  stars: number
  starsPerHour: number
  onClose: () => void
  onSaved: () => void
  onShowInFeed: (id: string) => void
  toast: Toast
}) {
  const [post, setPost] = useState<EtherPost | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [, setTick] = useState(0)
  useEffect(() => {
    let off = false
    etherApi<{ post: EtherPost | null }>(`/api/ether/one?id=${encodeURIComponent(id)}`)
      .then((r) => !off && setPost(r.post))
      .catch(() => !off && setPost(null))
    const t = window.setInterval(() => setTick((n) => n + 1), 1000)
    return () => {
      off = true
      window.clearInterval(t)
    }
  }, [id])

  const left = post ? Math.max(0, post.expiresAt - Date.now()) : 0
  const gone = post === null || (post && left <= 0)
  const total = post ? Math.max(1, post.expiresAt - post.createdAt) : 1
  const urg = urgencyOf(left)
  const hours = Math.max(1, Math.floor(stars / starsPerHour))

  const save = async () => {
    if (!post || busy) return
    hapticPress()
    setBusy(true)
    try {
      const inv = await etherApi<{ url: string }>('/api/ether/tip', { id: post.id, stars })
      const st = await openStarsInvoice(inv.url)
      if (st === 'paid') {
        hapticSuccess()
        writePref('tip', stars)
        const r = await etherApi<{ post: EtherPost | null }>(`/api/ether/one?id=${encodeURIComponent(post.id)}`)
        setPost(r.post)
        toast(`Ты спас пост · +${hours} ч`, 'success')
        onSaved()
      }
    } catch {
      toast('Не получилось — попробуй ещё раз', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet open onClose={onClose}>
      <div className={s.land} data-testid="landing">
        {post === undefined ? (
          <div className={s.landSkel} />
        ) : gone ? (
          <div className={s.goneBox} data-testid="landing-gone">
            <img className={s.goneLogo} src="/logo-mark.png" alt="Reshaps" />
            <h2>Пост уже исчез</h2>
            <p>Здесь всё живёт недолго.</p>
            <button type="button" className={s.cta} onClick={onClose}>Открыть ленту</button>
          </div>
        ) : (
          <>
            <div className={`${s.timer} ${s[urg]}`} data-testid="landing-timer">
              <span className={s.timerLabel}><img className={s.landLogo} src="/logo-mark.png" alt="" />Исчезнет через</span>
              <span className={s.timerValue}>{leftLabel(left)}</span>
            </div>
            <div className={s.bar}><i className={s[urg]} style={{ width: `${Math.max(3, Math.min(100, (left / total) * 100))}%` }} /></div>
            <article className={s.card}>
              <header className={s.cardHead}>
                {post.author.kind === 'anon' ? <span className={`${s.ava} ${s.avaAnon}`}>?</span> : post.author.photoUrl ? <img className={s.ava} src={post.author.photoUrl} alt="" /> : <span className={s.ava} style={{ background: `linear-gradient(135deg, ${post.author.colors?.[0] ?? '#0a84ff'}, ${post.author.colors?.[1] ?? '#5e5ce6'})` }}>{(post.author.letter || 'Р')}</span>}
                <span className={s.cardWho}>
                  <b>{post.author.kind === 'anon' ? 'Аноним' : post.author.title}</b>
                  <small>{post.author.kind === 'anon' ? 'Анонимный пост' : 'в Рестайме'}</small>
                </span>
              </header>
              {post.photo ? <img className={s.cardPhoto} src={post.photo} alt="" /> : null}
              {post.text ? <p className={s.cardText}>{post.text}</p> : null}
              {post.saves || post.burns ? (
                <div className={s.stats}>
                  {post.saves ? <span className={s.chipSave}>⭐ спасли {post.saves} {plural(post.saves, ['раз', 'раза', 'раз'])}</span> : null}
                  {post.burns ? <span className={s.chipBurn}>🔥 сожгли {post.burns} {plural(post.burns, ['раз', 'раза', 'раз'])}</span> : null}
                </div>
              ) : null}
            </article>
            <button type="button" className={s.save} data-testid="landing-save" disabled={busy} onClick={save}>
              <Star size={20} strokeWidth={2} fill="currentColor" />
              <span>Спасти · +{hours} ч</span>
              <small>{stars} ⭐</small>
            </button>
            <button type="button" className={s.textBtn} onClick={() => onShowInFeed(post.id)}>Смотреть в ленте</button>
          </>
        )}
      </div>
    </BottomSheet>
  )
}
