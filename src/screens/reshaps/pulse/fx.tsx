/** Эффекты Рестайма: числа-«барабаны», частицы, FLIP-перестройка, pull-to-refresh, скелетоны. Всё уважает prefers-reduced-motion. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { compactCount } from './format.ts'
import s from './pulse.module.css'

export function reducedMotion() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/** Счётчик, который прокручивается как барабан при изменении. */
export function RollCount({ value, className }: { value: number; className?: string }) {
  const text = value ? compactCount(value) : ''
  const prev = useRef(text)
  const dir = useRef<'up' | 'down'>('up')
  const last = useRef(value)
  const [old, setOld] = useState<string | null>(null)
  useEffect(() => {
    if (text === prev.current) return
    dir.current = value >= last.current ? 'up' : 'down'
    last.current = value
    if (reducedMotion()) {
      prev.current = text
      return
    }
    setOld(prev.current)
    prev.current = text
    const t = window.setTimeout(() => setOld(null), 420)
    return () => window.clearTimeout(t)
  }, [text, value])
  if (!text && !old) return null
  return (
    <span className={`${s.roll} ${className ?? ''}`} data-testid="roll">
      {old !== null ? <span key={`o${old}`} className={`${s.rollOld} ${dir.current === 'up' ? s.rollUp : s.rollDown}`} aria-hidden>{old}</span> : null}
      <span key={`n${text}`} className={old !== null ? `${s.rollNew} ${dir.current === 'up' ? s.rollUp : s.rollDown}` : undefined}>{text}</span>
    </span>
  )
}

/** Маленький взрыв частиц из центра элемента: реакции (цветные точки) или угольки (вверх). */
export function Burst({ kind, seed }: { kind: 'heart' | 'neg' | 'ember' | 'star'; seed: number }) {
  if (!seed || reducedMotion()) return null
  const palette =
    kind === 'heart' ? ['#ff2d55', '#ff375f', '#ff9500', '#ffcc00']
      : kind === 'neg' ? ['#ff3b30', '#8e8e93', '#af52de', '#ff9500']
        : kind === 'star' ? ['#ffcc00', '#ff9f0a', '#34c759']
          : ['#ff9f0a', '#ff3b30', '#ffcc00', '#ff6b00']
  const n = kind === 'ember' ? 14 : 9
  return (
    <span key={seed} className={`${s.burst} ${kind === 'ember' ? s.burstEmber : ''}`} aria-hidden data-testid="burst">
      {Array.from({ length: n }, (_, i) => {
        const a = kind === 'ember' ? -Math.PI / 2 + (i / (n - 1) - 0.5) * 2.2 + Math.sin(seed + i) * 0.2 : (i / n) * Math.PI * 2 + (seed % 7) * 0.3
        const d = kind === 'ember' ? 26 + ((i * 37 + seed) % 22) : 18 + ((i * 13 + seed) % 10)
        const style = {
          '--dx': `${Math.cos(a) * d}px`,
          '--dy': `${Math.sin(a) * d}px`,
          '--c': palette[i % palette.length],
          '--sz': `${kind === 'ember' ? 2 + (i % 3) : 3 + (i % 2)}px`,
          animationDelay: `${kind === 'ember' ? (i % 5) * 40 : 0}ms`,
        } as CSSProperties
        return <i key={i} style={style} />
      })}
    </span>
  )
}

/** FLIP: когда порядок карточек меняется (переключили сортировку, пришёл новый пост), карточки плавно едут на новые места. */
export function useFlip(container: RefObject<HTMLElement | null>, order: string) {
  const tops = useRef(new Map<string, number>())
  useLayoutEffect(() => {
    const root = container.current
    if (!root) return
    const els = [...root.querySelectorAll<HTMLElement>('[data-pid]')]
    const next = new Map<string, number>()
    for (const el of els) next.set(el.dataset.pid!, el.getBoundingClientRect().top + window.scrollY)
    if (tops.current.size && !reducedMotion()) {
      for (const el of els) {
        const was = tops.current.get(el.dataset.pid!)
        const now = next.get(el.dataset.pid!)
        if (was == null || now == null) continue
        const dy = was - now
        if (Math.abs(dy) < 2) continue
        el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], {
          duration: 560,
          easing: 'cubic-bezier(0.22, 1.12, 0.36, 1)',
        })
      }
    }
    tops.current = next
  }, [container, order])
}

