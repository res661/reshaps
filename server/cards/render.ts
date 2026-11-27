/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Живые карточки-картинки. Рисуем на @napi-rs/canvas (Skia): ~20–60 мс на карточку, без браузера.
 * Если модуль не загрузился — renderCard вернёт null, и бот пришлёт обычную текстовую карточку.
 */
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export type Person = { id: number; name: string; photo?: any }
type Base = { emoji: string; title: string; theme: string; tag: string; closed?: boolean }
export type ListView = Base & { kind: 'list'; done: number; total: number; items: Array<{ text: string; by?: Person; done?: boolean }> }
export type SpyView = Base & {
  kind: 'spy'
  phase: 'lobby' | 'play' | 'vote' | 'end'
  round: number
  players: Array<Person & { voted?: boolean; votes?: number; spy?: boolean }>
  spyName?: string
  location?: string
  caught?: boolean
}
export type QuizView = Base & { kind: 'quiz'; phase: 'lobby' | 'play' | 'end'; q: number; total: number; question?: string; options?: string[]; answered: number; players: Array<{ p: Person; score: number }> }
export type PollView = Base & { kind: 'poll'; question: string; ended: boolean; total: number; rows: Array<{ p?: Person; name: string; count: number }> }
export type TestView = Base & { kind: 'test'; owner: Person; total: number; rows: Array<{ p: Person; score: number }> }
export type MoodView = Base & { kind: 'mood'; rows: Array<{ p: Person; emoji: string; text: string; ago: string }> }
export type StreakView = Base & {
  kind: 'streak'
  count: number
  best: number
  state: 'lit' | 'risk' | 'out'
  tier: 'none' | 'bronze' | 'silver' | 'gold' | 'legend'
  left: string
  members: Array<{ p: Person; checked: boolean }>
  week: Array<{ label: string; status: 'done' | 'frozen' | 'miss' | 'today' | 'future' | 'before' }>
  freeze: boolean
  milestone: number | null
}
export type CardView = ListView | SpyView | QuizView | PollView | TestView | MoodView | StreakView

/** Все люди на карточке — для подгрузки аватарок */
export function peopleOf(v: CardView): Person[] {
  switch (v.kind) {
    case 'list':
      return v.items.map((i) => i.by).filter(Boolean) as Person[]
    case 'spy':
      return v.players
    case 'quiz':
      return v.players.map((x) => x.p)
    case 'poll':
      return v.rows.map((r) => r.p).filter(Boolean) as Person[]
    case 'test':
      return [v.owner, ...v.rows.map((r) => r.p)]
    case 'mood':
      return v.rows.map((r) => r.p)
    case 'streak':
      return v.members.map((m) => m.p)
  }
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

// ---------- карточки: у каждого типа своё лицо ----------

const PAD = 60

function grad(c: Ctx, x: number, y: number, w: number, h: number, [a, b]: [string, string]) {
  const g = c.createLinearGradient(x, y, x + w, y + h)
  g.addColorStop(0, a)
  g.addColorStop(1, b)
  return g
}

function circle(c: Ctx, cx: number, cy: number, r: number, fill: any) {
  c.beginPath()
  c.arc(cx, cy, r, 0, Math.PI * 2)
  c.fillStyle = fill
  c.fill()
}

function ring(c: Ctx, cx: number, cy: number, r: number, width: number, value: number, color: any, track = 'rgba(255,255,255,0.1)') {
  c.lineCap = 'round'
  c.lineWidth = width
  c.strokeStyle = track
  c.beginPath()
  c.arc(cx, cy, r, 0, Math.PI * 2)
  c.stroke()
  if (value > 0) {
    c.strokeStyle = color
    c.beginPath()
    c.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(0.9999, value))
    c.stroke()
  }
  c.lineCap = 'butt'
}

function checkMark(c: Ctx, cx: number, cy: number, s: number, color = '#fff', width = 6) {
  c.strokeStyle = color
  c.lineWidth = width
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.beginPath()
  c.moveTo(cx - s * 0.5, cy)
  c.lineTo(cx - s * 0.12, cy + s * 0.38)
  c.lineTo(cx + s * 0.55, cy - s * 0.4)
  c.stroke()
  c.lineCap = 'butt'
}

function emojiAt(c: Ctx, e: string, cx: number, cy: number, size: number) {
  c.font = `${size}px 'Segoe UI Emoji', 'Noto Color Emoji', 'Apple Color Emoji', sans-serif`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = '#fff'
  c.fillText(e, cx, cy)
  c.textBaseline = 'alphabetic'
}

