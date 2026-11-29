/** Форма и палитра огонька — те же, что в server/flame/palette.ts (PNG и виджет в чате). */
import type { FlameVisual } from './api.ts'

export const FLAME_PATHS = {
  outer: 'M60 134C33 134 18 114 20 92C22 70 38 60 42 40C44 28 41 18 37 8C55 16 70 32 73 50C76 41 81 35 88 31C90 50 101 64 100 90C99 116 85 134 60 134Z',
  mid: 'M60 132C41 132 31 118 33 102C35 86 47 78 50 62C52 72 58 76 62 70C66 62 64 52 62 46C74 56 86 72 87 98C88 120 77 132 60 132Z',
  core: 'M60 131C49 131 43 123 44 113C45 102 53 96 56 86C60 94 66 97 68 92C73 100 76 106 76 114C76 124 70 131 60 131Z',
}

const TIERS: Array<[string, string, string, string]> = [
  ['#fff6c8', '#ffb547', '#ff6b2c', 'rgba(255,140,60,0.32)'],
  ['#fff3b0', '#ffa63d', '#ff5a36', 'rgba(255,120,60,0.4)'],
  ['#fff0c0', '#ff9a3c', '#ff4d6d', 'rgba(255,90,120,0.42)'],
  ['#ffeccc', '#ff8f5a', '#e8457c', 'rgba(240,80,140,0.45)'],
  ['#fff4dc', '#ff8ad8', '#8b5cf6', 'rgba(150,100,255,0.48)'],
  ['#ffffff', '#9be7ff', '#4f7cff', 'rgba(90,150,255,0.5)'],
  ['#ffffff', '#ffe08a', '#ffb020', 'rgba(255,210,90,0.58)'],
]

export type ArtVisual = FlameVisual | 'wait'

export function flamePalette(visual: ArtVisual, tier: number): [string, string, string, string] {
  if (visual === 'weak') return ['#e6eef7', '#93a9c4', '#5b7394', 'rgba(120,150,190,0.3)']
  if (visual === 'special') return ['#ffffff', '#ffd166', '#ff5ea8', 'rgba(255,120,190,0.5)']
  return TIERS[Math.max(0, Math.min(6, tier - 1))]!
}

export const FLAME_SCALE: Record<ArtVisual, number> = { wait: 0.55, small: 0.62, steady: 0.8, big: 1, special: 1.08, weak: 0.5 }

export const MILESTONES = [1, 3, 7, 14, 30, 50, 100]

export const VISUAL_LABEL: Record<ArtVisual, string> = {
  wait: 'Искра ждёт второго',
  small: 'Маленькое пламя',
  steady: 'Устойчивое пламя',
  big: 'Большое пламя',
  special: 'Особое пламя',
  weak: 'Ослабленное пламя',
}

export function daysWord(n: number) {
  const a = Math.abs(n) % 100
  const b = a % 10
  if (a > 10 && a < 20) return 'дней'
  if (b === 1) return 'день'
  if (b >= 2 && b <= 4) return 'дня'
  return 'дней'
}
