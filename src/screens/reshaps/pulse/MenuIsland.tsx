/** Меню «…» на карточке — плавающий островок, как пикер реакций: вырастает из кнопки на пружине, сворачивается обратно.
 *  Пункт с `sub` открывает вложенный список (например, причины жалобы) прямо в островке. */
import { ChevronLeft } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { hapticImpact, hapticSelect, useBackButton } from '../../../lib/telegram.ts'
import { menuPlacement } from './format.ts'
import { reducedMotion } from './fx.tsx'
import s from './pulse.module.css'

export type MenuItem = {
  id: string
  label: string
  icon?: ReactNode
  danger?: boolean
  hint?: string
  sub?: { title: string; items: MenuItem[] }
  onClick?: () => void
}

const ROW = 44
const PAD = 6
const WIDTH = 248

function safeInset(name: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name)
  return Number.parseFloat(v) || 0
}

export function MenuIsland({ anchor, items, onClose }: { anchor: HTMLElement; items: MenuItem[]; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [phase, setPhase] = useState<'in' | 'out'>('in')
  const [page, setPage] = useState<{ title: string; items: MenuItem[] } | null>(null)
  const list = page ? page.items : items
  const rows = list.length + (page ? 1 : 0)
  const hintRows = list.some((x) => x.hint) ? 1 : 0
  const height = rows * ROW + PAD * 2 + hintRows * 18
  const place = useCallback(() => {
    const r = anchor.getBoundingClientRect()
    return menuPlacement(
      { left: r.left, top: r.top, width: r.width, height: r.height },
      { width: window.innerWidth, height: window.innerHeight },
      { width: WIDTH, height },
      safeInset('--tg-safe-area-inset-top') + safeInset('--tg-content-safe-area-inset-top'),
      safeInset('--tg-safe-area-inset-bottom'),
    )
  }, [anchor, height])
  const [pos, setPos] = useState(place)
  const closing = useRef(false)

  const close = useCallback((then?: () => void) => {
    if (closing.current) return
    closing.current = true
    setPhase('out')
    window.setTimeout(() => {
      onClose()
      then?.()
    }, reducedMotion() ? 0 : 190)
  }, [onClose])

  useLayoutEffect(() => setPos(place()), [place])
  useEffect(() => {
    hapticImpact('light')
    const outside = (e: Event) => {
      const t = e.target as Node | null
      if (t && (box.current?.contains(t) || anchor.contains(t))) return
      close()
    }
    const away = () => close()
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('scroll', away, { capture: true, passive: true })
    window.addEventListener('resize', away)
    window.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('scroll', away, true)
      window.removeEventListener('resize', away)
      window.removeEventListener('keydown', key)
    }
  }, [anchor, close])
  useBackButton(true, () => (page ? setPage(null) : close()))

  return createPortal(
    <div
      ref={box}
      className={`${s.mIsland} ${phase === 'out' ? s.rIslandOut : ''} ${pos.below ? s.rIslandBelow : ''}`}
      style={{ left: pos.left, top: pos.top, width: pos.width, transformOrigin: `${pos.originX}px ${pos.below ? 0 : height}px` }}
      role="menu"
      aria-label={page?.title ?? 'Меню поста'}
      data-testid="menu-island"
    >
      <div key={page?.title ?? 'root'} className={s.mPage}>
        {page ? (
          <button type="button" className={`${s.mRow} ${s.mBack}`} data-testid="menu-back" onClick={() => { hapticSelect(); setPage(null) }}>
            <ChevronLeft size={18} strokeWidth={2} />
            <span>{page.title}</span>
          </button>
        ) : null}
        {list.map((it, i) => (
          <button
            key={it.id}
            type="button"
            role="menuitem"
            className={`${s.mRow} ${it.danger ? s.mDanger : ''}`}
            style={{ animationDelay: `${30 + i * 22}ms` }}
            data-testid={`menu-${it.id}`}
            onClick={() => {
              if (closing.current) return
              hapticSelect()
              if (it.sub) return setPage(it.sub)
              close(it.onClick)
            }}
          >
            <span className={s.mLabel}>
              {it.label}
              {it.hint ? <small className={s.mHint}>{it.hint}</small> : null}
            </span>
            {it.icon ? <span className={s.mIco} aria-hidden>{it.icon}</span> : null}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  )
}