const firstName = (n: string) => n.split(' ')[0]

/** Шапка как у виджета iOS: плитка-значок, метка типа капсом, заголовок */
function header(c: Ctx, v: Base, theme: [string, string], reserve = 0): number {
  const y = 56
  c.save()
  c.shadowColor = hexA(theme[1], 0.5)
  c.shadowBlur = 28
  fillRR(c, PAD, y, 100, 100, 28, grad(c, PAD, y, 100, 100, theme))
  c.restore()
  const gl = c.createLinearGradient(0, y, 0, y + 50)
  gl.addColorStop(0, 'rgba(255,255,255,0.22)')
  gl.addColorStop(1, 'rgba(255,255,255,0)')
  fillRR(c, PAD, y, 100, 100, 28, gl)
  emojiAt(c, v.emoji || '✨', PAD + 50, y + 54, 56)
  const tx = PAD + 100 + 28
  text(c, v.tag.toUpperCase(), tx, y + 30, 22, 700, theme[0], 'left', 2.5)
  const lines = wrap(c, v.title, W - tx - PAD - reserve, 44, 800, 2)
  lines.forEach((l, i) => text(c, l, tx, y + 82 + i * 50, 44, 800))
  return y + Math.max(100, 50 + lines.length * 50) + 36
}

function footer(c: Ctx, h: number, label: string, right?: string) {
  mark(c, h, label, right)
}

function panel(c: Ctx, x: number, y: number, w: number, h: number, r = 34, a = 0.06) {
  fillRR(c, x, y, w, h, r, `rgba(255,255,255,${a})`)
}

function pill(c: Ctx, label: string, cx: number, y: number, bg: any, color = '#fff', size = 26) {
  const w = measure(c, label, size, 700) + 48
  fillRR(c, cx - w / 2, y, w, size * 2, size, bg)
  text(c, label, cx, y + size * 1.36, size, 700, color, 'center')
  return w
}

function closedBadge(c: Ctx, v: Base) {
  if (!v.closed) return
  chip(c, '🔒 Закрыто', W - PAD, 66, { align: 'right', bg: 'rgba(255,255,255,0.12)', size: 22 })
}

// ---------- список: «Напоминания» ----------

function hList(v: ListView) {
  const n = Math.min(v.items.length, 10)
  return 56 + 150 + 40 + n * 108 + (v.items.length > 10 ? 50 : 0) + 40 + 110
}

function drawList(c: Ctx, v: ListView, h: number, t: [string, string]) {
  base(c, h, [[W * 0.1, 30, 520, t[0], 0.3], [W, 260, 520, t[1], 0.22]])
  const top = header(c, v, t, 220)
  // кольцо прогресса
  const p = v.total ? v.done / v.total : 0
  const cx = W - PAD - 92
  const cy = 56 + 92
  ring(c, cx, cy, 74, 20, p, grad(c, cx - 74, cy - 74, 148, 148, t))
  text(c, `${Math.round(p * 100)}%`, cx, cy + 10, 40, 800, '#fff', 'center')
  text(c, `${v.done}/${v.total}`, cx, cy + 42, 22, 600, SUB, 'center')
  closedBadge(c, v)
  let y = Math.max(top, 56 + 200)
  const items = v.items.slice(0, 10)
  panel(c, PAD - 14, y, W - (PAD - 14) * 2, items.length * 108 + (v.items.length > 10 ? 50 : 0) + 16)
  y += 8
  items.forEach((it, i) => {
    const ry = y + i * 108
    if (i) {
      c.fillStyle = 'rgba(255,255,255,0.07)'
      c.fillRect(PAD + 76, ry, W - PAD * 2 - 76, 2)
    }
    const ccx = PAD + 30
    const ccy = ry + 54
    if (it.done) {
      c.save()
      c.shadowColor = hexA(t[0], 0.5)
      c.shadowBlur = 16
      circle(c, ccx, ccy, 26, grad(c, ccx - 26, ccy - 26, 52, 52, t))
      c.restore()
      checkMark(c, ccx, ccy + 1, 22, '#fff', 5)
    } else {
      c.lineWidth = 4
      c.strokeStyle = it.by ? t[0] : 'rgba(235,235,245,0.3)'
      c.beginPath()
      c.arc(ccx, ccy, 24, 0, Math.PI * 2)
      c.stroke()
    }
    let rx = W - PAD
    if (it.by) {
      const nm = firstName(it.by.name)
      const nw = measure(c, nm, 24, 600)
      const pw = nw + 76
      fillRR(c, rx - pw, ccy - 28, pw, 56, 28, it.done ? 'rgba(255,255,255,0.06)' : hexA(t[0], 0.16))
      avatar(c, it.by, rx - pw + 6, ccy - 22, 44)
      text(c, nm, rx - 20, ccy + 9, 24, 600, it.done ? DIM : '#fff', 'right')
      rx -= pw + 16
    }
    const tx = PAD + 80
    const title = fit(c, it.text, rx - tx, 34, 600)
    text(c, title, tx, ccy + 12, 34, 600, it.done ? DIM : '#fff')
    if (it.done) {
      c.fillStyle = DIM
      c.fillRect(tx, ccy, measure(c, title, 34, 600), 3)
    }
  })
  if (v.items.length > 10) text(c, `+ ещё ${v.items.length - 10}`, PAD + 80, y + 10 * 108 + 32, 26, 600, SUB)
  footer(c, h, 'Список', `${v.done} из ${v.total} готово`)
}

