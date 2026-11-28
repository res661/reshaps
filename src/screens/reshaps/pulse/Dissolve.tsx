/** Растворение карточки в частицы, когда время жизни дошло до нуля. */
import { useEffect, useRef } from 'react'

type Particle = { x: number; y: number; vx: number; vy: number; s: number; a: number; c: string }

export function Dissolve({ play, onDone }: { play: boolean; onDone: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!play) return
    const canvas = ref.current
    if (!canvas) return
    const parent = canvas.parentElement
    const w = parent?.clientWidth || 320
    const h = parent?.clientHeight || 200
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = Math.floor(w * dpr)
    canvas.height = Math.floor(h * dpr)
    canvas.style.width = `${w}px`
    canvas.style.height = `${h}px`
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.scale(dpr, dpr)
    const palette = ['#007aff', '#8e8e93', '#5e5ce6', '#0a84ff', '#c7c7cc']
    const parts: Particle[] = []
    const n = 70
    for (let i = 0; i < n; i++) {
      parts.push({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 2.2,
        vy: -0.6 - Math.random() * 2.4,
        s: 1.4 + Math.random() * 3.2,
        a: 0.75 + Math.random() * 0.25,
        c: palette[i % palette.length]!,
      })
    }
    const t0 = performance.now()
    let raf = 0
    const tick = (t: number) => {
      ctx.clearRect(0, 0, w, h)
      let alive = false
      for (const p of parts) {
        p.vy += 0.04
        p.x += p.vx
        p.y += p.vy
        p.a -= 0.012
        if (p.a <= 0) continue
        alive = true
        ctx.globalAlpha = Math.max(0, p.a)
        ctx.fillStyle = p.c
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.s, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
      if (t - t0 > 1100 || !alive) {
        onDone()
        return
      }
      raf = window.requestAnimationFrame(tick)
    }
    raf = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(raf)
  }, [play, onDone])

  if (!play) return null
  return <canvas className="dissolve-layer" data-testid="dissolve" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 3 }} />
}
