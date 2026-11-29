/** Плавающий островок: колокольчик, плюс (морф в композер) и аватар в одной iOS-капсуле. */
import { Bell, Plus } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { hapticPress } from '../../../lib/telegram.ts'
import s from './pulse.module.css'

export function Island({
  hidden,
  quiet,
  unread = 0,
  face,
  onCompose,
  onBell,
  onProfile,
}: {
  hidden?: boolean
  quiet?: boolean
  unread?: number
  face: ReactNode
  onCompose: (origin: DOMRect) => void
  onBell: () => void
  onProfile: () => void
}) {
  const plusRef = useRef<HTMLButtonElement>(null)
  const [pressed, setPressed] = useState<'bell' | 'plus' | 'me' | null>(null)
  if (hidden) return null

  function press(slot: 'bell' | 'plus' | 'me') {
    setPressed(slot)
    hapticPress()
  }

  return (
    <div className={`${s.islandWrap} ${quiet ? s.islandQuiet : ''}`}>
      <div className={s.island} data-testid="island">
        <button
          type="button"
          className={`${s.islandSlot} ${pressed === 'bell' ? s.islandSlotPressed : ''}`}
          data-testid="island-bell"
          aria-label="Уведомления"
          onPointerDown={() => press('bell')}
          onPointerUp={() => setPressed(null)}
          onPointerCancel={() => setPressed(null)}
          onClick={onBell}
        >
          <Bell size={22} strokeWidth={1.7} />
          {unread ? <i className={s.islandBadge}>{unread > 99 ? '99+' : unread}</i> : null}
        </button>
        <button
          ref={plusRef}
          type="button"
          className={`${s.islandSlot} ${s.islandPlus} ${pressed === 'plus' ? s.islandSlotPressed : ''}`}
          data-testid="island-plus"
          aria-label="Написать"
          onPointerDown={() => press('plus')}
          onPointerUp={() => setPressed(null)}
          onPointerCancel={() => setPressed(null)}
          onClick={() => {
            const r = plusRef.current?.getBoundingClientRect()
            onCompose(r ?? new DOMRect(window.innerWidth / 2 - 28, window.innerHeight - 96, 56, 56))
          }}
        >
          <Plus size={26} strokeWidth={2.2} />
        </button>
        <button
          type="button"
          className={`${s.islandSlot} ${pressed === 'me' ? s.islandSlotPressed : ''}`}
          data-testid="island-me"
          aria-label="Профиль"
          onPointerDown={() => press('me')}
          onPointerUp={() => setPressed(null)}
          onPointerCancel={() => setPressed(null)}
          onClick={onProfile}
        >
          {face}
        </button>
      </div>
    </div>
  )
}

export function MorphSheet({
  open,
  origin,
  title,
  onClose,
  children,
}: {
  open: boolean
  origin?: DOMRect | null
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const panel = useRef<HTMLDivElement>(null)
  const backdrop = useRef<HTMLButtonElement>(null)
  const [shown, setShown] = useState(false)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    if (!open) {
      setExpanded(false)
      const wait = window.setTimeout(() => setShown(false), 420)
      return () => window.clearTimeout(wait)
    }
    setShown(true)
    const id = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => setExpanded(true))
    })
    return () => window.cancelAnimationFrame(id)
  }, [open])

  useEffect(() => {
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  if (!shown && !open) return null

  const o = origin
  const style: CSSProperties | undefined =
    o && !expanded
      ? {
          left: o.left,
          top: o.top,
          width: o.width,
          height: o.height,
          borderRadius: 26,
          right: 'auto',
          bottom: 'auto',
        }
      : undefined

  return createPortal(
    <div className={s.morphRoot} data-testid="compose-morph">
      <button
        ref={backdrop}
        type="button"
        className={`${s.morphBack} ${expanded ? s.morphBackOn : ''}`}
        aria-label="Закрыть"
        onClick={onClose}
      />
      <div ref={panel} className={`${s.morphPanel} ${expanded ? s.morphPanelOpen : ''}`} style={style}>
        <div className={s.morphHandle} aria-hidden />
        <div className={s.morphTitle}>{title}</div>
        <div className={s.morphBody}>{children}</div>
      </div>
    </div>,
    document.body,
  )
}