// ---------- шпион: нуар ----------

function hSpy(v: SpyView) {
  const rows = Math.max(1, Math.ceil(v.players.length / 4))
  return 470 + (v.phase === 'end' ? 170 : 0) + rows * 220 + 130
}

function drawSpy(c: Ctx, v: SpyView, h: number, t: [string, string]) {
  c.fillStyle = '#0a0a10'
  c.fillRect(0, 0, W, h)
  // прожектор сверху
  const g = c.createRadialGradient(W / 2, -80, 40, W / 2, 120, 620)
  g.addColorStop(0, hexA(t[0], 0.55))
  g.addColorStop(0.5, hexA(t[1], 0.18))
  g.addColorStop(1, 'rgba(0,0,0,0)')
  c.fillStyle = g
  c.fillRect(0, 0, W, h)
  glow(c, W / 2, 210, 170, t[0], 0.35)
  emojiAt(c, v.emoji || '🕵️', W / 2, 200, 170)
  text(c, fit(c, v.title, W - 160, 50, 800), W / 2, 368, 50, 800, '#fff', 'center')
  const label = v.phase === 'lobby' ? 'ЛОББИ · ЖМИТЕ «ИГРАЮ»' : v.phase === 'play' ? `РАУНД ${v.round} · ИЩЕМ ШПИОНА` : v.phase === 'vote' ? `РАУНД ${v.round} · ГОЛОСОВАНИЕ` : `РАУНД ${v.round} · ИТОГИ`
  pill(c, label, W / 2, 394, hexA(t[0], 0.2), t[0], 22)
  closedBadge(c, v)
  let y = 470
  if (v.phase === 'end') {
    panel(c, PAD, y, W - PAD * 2, 140, 34, 0.07)
    text(c, `🕵️ Шпион — ${v.spyName ?? '?'}`, W / 2, y + 60, 38, 800, '#fff', 'center')
    text(c, `📍 ${v.location ?? ''}  ·  ${v.caught ? 'мирные победили 🎉' : 'шпион ушёл 😈'}`, W / 2, y + 106, 28, 600, SUB, 'center')
    y += 170
  }
  const cols = 4
  const cw = (W - PAD * 2) / cols
  v.players.forEach((p, i) => {
    const cx = PAD + cw * (i % cols) + cw / 2
    const cy = y + Math.floor(i / cols) * 220
    const red = v.phase === 'end' && p.spy
    avatar(c, p, cx - 66, cy, 132, red ? '#ff453a' : 'rgba(255,255,255,0.12)', v.phase === 'end' && !p.spy)
    if (v.phase === 'vote' && p.voted) {
      circle(c, cx + 46, cy + 112, 24, '#30d158')
      checkMark(c, cx + 46, cy + 113, 18, '#fff', 4)
    }
    if (v.phase === 'end' && (p.votes ?? 0) > 0) {
      fillRR(c, cx + 20, cy + 96, 66, 40, 20, red ? '#ff453a' : '#3a3a3c')
      text(c, `${p.votes}`, cx + 53, cy + 125, 26, 800, '#fff', 'center')
    }
    text(c, fit(c, firstName(p.name), cw - 16, 28, 600), cx, cy + 176, 28, 600, red ? '#ff6961' : '#fff', 'center')
  })
  if (!v.players.length) text(c, 'Пока никого — жми «Играю»', W / 2, y + 80, 30, 600, SUB, 'center')
  footer(c, h, 'Шпион', `${v.players.length} ${plural(v.players.length, 'игрок', 'игрока', 'игроков')}`)
}

