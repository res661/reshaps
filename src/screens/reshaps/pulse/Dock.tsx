/** Плавающая капсула: свайп 1:1 и пружинный snap. По умолчанию один раздел — Рестайм. */
import { Bell, Orbit, PenLine, Users } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent as PE, type ReactNode } from 'react'
import { hapticPress } from '../../../lib/telegram.ts'
import s from './pulse.module.css'

export type DockTab = 'friends' | 'ether'

const TAB_W = 64
const BELL_DOCK = 52
const BELL_TAB = 64
const ICON = 44
const COMPOSE_DOCK = 44
const COMPOSE_TAB = 64
const GAP = 4
const PAD = 8
const TABS_X = 0

type Props = {
  tab: DockTab
  onTab: (t: DockTab) => void
  friends?: boolean
  unread?: number
  onBell: () => void
  onCompose: () => void
  onMe: (origin: { x: number; y: number }) => void
  me: ReactNode
  hidden?: boolean
}

export function Dock({ tab, onTab, friends = false, unread = 0, onBell, onCompose, onMe, me, hidden }: Props) {
  const hiddenTabs = friends ? 2 : 1
  const dockOff = -(TAB_W * hiddenTabs + GAP * hiddenTabs)

  const [mode, setMode] = useState<'dock' | 'tabs'>('dock')
  const [x, setX] = useState(dockOff)
  const xRef = useRef(x)
  const modeRef = useRef(mode)
  const drag = useRef<{ px: number; start: number; lastX: number; lastT: number; v: number } | null>(null)
  const raf = useRef(0)
  const dragged = useRef(false)

  useEffect(() => {
    xRef.current = x
  }, [x])
  useEffect(() => {
    modeRef.current = mode
  }, [mode])
  useEffect(() => () => cancelAnimationFrame(raf.current), [])

  const maxX = TABS_X
  const minX = dockOff
  const progress = clamp((x - minX) / (maxX - minX || 1), 0, 1)
  const bellW = BELL_DOCK + (BELL_TAB - BELL_DOCK) * progress
  const composeW = COMPOSE_DOCK + (COMPOSE_TAB - COMPOSE_DOCK) * progress
  const width =
    PAD * 2 +
    (1 - progress) * (BELL_DOCK + COMPOSE_DOCK + ICON + GAP * 2) +
    progress * ((friends ? TAB_W * 2 : TAB_W) + bellW + composeW + ICON + GAP * (friends ? 4 : 3))

  function setBoth(nx: number, next?: 'dock' | 'tabs') {
    xRef.current = nx
    setX(nx)
    if (next) {
      modeRef.current = next
      setMode(next)
    }
  }

  function springTo(target: number, next: 'dock' | 'tabs') {
    cancelAnimationFrame(raf.current)
    let v = 0
    let cur = xRef.current
    const k = 260
    const d = 20
    let last = performance.now()
    const step = (t: number) => {
      const dt = Math.min(0.032, (t - last) / 1000)
      last = t
      const a = -k * (cur - target) - d * v
      v += a * dt
      cur += v * dt
      setBoth(cur)
      if (Math.abs(cur - target) < 0.5 && Math.abs(v) < 12) {
        setBoth(target, next)
        return
      }
      raf.current = requestAnimationFrame(step)
    }
    raf.current = requestAnimationFrame(step)
  }

  function onPointerDown(e: PE<HTMLDivElement>) {
    cancelAnimationFrame(raf.current)
    dragged.current = false
    drag.current = { px: e.clientX, start: xRef.current, lastX: e.clientX, lastT: performance.now(), v: 0 }
  }

  function onPointerMove(e: PE<HTMLDivElement>) {
    const d = drag.current
    if (!d) return
    if (!dragged.current) {
      if (Math.abs(e.clientX - d.px) < 10) return
      dragged.current = true
      try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* already */ }
    }
    const now = performance.now()
    const dx = e.clientX - d.px
    const nx = clamp(d.start + dx, minX - 28, maxX + 28)
    const dt = Math.max(1, now - d.lastT)
    d.v = ((e.clientX - d.lastX) / dt) * 1000
    d.lastX = e.clientX
    d.lastT = now
    setBoth(nx)
  }

  function onPointerUp() {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (!dragged.current) {
      setBoth(modeRef.current === 'tabs' ? maxX : minX)
      return
    }
    const cur = xRef.current
    const mid = (minX + maxX) / 2
    const goTabs = d.v > 420 || (d.v > -220 && cur > mid)
    hapticPress()
    springTo(goTabs ? maxX : minX, goTabs ? 'tabs' : 'dock')
  }

  if (hidden) return null

  return (
    <div className={s.dockWrap}>
      <div
        className={s.dock}
        data-testid="dock"
        data-mode={mode}
        style={{ width }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div className={s.track} style={{ transform: `translate3d(${x}px,0,0)` }}>
          {friends ? (
            <button
              type="button"
              className={`${s.tabItem} ${tab === 'friends' ? s.tabOn : ''}`}
              style={{ width: TAB_W }}
              onClick={() => { if (dragged.current) return; hapticPress(); onTab('friends') }}
            >
              <Users size={22} strokeWidth={tab === 'friends' ? 2 : 1.5} />
              Друзья
            </button>
          ) : null}
          <button
            type="button"
            className={`${s.tabItem} ${tab === 'ether' ? s.tabOn : ''}`}
            style={{ width: TAB_W }}
            onClick={() => { if (dragged.current) return; hapticPress(); onTab('ether') }}
          >
            <Orbit size={22} strokeWidth={tab === 'ether' ? 2 : 1.5} />
            Рестайм
          </button>
          <button
            type="button"
            className={`${s.tabItem} ${s.bellSlot}`}
            style={{ width: bellW }}
            onClick={() => { if (dragged.current) return; hapticPress(); onBell() }}
            aria-label="Активность"
          >
            <Bell size={22} strokeWidth={1.5} fill="none" />
            <span style={{ opacity: progress, height: 10, overflow: 'hidden' }}>Активность</span>
            {unread ? <em className={s.unread}>{unread > 9 ? '9+' : unread}</em> : null}
          </button>
          <button
            type="button"
            className={s.tabItem}
            style={{ width: composeW, padding: 0 }}
            aria-label="Написать"
            onClick={() => { if (dragged.current) return; hapticPress(); onCompose() }}
          >
            <PenLine size={22} strokeWidth={1.5} />
            <span style={{ opacity: progress, height: 10, overflow: 'hidden' }}>Написать</span>
          </button>
          <button
            type="button"
            className={s.dockBtn}
            style={{ width: ICON, padding: 0, minWidth: ICON }}
            aria-label="Мой статус"
            onClick={(e) => {
              if (dragged.current) return
              hapticPress()
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
              onMe({ x: r.left + r.width / 2, y: r.top })
            }}
          >
            {me}
          </button>
        </div>
      </div>
    </div>
  )
}

function clamp(n: number, a: number, b: number) {
  return Math.max(a, Math.min(b, n))
}
