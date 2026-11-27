/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Живые карточки-картинки. Рисуем на @napi-rs/canvas (Skia): ~20–60 мс на карточку, без браузера.
 * Если модуль не загрузился — renderCard вернёт null, и бот пришлёт обычную текстовую карточку.
 */
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export type Person = { id: number; name: string; photo?: any }
export type Row = {
  person?: Person
  icon?: string
  title: string
  sub?: string
  right?: string
  rightColor?: string
  /** 0..1 — полоска под строкой */
  bar?: number
  dim?: boolean
  strike?: boolean
  check?: boolean
}
/** Универсальная живая карточка: шапка, прогресс, строки, аватарки */
export type CardView = {
  emoji: string
  tag: string
  title: string
  subtitle?: string
  theme: string
  progress?: { value: number; label: string }
  big?: { value: string; label: string }
  rows: Row[]
  more?: number
  faces?: Person[]
  facesLabel?: string
  footer?: string
}

export const THEMES: Record<string, [string, string]> = {
  orange: ['#ff9f0a', '#ff375f'],
  purple: ['#bf5af2', '#5e5ce6'],
  blue: ['#64d2ff', '#0a84ff'],
  pink: ['#ff6482', '#ff2d55'],
  green: ['#30d158', '#00a86b'],
  yellow: ['#ffd60a', '#ff9f0a'],
  teal: ['#5ac8fa', '#5856d6'],
  graphite: ['#8e8e93', '#48484a'],
}

const FONT = "Inter, 'Segoe UI Emoji', 'Noto Color Emoji', 'Apple Color Emoji', sans-serif"
const W = 1080
const SUB = 'rgba(235,235,245,0.6)'
const DIM = 'rgba(235,235,245,0.42)'
const GRAD: Array<[string, string]> = [
  ['#ff9f0a', '#ff375f'], ['#bf5af2', '#5e5ce6'], ['#64d2ff', '#0a84ff'], ['#ff6482', '#ff2d55'],
  ['#30d158', '#00a86b'], ['#ffd60a', '#ff9f0a'], ['#5ac8fa', '#5856d6'], ['#ff9f0a', '#bf5af2'],
]

let canvasMod: any = null
let loadFailed = false

export async function canvasLib(): Promise<any | null> {
  if (canvasMod || loadFailed) return canvasMod
  try {
    canvasMod = await import('@napi-rs/canvas')
    const here = dirname(fileURLToPath(import.meta.url))
    for (const w of ['Medium', 'SemiBold', 'Bold', 'ExtraBold']) {
      const f = resolve(here, `../assets/Inter-${w}.ttf`)
      if (existsSync(f)) canvasMod.GlobalFonts.registerFromPath(f, 'Inter')
    }
    const emoji = [
      'C:\\Windows\\Fonts\\seguiemj.ttf',
      '/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf',
      '/usr/share/fonts/noto/NotoColorEmoji.ttf',
      '/System/Library/Fonts/Apple Color Emoji.ttc',
    ].find((p) => existsSync(p))
    if (emoji) canvasMod.GlobalFonts.registerFromPath(emoji)
  } catch (err) {
    loadFailed = true
    canvasMod = null
    console.warn('[cards] canvas недоступен, будут текстовые карточки:', (err as Error).message)
  }
  return canvasMod
}

// ---------- примитивы ----------

type Ctx = any

const font = (c: Ctx, size: number, weight = 600) => {
  c.font = `${weight} ${size}px ${FONT}`
}

function rr(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
}

function fillRR(c: Ctx, x: number, y: number, w: number, h: number, r: number, fill: any) {
  rr(c, x, y, w, h, r)
  c.fillStyle = fill
  c.fill()
}

function text(c: Ctx, s: string, x: number, y: number, size: number, weight = 600, color = '#fff', align: 'left' | 'right' | 'center' = 'left', spacing = 0) {
  font(c, size, weight)
  c.fillStyle = color
  c.textAlign = align
  c.textBaseline = 'alphabetic'
  try {
    c.letterSpacing = `${spacing}px`
  } catch {
    /* старые версии */
  }
  c.fillText(s, x, y)
  try {
    c.letterSpacing = '0px'
  } catch {
    /* */
  }
}