// ---------- викторина: шоу ----------

const TILE = ['#ff3b30', '#0a84ff', '#ffcc00', '#34c759']
const SHAPE = ['▲', '◆', '●', '■']

function hQuiz(v: QuizView) {
  if (v.phase === 'play') return 56 + 140 + 40 + 230 + 30 + Math.ceil((v.options?.length ?? 0) / 2) * 150 + 90 + 110
  if (v.phase === 'end') return 56 + 140 + 40 + 480 + Math.max(0, v.players.length - 3) * 90 + 130
  return 56 + 140 + 40 + 260 + 110
}

function drawQuiz(c: Ctx, v: QuizView, h: number, t: [string, string]) {
  base(c, h, [[W * 0.15, 60, 560, t[0], 0.34], [W * 0.9, 300, 560, t[1], 0.24]])
  let y = header(c, v, t)
  closedBadge(c, v)
  if (v.phase === 'play') {
    // точки прогресса вопросов
    const dw = Math.min(64, (W - PAD * 2 - 300) / Math.max(1, v.total))
    for (let i = 0; i < v.total; i++) fillRR(c, PAD + i * (dw + 8), y, dw, 10, 5, i <= v.q ? t[0] : 'rgba(255,255,255,0.14)')
    text(c, `Вопрос ${v.q + 1} из ${v.total}`, W - PAD, y + 12, 24, 700, SUB, 'right')
    y += 36
    panel(c, PAD - 14, y, W - (PAD - 14) * 2, 210, 34, 0.08)
    const lines = wrap(c, v.question ?? '', W - PAD * 2 - 40, 46, 800, 3)
    const ty = y + 105 - ((lines.length - 1) * 54) / 2 + 16
    lines.forEach((l, i) => text(c, l, W / 2, ty + i * 54, 46, 800, '#fff', 'center'))
    y += 240
    const tw = (W - PAD * 2 - 20) / 2
    ;(v.options ?? []).forEach((o, i) => {
      const x = PAD + (i % 2) * (tw + 20)
      const ty2 = y + Math.floor(i / 2) * 150
      c.save()
      c.shadowColor = hexA(TILE[i], 0.4)
      c.shadowBlur = 20
      fillRR(c, x, ty2, tw, 130, 30, TILE[i])
      c.restore()
      text(c, SHAPE[i], x + 44, ty2 + 78, 34, 700, 'rgba(255,255,255,0.85)', 'center')
      const ol = wrap(c, o, tw - 110, 32, 800, 2)
      ol.forEach((l, j) => text(c, l, x + 84, ty2 + 76 - ((ol.length - 1) * 38) / 2 + j * 38, 32, 800, i === 2 ? '#1c1c1e' : '#fff'))
    })
    y += Math.ceil((v.options?.length ?? 0) / 2) * 150
    chip(c, `✍️ Ответили: ${v.answered}`, PAD, y + 10, { size: 24 })
    const top = v.players.slice(0, 3)
    let rx = W - PAD
    for (const x of top.reverse()) {
      const label = `${x.score}`
      const w = measure(c, label, 24, 700) + 84
      fillRR(c, rx - w, y + 10, w, 52, 26, 'rgba(255,255,255,0.08)')
      avatar(c, x.p, rx - w + 6, y + 16, 40)
      text(c, label, rx - 22, y + 45, 24, 700, '#fff', 'right')
      rx -= w + 10
    }
    footer(c, h, 'Викторина')
    return
  }
  if (v.phase === 'end') {
    const order = [1, 0, 2]
    const heights = [210, 280, 160]
    const medal = [['#ffd60a', '#ff9f0a'], ['#e5e5ea', '#8e8e93'], ['#e0a96d', '#a0522d']] as Array<[string, string]>
    const cw = (W - PAD * 2 - 40) / 3
    const baseY = y + 460
    order.forEach((rank, col) => {
      const x = v.players[rank]
      const cx = PAD + col * (cw + 20) + cw / 2
      const hh = heights[rank === 0 ? 1 : rank === 1 ? 0 : 2]
      fillRR(c, cx - cw / 2, baseY - hh, cw, hh, 26, grad(c, 0, baseY - hh, 0, hh, medal[rank]))
      text(c, `${rank + 1}`, cx, baseY - hh + 76, 64, 800, 'rgba(0,0,0,0.35)', 'center')
      if (x) {
        avatar(c, x.p, cx - 60, baseY - hh - 196, 120, medal[rank][0])
        text(c, fit(c, firstName(x.p.name), cw - 10, 30, 700), cx, baseY - hh - 30, 30, 700, '#fff', 'center')
        text(c, `${x.score} ✓`, cx, baseY - hh + 128, 30, 800, 'rgba(0,0,0,0.6)', 'center')
      }
    })
    y = baseY + 20
    v.players.slice(3).forEach((x, i) => {
      avatar(c, x.p, PAD, y + i * 90, 64)
      text(c, `${i + 4}. ${x.p.name}`, PAD + 84, y + i * 90 + 44, 30, 600)
      text(c, String(x.score), W - PAD, y + i * 90 + 44, 30, 800, '#fff', 'right')
    })
    if (!v.players.length) text(c, 'Никто не ответил', W / 2, y - 200, 30, 600, SUB, 'center')
    footer(c, h, 'Викторина', '🏆 итоги')
    return
  }
  panel(c, PAD - 14, y, W - (PAD - 14) * 2, 230, 34, 0.07)
  text(c, `${v.total}`, PAD + 20, y + 130, 120, 800)
  const nw = measure(c, `${v.total}`, 120, 800)
  text(c, plural(v.total, 'вопрос', 'вопроса', 'вопросов'), PAD + 40 + nw, y + 92, 34, 700)
  text(c, 'отвечайте кнопками в чате', PAD + 40 + nw, y + 132, 26, 500, SUB)
  const faces = v.players.slice(0, 8)
  faces.forEach((x, i) => avatar(c, x.p, PAD + 20 + i * 58, y + 160, 56, '#2c2c2e'))
  text(c, faces.length ? `${v.players.length} в игре` : 'жмите «Играю»', PAD + 30 + faces.length * 58 + (faces.length ? 10 : -10), y + 198, 26, 600, SUB)
  footer(c, h, 'Викторина', 'ждём старта')
}