/** Pull-to-refresh: тянем ленту вниз от самого верха — появляется кольцо, отпускаем — обновляем. */
export function usePullToRefresh(onRefresh: () => Promise<unknown>) {
  const [pull, setPull] = useState(0)
  const [busy, setBusy] = useState(false)
  const start = useRef<number | null>(null)
  const pullRef = useRef(0)
  useEffect(() => {
    const MAX = 96
    const down = (e: TouchEvent) => {
      if (window.scrollY > 0 || busy || document.body.style.overflow === 'hidden') return
      start.current = e.touches[0]!.clientY
    }
    const move = (e: TouchEvent) => {
      if (start.current == null) return
      const dy = e.touches[0]!.clientY - start.current
      if (dy <= 0) {
        pullRef.current = 0
        setPull(0)
        return
      }
      const v = Math.min(MAX, dy * 0.5)
      pullRef.current = v
      setPull(v)
    }
    const up = () => {
      if (start.current == null) return
      start.current = null
      if (pullRef.current >= 64) {
        setBusy(true)
        setPull(56)
        void onRefresh().finally(() => {
          window.setTimeout(() => {
            setBusy(false)
            setPull(0)
            pullRef.current = 0
          }, 350)
        })
      } else {
        setPull(0)
        pullRef.current = 0
      }
    }
    window.addEventListener('touchstart', down, { passive: true })
    window.addEventListener('touchmove', move, { passive: true })
    window.addEventListener('touchend', up)
    window.addEventListener('touchcancel', up)
    return () => {
      window.removeEventListener('touchstart', down)
      window.removeEventListener('touchmove', move)
      window.removeEventListener('touchend', up)
      window.removeEventListener('touchcancel', up)
    }
  }, [busy, onRefresh])
  return { pull, busy }
}

export function PullIndicator({ pull, busy }: { pull: number; busy: boolean }) {
  const p = Math.min(1, pull / 64)
  const C = 2 * Math.PI * 9
  return (
    <div className={s.ptr} style={{ height: pull, opacity: pull ? 1 : 0 }} aria-hidden data-testid="ptr">
      <svg className={`${s.ptrRing} ${busy ? s.ptrSpin : ''}`} width="26" height="26" viewBox="0 0 26 26" style={{ transform: busy ? undefined : `rotate(${p * 270}deg) scale(${0.6 + p * 0.4})` }}>
        <circle cx="13" cy="13" r="9" fill="none" stroke="var(--p-line)" strokeWidth="2.4" />
        <circle cx="13" cy="13" r="9" fill="none" stroke="var(--p-text)" strokeWidth="2.4" strokeLinecap="round" strokeDasharray={`${busy ? C * 0.28 : C * p * 0.82} ${C}`} transform="rotate(-90 13 13)" />
      </svg>
    </div>
  )
}

export function SkeletonCard({ i = 0 }: { i?: number }) {
  return (
    <div className={s.skelCard} style={{ animationDelay: `${i * 90}ms` } as CSSProperties} data-testid="skeleton">
      <div className={s.skelRow}>
        <span className={s.skelAv} />
        <span className={s.skelLines}>
          <span className={s.skelLine} style={{ width: '42%' }} />
          <span className={s.skelLine} style={{ width: '28%', height: 9 }} />
        </span>
      </div>
      <span className={s.skelLine} style={{ width: '92%', height: 12 }} />
      <span className={s.skelLine} style={{ width: '70%', height: 12 }} />
      <span className={s.skelLine} style={{ width: '100%', height: 3, marginTop: 14 }} />
    </div>
  )
}

/* ───────── v26 · производительность ───────── */

/** Слабое устройство: мало памяти/ядер или «уменьшить движение». Тогда эффекты проще (без blur/частиц), анимации те же. */
export function lowEnd(): boolean {
  if (typeof navigator === 'undefined') return false
  const nav = navigator as Navigator & { deviceMemory?: number }
  return reducedMotion() || (nav.deviceMemory !== undefined && nav.deviceMemory <= 4) || (navigator.hardwareConcurrency || 8) <= 4
}

/** Ставит data-perf="low" на <html> — CSS выключает дорогие слои (blur, тени в анимациях). */
export function markPerfClass() {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.perf = lowEnd() ? 'low' : 'high'
}

/** Один общий секундный тикер на всё приложение (а не setInterval на каждую карточку). */
const tickSubs = new Set<() => void>()
let tickTimer: number | null = null
function tickLoop() {
  if (!document.hidden) tickSubs.forEach((fn) => fn())
}
function subscribeTick(fn: () => void) {
  tickSubs.add(fn)
  if (tickTimer === null) tickTimer = window.setInterval(tickLoop, 1000)
  return () => {
    tickSubs.delete(fn)
    if (!tickSubs.size && tickTimer !== null) {
      window.clearInterval(tickTimer)
      tickTimer = null
    }
  }
}

/** Перерисовка раз в секунду — только пока элемент на экране. Карточки вне экрана не тратят кадры. */
export function useVisibleTick(ref: RefObject<HTMLElement | null>) {
  const [, setN] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let unsub: (() => void) | null = null
    const on = () => {
      delete el.dataset.off
      if (!unsub) unsub = subscribeTick(() => setN((n) => (n + 1) % 1_000_000))
    }
    const off = () => {
      el.dataset.off = '1'
      unsub?.()
      unsub = null
    }
    if (typeof IntersectionObserver === 'undefined') {
      on()
      return off
    }
    const io = new IntersectionObserver((entries) => (entries.some((e) => e.isIntersecting) ? on() : off()), { rootMargin: '120px 0px' })
    io.observe(el)
    return () => {
      io.disconnect()
      off()
    }
  }, [ref])
}

/** Стабильная ссылка на обработчик — дети в memo не перерисовываются из-за новых стрелочных функций. */
export function useEvent<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = useRef(fn)
  ref.current = fn
  return useCallback((...args: A) => ref.current(...args), [])
}
