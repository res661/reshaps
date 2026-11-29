/** Островок реакций над пилюлей, как пикер реакций в Telegram iOS: вырастает из пилюли на пружине и сворачивается обратно. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { EtherReaction } from '../../../lib/etherApi.ts'
import { hapticImpact, hapticSelect, useBackButton } from '../../../lib/telegram.ts'
import { islandPlacement } from './format.ts'
import { reducedMotion } from './fx.tsx'
import s from './pulse.module.css'

const ITEM = 44
const PAD = 6
const H = ITEM + PAD * 2

export function ReactIsland({
  anchor,
  items,
  tone,
  onPick,
  onClose,
}: {
  anchor: HTMLElement
  items: EtherReaction[]
  tone: 'pos' | 'neg' | 'all'
  onPick: (r: EtherReaction) => void
  onClose: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [phase, setPhase] = useState<'in' | 'out'>('in')
  const [picked, setPicked] = useState<string | null>(null)
  const [pos, setPos] = useState(() => place())
  const closing = useRef(false)

  function place() {
    const r = anchor.getBoundingClientRect()
    return islandPlacement(
      { left: r.left, top: r.top, width: r.width, height: r.height },
      { width: window.innerWidth, height: window.innerHeight },
      { width: items.length * ITEM + PAD * 2, height: H },
    )
  }

  const close = useCallback((then?: () => void) => {
    if (closing.current) return
    closing.current = true
    setPhase('out')
    window.setTimeout(() => {
      onClose()
      then?.()
    }, reducedMotion() ? 0 : 200)
  }, [onClose])

  useLayoutEffect(() => setPos(place()), []) // eslint-disable-line react-hooks/exhaustive-deps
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
  useBackButton(true, () => close())

  return createPortal(
    <div
      ref={box}
      className={`${s.rIsland} ${phase === 'out' ? s.rIslandOut : ''} ${pos.below ? s.rIslandBelow : ''} ${tone === 'neg' ? s.rIslandNeg : ''}`}
      style={{ left: pos.left, top: pos.top, width: pos.width, transformOrigin: `${pos.originX}px ${pos.below ? 0 : H}px` }}
      role="menu"
      aria-label="Реакции"
      data-testid="react-island"
    >
      <div className={s.reactPicker} data-testid="react-picker">
        {items.map((r, i) => (
          <button
            key={r.emoji}
            type="button"
            role="menuitem"
            className={`${s.rItem} ${r.mine ? s.rItemOn : ''} ${picked === r.emoji ? s.rItemPicked : ''}`}
            style={{ animationDelay: `${40 + i * 28}ms` }}
            data-testid={`island-${r.emoji}`}
            aria-label={r.paid ? `${r.emoji} за ${r.stars}⭐` : r.emoji}
            onPointerEnter={(e) => { if (e.pointerType === 'touch') hapticSelect() }}
            onClick={() => {
              if (closing.current) return
              setPicked(r.emoji)
              window.setTimeout(() => close(() => onPick(r)), reducedMotion() ? 0 : 140)
            }}
          >
            <span className={s.rEmo}>{r.emoji}</span>
            {r.paid ? <span className={s.rStars}>{r.stars}⭐</span> : null}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  )
}