// ---------- опрос: большой вопрос ----------

function hPoll(v: PollView) {
  return 56 + 140 + 40 + 190 + Math.max(1, Math.min(10, v.rows.length)) * 124 + 130
}

function drawPoll(c: Ctx, v: PollView, h: number, t: [string, string]) {
  base(c, h, [[W * 0.05, 80, 560, t[0], 0.32], [W, 120, 520, t[1], 0.26]])
  let y = header(c, v, t)
  closedBadge(c, v)
  const ql = wrap(c, v.question, W - PAD * 2, 52, 800, 3)
  ql.forEach((l, i) => text(c, l, PAD, y + 50 + i * 60, 52, 800))
  y += 50 + ql.length * 60 + 20
  const rows = v.rows.slice(0, 10)
  const max = Math.max(1, ...rows.map((r) => r.count))
  if (!rows.length) {
    panel(c, PAD, y, W - PAD * 2, 104, 30)
    text(c, 'Жмите «Я в опросе» — станете вариантом', W / 2, y + 64, 28, 600, SUB, 'center')
  }
  rows.forEach((r, i) => {
    const ry = y + i * 124
    const bw = W - PAD * 2
    panel(c, PAD, ry, bw, 108, 30)
    const p = v.total ? r.count / v.total : 0
    if (p > 0) {
      c.save()
      rr(c, PAD, ry, bw, 108, 30)
      c.clip()
      const g = c.createLinearGradient(PAD, 0, PAD + bw, 0)
      g.addColorStop(0, hexA(t[0], 0.55))
      g.addColorStop(1, hexA(t[1], 0.55))
      c.fillStyle = g
      c.fillRect(PAD, ry, Math.max(30, bw * p), 108)
      c.restore()
    }
    let tx = PAD + 28
    if (r.p) {
      avatar(c, r.p, PAD + 16, ry + 16, 76)
      tx = PAD + 112
    }
    const crown = r.count === max && r.count > 0 && v.ended ? ' 👑' : ''
    text(c, fit(c, `${r.name}${crown}`, bw - (tx - PAD) - 200, 36, 700), tx, ry + 66, 36, 700)
    text(c, `${Math.round(p * 100)}%`, W - PAD - 28, ry + 66, 26, 600, SUB, 'right')
    const pw = measure(c, `${Math.round(p * 100)}%`, 26, 600)
    text(c, String(r.count), W - PAD - 44 - pw, ry + 68, 40, 800, '#fff', 'right')
  })
  footer(c, h, 'Опрос дня', `${v.ended ? '🏁 итоги · ' : ''}анонимно · ${v.total} ${plural(v.total, 'голос', 'голоса', 'голосов')}`)
}

