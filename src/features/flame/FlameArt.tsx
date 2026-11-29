/**
 * Живой огонёк: собственный SVG (не эмодзи). Анимируются только transform/opacity — дёшево для слабых телефонов.
 * Состояние → размер и палитра (плавный переход), этапы → ореол, кольцо и орбита искр, настроение → характер движения.
 */
import { memo, useEffect, useId, useState } from 'react'
import type { Mood } from './api.ts'
import { FLAME_PATHS, FLAME_SCALE, flamePalette, type ArtVisual } from './art.ts'
import s from './flame.module.css'

type Props = {
  visual: ArtVisual
  tier: number
  mood: Mood
  size?: number
  /** меняется → вспышка «совместного прикосновения» */
  burstKey?: number
  /** меняется → искра летит в огонь */
  sparkKey?: number
  /** меняется → рост после совместного дня */
  growKey?: number
  warmth?: boolean
  onTap?: () => void
  label?: string
}

function useReplay(key?: number) {
  const [n, setN] = useState(0)
  const [first, setFirst] = useState(key)
  useEffect(() => {
    if (key === undefined || key === first) return
    setFirst(key)
    setN((x) => x + 1)
  }, [key, first])
  return n
}

export const FlameArt = memo(function FlameArt({ visual, tier, mood, size = 240, burstKey, sparkKey, growKey, warmth, onTap, label }: Props) {
  const [core, mid, edge, aura] = flamePalette(visual, tier)
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const burst = useReplay(burstKey)
  const sparkN = useReplay(sparkKey)
  const grow = useReplay(growKey)
  const orbit = Math.max(0, Math.min(7, tier))
  const embers = visual === 'weak' ? 1 : visual === 'wait' ? 2 : mood === 'sleepy' ? 2 : mood === 'playful' ? 6 : 4
  const style = {
    width: size,
    height: size,
    '--c0': core,
    '--c1': mid,
    '--c2': edge,
    '--au': aura,
    '--k': String(FLAME_SCALE[visual]),
  } as React.CSSProperties
  return (
    <div
      className={s.art}
      data-visual={visual}
      data-mood={mood}
      data-tier={tier}
      style={style}
      role={onTap ? 'button' : 'img'}
      aria-label={label ?? 'Общий огонёк'}
      onClick={onTap}
      data-testid="flame-art"
    >
      <svg viewBox="-40 -30 200 190" className={s.svg}>
        <defs>
          <radialGradient id={`a${uid}`}>
            <stop offset="0" stopColor="var(--au)" className={s.stopAura} />
            <stop offset="1" stopColor="var(--au)" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`w${uid}`}>
            <stop offset="0" stopColor="#fff" stopOpacity="0.9" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
        </defs>
        <g className={s.aura}><circle cx="60" cy="98" r={70 + orbit * 4} fill={`url(#a${uid})`} /></g>
        {tier >= 5 ? <circle className={s.ring} cx="60" cy="88" r="78" fill="none" stroke="var(--c2)" strokeWidth="0.8" strokeDasharray="2 6" /> : null}
        {orbit ? (
          <g className={s.orbit}>
            {Array.from({ length: orbit }, (_, i) => {
              const a = (i / orbit) * Math.PI * 2
              return <circle key={i} cx={60 + Math.cos(a) * 70} cy={88 + Math.sin(a) * 70} r={tier >= 7 ? 2.6 : 2} fill="var(--c1)" className={s.orbDot} style={{ animationDelay: `${-i * 0.4}s` }} />
            })}
          </g>
        ) : null}
        <g key={`g${grow}`} className={`${s.scale} ${grow ? s.grow : ''}`}>
          <g key={`b${burst}`} className={burst ? s.burstPulse : ''}>
            <g key={`h${sparkN}`} className={sparkN ? s.hit : ''}>
              <g className={s.flick}>
                <path d={FLAME_PATHS.outer} className={s.pOuter} />
                <g className={s.flickMid}><path d={FLAME_PATHS.mid} className={s.pMid} /></g>
                <g className={s.flickCore}><path d={FLAME_PATHS.core} className={s.pCore} /></g>
              </g>
            </g>
          </g>
        </g>
        <g className={s.embers}>
          {Array.from({ length: embers }, (_, i) => (
            <circle key={i} cx={48 + ((i * 37) % 26)} cy="104" r={1.6 + (i % 2) * 0.6} fill="var(--c1)" className={s.ember} style={{ animationDelay: `${i * 0.7}s` }} />
          ))}
        </g>
        {mood === 'sleepy' && visual !== 'wait' ? <text x="92" y="30" className={s.zzz}>z</text> : null}
        {warmth ? <circle cx="98" cy="110" r="5" fill={`url(#w${uid})`} className={s.warm} data-testid="flame-warmth" /> : null}
        {sparkN ? <circle key={`s${sparkN}`} cx="60" cy="150" r="3" fill="var(--c0)" className={s.sparkFly} /> : null}
        {burst ? (
          <g key={`p${burst}`} className={s.burstParts}>
            {Array.from({ length: 12 }, (_, i) => {
              const a = (i / 12) * Math.PI * 2
              return <circle key={i} cx="60" cy="92" r="2.4" fill={i % 2 ? 'var(--c0)' : 'var(--c1)'} style={{ '--dx': `${Math.cos(a) * 80}px`, '--dy': `${Math.sin(a) * 80}px` } as React.CSSProperties} />
            })}
          </g>
        ) : null}
      </svg>
    </div>
  )
})