function measure(c: Ctx, s: string, size: number, weight = 600, spacing = 0) {
  font(c, size, weight)
  try {
    c.letterSpacing = `${spacing}px`
  } catch {
    /* */
  }
  const w = c.measureText(s).width
  try {
    c.letterSpacing = '0px'
  } catch {
    /* */
  }
  return w
}

/** Обрезать строку по ширине с многоточием */
function fit(c: Ctx, s: string, max: number, size: number, weight = 600) {
  if (measure(c, s, size, weight) <= max) return s
  const chars = [...s]
  while (chars.length > 1 && measure(c, `${chars.join('')}…`, size, weight) > max) chars.pop()
  return `${chars.join('').trimEnd()}…`
}

/** Перенос по словам: не больше maxLines строк, последняя — с многоточием */
function wrap(c: Ctx, s: string, max: number, size: number, weight: number, maxLines: number) {
  const words = s.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (measure(c, next, size, weight) <= max) cur = next
    else {
      if (cur) lines.push(cur)
      cur = w
    }
  }
  if (cur) lines.push(cur)
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines)
    kept[maxLines - 1] = fit(c, `${kept[maxLines - 1]} ${lines.slice(maxLines).join(' ')}`, max - 10, size, weight)
    return kept
  }
  return lines.map((l) => fit(c, l, max, size, weight))
}

function glow(c: Ctx, x: number, y: number, r: number, color: string, alpha: number) {
  const g = c.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, hexA(color, alpha))
  g.addColorStop(0.55, hexA(color, alpha * 0.45))
  g.addColorStop(1, hexA(color, 0))
  c.fillStyle = g
  c.fillRect(x - r, y - r, r * 2, r * 2)
}

function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

function base(c: Ctx, h: number, glows: Array<[number, number, number, string, number]>) {
  c.fillStyle = '#1c1c1e'
  c.fillRect(0, 0, W, h)
  for (const g of glows) glow(c, ...g)
  const top = c.createLinearGradient(0, 0, 0, h * 0.45)
  top.addColorStop(0, 'rgba(255,255,255,0.05)')
  top.addColorStop(1, 'rgba(255,255,255,0)')
  c.fillStyle = top
  c.fillRect(0, 0, W, h)
}

function gradFor(id: number): [string, string] {
  return GRAD[Math.abs(id) % GRAD.length]
}

/** Аватар: настоящее фото из профиля или градиент с первой буквой */
function avatar(c: Ctx, p: Person, x: number, y: number, s: number, ring?: string, gray = false) {
  const cx = x + s / 2
  const cy = y + s / 2
  if (ring) {
    c.beginPath()
    c.arc(cx, cy, s / 2 + 4, 0, Math.PI * 2)
    c.fillStyle = ring
    c.fill()
  }
  c.save()
  c.beginPath()
  c.arc(cx, cy, s / 2, 0, Math.PI * 2)
  c.clip()
  if (gray) c.filter = 'grayscale(1) brightness(0.7)'
  if (p.photo) c.drawImage(p.photo, x, y, s, s)
  else {
    const [a, b] = gradFor(p.id)
    const g = c.createLinearGradient(x, y, x + s, y + s)
    g.addColorStop(0, a)
    g.addColorStop(1, b)
    c.fillStyle = g
    c.fillRect(x, y, s, s)
    const letter = [...(p.name.trim() || '?')][0].toUpperCase()
    text(c, letter, cx, cy + s * 0.15, s * 0.42, 700, '#fff', 'center')
  }
  c.restore()
  c.filter = 'none'
}

function chip(c: Ctx, label: string, x: number, y: number, opts: { bg?: string; color?: string; align?: 'left' | 'right'; dot?: string; size?: number } = {}) {
  const size = opts.size ?? 26
  const h = size * 2
  const dotW = opts.dot ? 24 : 0
  const w = measure(c, label, size, 600) + 44 + dotW
  const left = opts.align === 'right' ? x - w : x
  fillRR(c, left, y, w, h, h / 2, opts.bg ?? 'rgba(255,255,255,0.1)')
  if (opts.dot) {
    c.save()
    c.shadowColor = opts.dot
    c.shadowBlur = 12
    c.beginPath()
    c.arc(left + 28, y + h / 2, 6, 0, Math.PI * 2)
    c.fillStyle = opts.dot
    c.fill()
    c.restore()
  }
  text(c, label, left + 22 + dotW, y + h / 2 + size * 0.36, size, 600, opts.color ?? '#fff')
  return w
}

