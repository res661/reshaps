/** Плавающий островок: только плюс, пружинный press и морф в шторку поста. */
import { Plus } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { hapticPress } from '../../../lib/telegram.ts'
import s from './pulse.module.css'

export function Island({ hidden, quiet, onCompose }: { hidden?: boolean; quiet?: boolean; onCompose: (origin: DOMRect) => void }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [pressed, setPressed] = useState(false)
  if (hidden) return null
  return (
    <div className={`${s.islandWrap} ${quiet ? s.islandQuiet : ''}`}>
      <button
        ref={ref}
        type="button"
        className={`${s.island} ${pressed ? s.islandPressed : ''}`}
        data-testid="island"
        aria-label="Написать"
        onPointerDown={() => {
          setPressed(true)
          hapticPress()
        }}
        onPointerUp={() => setPressed(false)}
        onPointerCancel={() => setPressed(false)}
        onClick={() => {
          const r = ref.current?.getBoundingClientRect()
          onCompose(r ?? new DOMRect(window.innerWidth / 2 - 32, window.innerHeight - 96, 64, 64))
        }}
      >
        <Plus size={28} strokeWidth={2.4} />
      </button>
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
          borderRadius: 32,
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