// ---------- тест: в центре автор ----------

function hTest(v: TestView) {
  return 56 + 140 + 40 + 400 + Math.max(1, Math.min(8, v.rows.length)) * 112 + 130
}

function drawTest(c: Ctx, v: TestView, h: number, t: [string, string]) {
  base(c, h, [[W * 0.5, 300, 600, t[0], 0.3], [W * 0.1, 40, 360, t[1], 0.25]])
  let y = header(c, v, t)
  closedBadge(c, v)
  const cx = W / 2
  glow(c, cx, y + 120, 200, t[0], 0.35)
  avatar(c, v.owner, cx - 100, y + 20, 200, undefined)
  ring(c, cx, y + 120, 112, 10, 1, grad(c, cx - 112, y, 224, 224, t), 'rgba(0,0,0,0)')
  circle(c, cx + 78, y + 190, 40, '#1c1c1e')
  emojiAt(c, '💞', cx + 78, y + 192, 46)
  text(c, `Кто знает ${firstName(v.owner.name)} лучше всех?`, cx, y + 290, 38, 800, '#fff', 'center')
  text(c, `${v.total} ${plural(v.total, 'вопрос', 'вопроса', 'вопросов')} · ответы знает только бот`, cx, y + 336, 26, 500, SUB, 'center')
  y += 380
  const rows = v.rows.slice(0, 8)
  if (!rows.length) {
    c.setLineDash([10, 10])
    c.strokeStyle = 'rgba(255,255,255,0.2)'
    c.lineWidth = 3
    rr(c, PAD, y, W - PAD * 2, 100, 30)
    c.stroke()
    c.setLineDash([])
    text(c, 'Пока никто не прошёл — будь первым', cx, y + 62, 28, 600, SUB, 'center')
  }
  rows.forEach((r, i) => {
    const ry = y + i * 112
    panel(c, PAD, ry, W - PAD * 2, 100, 30)
    text(c, ['🥇', '🥈', '🥉'][i] ?? `${i + 1}`, PAD + 40, ry + 64, 34, 700, SUB, 'center')
    avatar(c, r.p, PAD + 80, ry + 14, 72)
    text(c, fit(c, r.p.name, 520, 32, 700), PAD + 170, ry + 62, 32, 700)
    const p = v.total ? r.score / v.total : 0
    ring(c, W - PAD - 60, ry + 50, 32, 8, p, p >= 0.8 ? '#30d158' : p >= 0.5 ? t[0] : '#ff9f0a')
    text(c, `${r.score}/${v.total}`, W - PAD - 112, ry + 61, 30, 800, '#fff', 'right')
  })
  footer(c, h, 'Тест', rows.length ? `прошли ${v.rows.length}` : undefined)
}

// ---------- настроение: плитки как виджет «Локатора» ----------

function hMood(v: MoodView) {
  return 56 + 140 + 40 + Math.max(1, Math.ceil(Math.min(v.rows.length, 8) / 2)) * 254 + 120
}

function drawMood(c: Ctx, v: MoodView, h: number, t: [string, string]) {
  base(c, h, [[W * 0.2, 60, 560, t[0], 0.3], [W * 0.95, h - 100, 560, t[1], 0.28]])
  const y = header(c, v, t)
  closedBadge(c, v)
  const tw = (W - PAD * 2 - 24) / 2
  const rows = v.rows.slice(0, 8)
  if (!rows.length) {
    panel(c, PAD, y, W - PAD * 2, 230, 36, 0.07)
    emojiAt(c, '🫧', W / 2, y + 90, 80)
    text(c, 'Нажми своё настроение', W / 2, y + 180, 30, 600, SUB, 'center')
  }
  rows.forEach((r, i) => {
    const x = PAD + (i % 2) * (tw + 24)
    const ty = y + Math.floor(i / 2) * 254
    fillRR(c, x, ty, tw, 230, 36, 'rgba(255,255,255,0.07)')
    avatar(c, r.p, x + 26, ty + 26, 112)
    circle(c, x + 122, ty + 122, 34, '#2c2c2e')
    emojiAt(c, r.emoji, x + 122, ty + 124, 42)
    text(c, fit(c, firstName(r.p.name), tw - 190, 32, 800), x + 170, ty + 70, 32, 800)
    text(c, r.ago, x + 170, ty + 108, 22, 600, DIM)
    const lines = wrap(c, r.text, tw - 52, 28, 600, 2)
    lines.forEach((l, j) => text(c, l, x + 26, ty + 178 + j * 34, 28, 600, '#fff'))
  })
  footer(c, h, 'Настроение')
}