function mark(c: Ctx, h: number, label: string, right?: string) {
  const y = h - 44 - 32
  const g = c.createLinearGradient(60, y, 92, y + 32)
  g.addColorStop(0, '#ff9f0a')
  g.addColorStop(1, '#bf5af2')
  fillRR(c, 60, y, 32, 32, 9, g)
  text(c, 'R', 76, y + 23, 19, 800, '#fff', 'center')
  text(c, 'Reshaps', 104, y + 24, 23, 600, DIM)
  const w = measure(c, 'Reshaps', 23, 600)
  text(c, `·  ${label}`, 104 + w + 12, y + 24, 23, 500, DIM)
  if (right) text(c, fit(c, right, 560, 23, 500), W - 60, y + 24, 23, 500, DIM, 'right')
}

// ---------- карточки ----------


function grad(c: Ctx, x: number, y: number, w: number, h: number, [a, b]: [string, string]) {
  const g = c.createLinearGradient(x, y, x + w, y + h)
  g.addColorStop(0, a)
  g.addColorStop(1, b)
  return g
}

const ROW_H = 116
const PAD = 60

function heightOf(v: CardView) {
  let h = 60 + 128 + 40
  if (v.subtitle) h += 10
  if (v.big) h += 150
  if (v.progress) h += 96
  if (v.rows.length) h += v.rows.length * ROW_H + 24 + (v.more ? 56 : 0) + 24
  if (v.faces?.length) h += 110
  return h + 100
}

