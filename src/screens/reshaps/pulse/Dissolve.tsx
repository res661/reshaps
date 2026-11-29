/** Растворение карточки: волна слева направо, частицы уносит вверх, как пепел. Карточка под ними размывается (CSS). */
import { useEffect, useRef } from 'react'
import { reducedMotion } from './fx.tsx'

type Particle = { x: number; y: number; vx: number; vy: number; s: number; a: number; c: string; d: number; ph: number }

const DURATION = 1100

export function Dissolve({ play, onDone }: { play: boolean; onDone: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!play) return
    if (reducedMotion()) {
      const t = window.setTimeout(onDone, 250)
      return () => window.clearTimeout(t)
    }
    const canvas = ref.current
    if (!canvas) return
    const parent = canvas.parentElement
    const w = parent?.clientWidth || 320
    const h = parent?.clientHeight || 200
    const pad = 40
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = Math.floor((w + pad * 2) * dpr)
    canvas.height = Math.floor((h + pad * 2) * dpr)
    canvas.style.width = `${w + pad * 2}px`
    canvas.style.height = `${h + pad * 2}px`
    canvas.style.left = `${-pad}px`
    canvas.style.top = `${-pad}px`
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.scale(dpr, dpr)
    const dark = document.documentElement.dataset.theme === 'dark'
    const palette = dark ? ['#8e8e93', '#636366', '#0a84ff', '#48484a'] : ['#aeaeb2', '#8e8e93', '#636366', '#007aff', '#c7c7cc']
    const parts: Particle[] = []
    const n = Math.min(220, Math.round((w * h) / 260))
    for (let i = 0; i < n; i++) {
      const x = Math.random() * w
      parts.push({
        x: x + pad,
        y: Math.random() * h + pad,
        vx: 0.4 + Math.random() * 1.1,
        vy: -0.5 - Math.random() * 1.6,
        s: 0.8 + Math.random() * 1.9,
        a: 0.55 + Math.random() * 0.45,
        c: palette[i % palette.length]!,
        d: (x / w) * 420 + Math.random() * 90,
        ph: Math.random() * Math.PI * 2,
      })
    }
    const t0 = performance.now()
    let raf = 0
    const tick = (t: number) => {
      const el = t - t0
      ctx.clearRect(0, 0, w + pad * 2, h + pad * 2)
      for (const p of parts) {
        const local = el - p.d
        if (local < 0) continue
        const k = local / 16
        const x = p.x + p.vx * k + Math.sin(p.ph + local / 140) * 2.2
        const y = p.y + p.vy * k - 0.0009 * local * local * 0.06
        const alpha = p.a * Math.max(0, 1 - local / 600)
        if (alpha <= 0) continue
        ctx.globalAlpha = alpha
        ctx.fillStyle = p.c
        ctx.fillRect(x, y, p.s, p.s)
      }
      ctx.globalAlpha = 1
      if (el > DURATION) {
        onDone()
        return
      }
      raf = window.requestAnimationFrame(tick)
    }
    raf = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(raf)
  }, [play, onDone])

  if (!play) return null
  return <canvas ref={ref} className="dissolve-layer" data-testid="dissolve" style={{ position: 'absolute', pointerEvents: 'none', zIndex: 3 }} />
}