// ---------- стрик: огонь ----------

const SKINS: Record<StreakView['tier'], [string, string] | null> = {
  none: null,
  bronze: ['#ff9f0a', '#c2410c'],
  silver: ['#e5e5ea', '#64d2ff'],
  gold: ['#ffd60a', '#ff9f0a'],
  legend: ['#ff2d55', '#bf5af2'],
}

function hStreak(v: StreakView) {
  return 56 + 140 + 20 + 300 + 80 + 190 + 60 + Math.ceil(Math.max(1, v.members.length) / 5) * 170 + 110
}

function drawStreak(c: Ctx, v: StreakView, h: number, t: [string, string]) {
  const skin = SKINS[v.tier] ?? (v.state === 'out' ? (['#8e8e93', '#48484a'] as [string, string]) : (['#ff9f0a', '#ff375f'] as [string, string]))
  const theme = v.tier !== 'none' ? skin : t
  base(c, h, [[W * 0.22, 330, 520, v.state === 'out' ? '#636366' : '#ff6a00', v.state === 'out' ? 0.18 : 0.42], [W * 0.95, 60, 520, theme[1], 0.26]])
  let y = header(c, v, theme, v.milestone || v.tier !== 'none' ? 230 : 0)
  if (v.tier !== 'none') {
    const label = v.tier === 'legend' ? '👑 ЛЕГЕНДА' : v.tier === 'gold' ? '🏆 100+ ДНЕЙ' : v.tier === 'silver' ? '🥈 30+ ДНЕЙ' : '🥉 7+ ДНЕЙ'
    const w = measure(c, label, 24, 800) + 44
    fillRR(c, W - PAD - w, 70, w, 52, 26, grad(c, W - PAD - w, 70, w, 52, skin!))
    text(c, label, W - PAD - w / 2, 105, 24, 800, v.tier === 'silver' || v.tier === 'gold' ? '#1c1c1e' : '#fff', 'center')
  }
  closedBadge(c, v)
  y -= 16
  // огонь + число
  const fx = PAD + 140
  const fy = y + 150
  if (v.state !== 'out') {
    glow(c, fx, fy + 10, 230, '#ff6a00', 0.55)
    glow(c, fx, fy + 30, 120, '#ffd60a', 0.35)
  }
  c.save()
  if (v.state === 'out') c.filter = 'grayscale(1) brightness(0.6)'
  emojiAt(c, '🔥', fx, fy, 250)
  c.restore()
  c.filter = 'none'
  if (v.state === 'out') emojiAt(c, '💨', fx + 110, fy - 90, 80)
  const num = String(v.count)
  const big = num.length >= 3 ? 190 : 230
  text(c, num, PAD + 320, fy + 80, big, 800, v.state === 'out' ? DIM : '#fff')
  const nw = measure(c, num, big, 800)
  text(c, plural(v.count, 'день', 'дня', 'дней'), PAD + 336 + nw, fy + 10, 40, 800, v.state === 'out' ? DIM : '#fff')
  text(c, 'подряд', PAD + 336 + nw, fy + 58, 30, 600, SUB)
  text(c, `рекорд ${v.best}`, PAD + 336 + nw, fy + 98, 26, 600, DIM)
  y += 320
  // статус
  const status = v.milestone ? `🎉 ${v.milestone} дней подряд — новый уровень!` : v.state === 'lit' ? '✅ Сегодня засчитан — огонь горит' : v.state === 'risk' ? `⏳ До полуночи ${v.left} — отметьтесь все` : '💨 Огонь погас — начните серию заново'
  const sBg = v.milestone ? grad(c, PAD, y, W - PAD * 2, 64, theme) : v.state === 'risk' ? 'rgba(255,159,10,0.2)' : v.state === 'lit' ? 'rgba(48,209,88,0.18)' : 'rgba(255,255,255,0.08)'
  fillRR(c, PAD, y, W - PAD * 2, 64, 32, sBg)
  text(c, fit(c, status, W - PAD * 2 - 40, 28, 700), W / 2, y + 43, 28, 700, v.milestone && (v.tier === 'silver' || v.tier === 'gold') ? '#1c1c1e' : v.state === 'risk' ? '#ffb340' : '#fff', 'center')
  y += 96
  // неделя
  const dw = (W - PAD * 2) / 7
  v.week.forEach((d, i) => {
    const cx = PAD + dw * i + dw / 2
    const cy = y + 56
    if (d.status === 'done') {
      circle(c, cx, cy, 46, grad(c, cx - 46, cy - 46, 92, 92, ['#ffb340', '#ff375f']))
      emojiAt(c, '🔥', cx, cy + 2, 46)
    } else if (d.status === 'frozen') {
      circle(c, cx, cy, 46, grad(c, cx - 46, cy - 46, 92, 92, ['#64d2ff', '#0a84ff']))
      emojiAt(c, '🛟', cx, cy + 2, 44)
    } else if (d.status === 'miss') {
      circle(c, cx, cy, 46, 'rgba(255,255,255,0.08)')
      text(c, '×', cx, cy + 16, 48, 600, DIM, 'center')
    } else if (d.status === 'today') {
      c.setLineDash([10, 8])
      c.lineWidth = 4
      c.strokeStyle = '#ff9f0a'
      c.beginPath()
      c.arc(cx, cy, 44, 0, Math.PI * 2)
      c.stroke()
      c.setLineDash([])
      text(c, '?', cx, cy + 14, 40, 800, '#ff9f0a', 'center')
    } else circle(c, cx, cy, 46, 'rgba(255,255,255,0.04)')
    text(c, d.label, cx, y + 140, 24, 700, i === 6 ? '#fff' : DIM, 'center')
  })
  y += 190
  // участники
  text(c, 'СЕГОДНЯ', PAD, y + 20, 22, 700, DIM, 'left', 2)
  text(c, v.freeze ? '🛟 спасательный круг есть' : '🛟 круг на этой неделе использован', W - PAD, y + 20, 22, 600, v.freeze ? '#64d2ff' : DIM, 'right')
  y += 50
  const cw = (W - PAD * 2) / 5
  v.members.forEach((m, i) => {
    const cx = PAD + cw * (i % 5) + cw / 2
    const cy = y + Math.floor(i / 5) * 170
    avatar(c, m.p, cx - 50, cy, 100, m.checked ? '#30d158' : 'rgba(255,255,255,0.16)', !m.checked)
    if (m.checked) {
      circle(c, cx + 36, cy + 86, 22, '#30d158')
      checkMark(c, cx + 36, cy + 87, 16, '#fff', 4)
    } else {
      circle(c, cx + 36, cy + 86, 22, '#3a3a3c')
      emojiAt(c, '⏳', cx + 36, cy + 87, 22)
    }
    text(c, fit(c, firstName(m.p.name), cw - 10, 26, 600), cx, cy + 140, 26, 600, m.checked ? '#fff' : SUB, 'center')
  })
  if (!v.members.length) text(c, 'Жми «🔥 Я тут» — и ты в стрике', W / 2, y + 60, 28, 600, SUB, 'center')
  footer(c, h, 'Стрик', v.state === 'risk' ? `до полуночи ${v.left}` : undefined)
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
  const t = THEMES[v.theme] ?? THEMES.purple
  const h =
    v.kind === 'list' ? hList(v) : v.kind === 'spy' ? hSpy(v) : v.kind === 'quiz' ? hQuiz(v) : v.kind === 'poll' ? hPoll(v) : v.kind === 'test' ? hTest(v) : v.kind === 'mood' ? hMood(v) : hStreak(v)
  const cv = lib.createCanvas(W, h)
  const c = cv.getContext('2d')
  if (v.kind === 'list') drawList(c, v, h, t)
  else if (v.kind === 'spy') drawSpy(c, v, h, t)
  else if (v.kind === 'quiz') drawQuiz(c, v, h, t)
  else if (v.kind === 'poll') drawPoll(c, v, h, t)
  else if (v.kind === 'test') drawTest(c, v, h, t)
  else if (v.kind === 'mood') drawMood(c, v, h, t)
  else drawStreak(c, v, h, t)
  return cv.toBuffer('image/jpeg', 92)
}