function drawView(c: Ctx, v: CardView, h: number) {
  const theme = THEMES[v.theme] ?? THEMES.purple
  base(c, h, [
    [W * 0.12, 40, 520, theme[0], 0.32],
    [W * 0.95, 160, 560, theme[1], 0.26],
  ])
  // шапка: плитка с эмодзи как в «Настройках» iOS
  const g = grad(c, PAD, 60, 128, 128, theme)
  c.save()
  c.shadowColor = hexA(theme[1], 0.45)
  c.shadowBlur = 30
  fillRR(c, PAD, 60, 128, 128, 34, g)
  c.restore()
  text(c, v.emoji || '✨', PAD + 64, 60 + 90, 70, 400, '#fff', 'center')
  const tagW = measure(c, v.tag, 24, 600) + 44
  chip(c, v.tag, W - PAD, 66, { align: 'right', bg: hexA(theme[0], 0.18), color: theme[0], size: 24 })
  const tx = PAD + 128 + 32
  const lines = wrap(c, v.title, W - tx - PAD - tagW - 16, 50, 800, 2)
  const titleY = v.subtitle || lines.length > 1 ? 112 : 140
  lines.forEach((l, i) => text(c, l, tx, titleY + i * 58, 50, 800))
  if (v.subtitle) text(c, fit(c, v.subtitle, W - tx - PAD, 28, 500), tx, titleY + lines.length * 58 - 4, 28, 500, SUB)
  let y = 60 + 128 + 40 + (v.subtitle ? 10 : 0)
  if (v.big) {
    text(c, v.big.value, PAD, y + 96, 108, 800, '#fff')
    const bw = measure(c, v.big.value, 108, 800)
    text(c, fit(c, v.big.label, W - PAD * 2 - bw - 24, 32, 600), PAD + bw + 24, y + 92, 32, 600, SUB)
    y += 150
  }
  if (v.progress) {
    const p = Math.max(0, Math.min(1, v.progress.value))
    fillRR(c, PAD, y, W - PAD * 2, 28, 14, 'rgba(255,255,255,0.1)')
    if (p > 0) fillRR(c, PAD, y, Math.max(28, (W - PAD * 2) * p), 28, 14, grad(c, PAD, y, W - PAD * 2, 0, theme))
    text(c, v.progress.label, PAD, y + 70, 28, 600, SUB)
    text(c, `${Math.round(p * 100)}%`, W - PAD, y + 70, 28, 700, '#fff', 'right')
    y += 96
  }
  if (v.rows.length) {
    const ph = v.rows.length * ROW_H + (v.more ? 56 : 0)
    fillRR(c, PAD - 12, y, W - (PAD - 12) * 2, ph + 24, 32, 'rgba(255,255,255,0.06)')
    y += 12
    v.rows.forEach((r, i) => {
      const ry = y + i * ROW_H
      if (i) {
        c.fillStyle = 'rgba(255,255,255,0.08)'
        c.fillRect(PAD + 96, ry, W - PAD * 2 - 96, 2)
      }
      const ay = ry + (ROW_H - 76) / 2
      if (r.person) avatar(c, r.person, PAD + 6, ay, 76, undefined, r.dim)
      else {
        fillRR(c, PAD + 6, ay, 76, 76, 22, r.check ? grad(c, PAD, ay, 76, 76, ['#30d158', '#00a86b']) : 'rgba(255,255,255,0.1)')
        text(c, r.check ? '✓' : r.icon ?? '•', PAD + 44, ay + 52, r.check ? 42 : 38, 700, '#fff', 'center')
      }
      const lx = PAD + 112
      const rightW = r.right ? measure(c, r.right, 32, 700) + 20 : 0
      const maxW = W - lx - PAD - rightW
      const hasSub = !!r.sub || r.bar !== undefined
      const t1 = hasSub ? ry + 50 : ry + 70
      const title = fit(c, r.title, maxW, 34, 600)
      text(c, title, lx, t1, 34, 600, r.dim || r.strike ? DIM : '#fff')
      if (r.strike) {
        c.fillStyle = DIM
        c.fillRect(lx, t1 - 12, measure(c, title, 34, 600), 3)
      }
      if (r.bar !== undefined) {
        const bw = maxW - 10
        fillRR(c, lx, ry + 70, bw, 14, 7, 'rgba(255,255,255,0.1)')
        if (r.bar > 0) fillRR(c, lx, ry + 70, Math.max(14, bw * Math.min(1, r.bar)), 14, 7, grad(c, lx, 0, bw, 0, theme))
        if (r.sub) text(c, fit(c, r.sub, bw, 22, 500), lx, ry + 108, 22, 500, DIM)
      } else if (r.sub) text(c, fit(c, r.sub, maxW, 26, 500), lx, ry + 88, 26, 500, SUB)
      if (r.right) text(c, r.right, W - PAD, ry + ROW_H / 2 + 12, 32, 700, r.rightColor ?? '#fff', 'right')
    })
    y += v.rows.length * ROW_H
    if (v.more) {
      text(c, `+ ещё ${v.more}`, PAD + 112, y + 38, 28, 600, SUB)
      y += 56
    }
    y += 12 + 24
  }
  if (v.faces?.length) {
    const s = 72
    const shown = v.faces.slice(0, 9)
    shown.forEach((p, i) => avatar(c, p, PAD + i * (s - 16), y + 8, s, '#1c1c1e'))
    const fx = PAD + shown.length * (s - 16) + 32
    if (v.facesLabel) text(c, fit(c, v.facesLabel, W - fx - PAD, 30, 600), fx, y + 56, 30, 600, SUB)
    y += 110
  }
  mark(c, h, v.tag, v.footer)
}

export function plural(n: number, one: string, few: string, many: string) {
  const a = Math.abs(n) % 100
  const b = a % 10
  if (a > 10 && a < 20) return many
  if (b > 1 && b < 5) return few
  if (b === 1) return one
  return many
}

export async function renderCard(v: CardView): Promise<Buffer | null> {
  const lib = await canvasLib()
  if (!lib) return null
  const h = heightOf(v)
  const cv = lib.createCanvas(W, h)
  const c = cv.getContext('2d')
  drawView(c, v, h)
  return cv.toBuffer('image/jpeg', 90)
}
