/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Живые карточки-картинки. Рисуем на @napi-rs/canvas (Skia): ~20–60 мс на карточку, без браузера.
 * Если модуль не загрузился — renderCard вернёт null, и бот пришлёт обычную текстовую карточку.
 */
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export type Person = { id: number; name: string; photo?: any }
export type MeetView = {
  kind: 'meet'
  emoji: string
  /** Метка в чипе: «Кино», «Бар»… или «Встреча» */
  tag: string
  title: string
  when?: string
  place?: string
  yes: Person[]
  late: Person[]
  no: Person[]
}
export type ChipView = {
  kind: 'chip'
  emoji: string
  title: string
  total: number
  n: number
  currency: string
  payer: Person
  paid: Person[]
  due?: string
  done: boolean
}
export type ReviewView = {
  kind: 'review'
  state: 'ask' | 'choose' | 'done'
  cat?: { emoji: string; name: string }
  choices?: Array<{ emoji: string; name: string }>
  owner: Person
  stars?: number
  comment?: string
  author?: Person
  date?: string
  rating: number
  count: number
}
export type ProfileView = {
  kind: 'profile'
  owner: Person & { username?: string }
  about?: string
  rating: number
  count: number
  cats: Array<{ emoji: string; name: string; rating: number; count: number }>
  badges: Array<{ emoji: string; title: string; sub: string; color: string }>
}
export type CardView = MeetView | ChipView | ReviewView | ProfileView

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

function starPath(c: Ctx, cx: number, cy: number, r: number) {
  c.beginPath()
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 ? r * 0.48 : r
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    const px = cx + Math.cos(a) * rad
    const py = cy + Math.sin(a) * rad
    if (i) c.lineTo(px, py)
    else c.moveTo(px, py)
  }
  c.closePath()
}

function stars(c: Ctx, n: number, x: number, y: number, size: number, gap: number, glowOn = true) {
  for (let i = 0; i < 5; i++) {
    const cx = x + i * (size + gap) + size / 2
    starPath(c, cx, y + size / 2, size / 2)
    if (i < n) {
      c.save()
      if (glowOn) {
        c.shadowColor = 'rgba(255,214,10,0.45)'
        c.shadowBlur = 22
      }
      c.fillStyle = '#ffd60a'
      c.fill()
      c.restore()
    } else {
      c.lineWidth = 3
      c.strokeStyle = 'rgba(235,235,245,0.3)'
      c.stroke()
    }
  }
}

const money = (n: number) => Math.round(n).toLocaleString('ru-RU').replace(/\u00a0/g, ' ')

// ---------- карточки ----------

function drawMeet(c: Ctx, v: MeetView) {
  const H = 720
  base(c, H, [[W - 60, -20, 560, '#5e5ce6', 0.55], [120, H + 40, 420, '#bf5af2', 0.3]])
  chip(c, fit(c, `${v.emoji} ${v.tag}`, 520, 26), 60, 56)
  if (v.when) chip(c, v.when, W - 60, 56, { bg: 'rgba(94,92,230,0.3)', color: '#c7c6ff', align: 'right' })
  text(c, 'Собираемся?', 56, 214, 76, 800, '#fff', 'left', -2.4)
  const sub = [v.title && v.title.toLowerCase() !== v.tag.toLowerCase() ? v.title : '', v.place].filter(Boolean).join(' · ') || 'Отметься кнопкой ниже'
  text(c, fit(c, sub, 960, 32, 500), 58, 268, 32, 500, SUB)
  const cols: Array<{ label: string; color: string; bg: string; list: Person[]; flex: number; gray?: boolean }> = [
    { label: '✓ Идут', color: '#30d158', bg: 'rgba(48,209,88,0.12)', list: v.yes, flex: 1.65 },
    { label: '⏱ Опоздают', color: '#ff9f0a', bg: 'rgba(255,159,10,0.12)', list: v.late, flex: 1 },
    { label: 'Не идут', color: 'rgba(235,235,245,0.55)', bg: 'rgba(255,255,255,0.06)', list: v.no, flex: 1, gray: true },
  ]
  if (v.late.length === 1) cols[1].label = '⏱ Опоздает'
  if (v.no.length === 1) cols[2].label = 'Не идёт'
  const gap = 18
  const total = W - 120 - gap * 2
  const flexSum = cols.reduce((a, col) => a + col.flex, 0)
  let x = 60
  const y = 312
  const h = 212
  for (const col of cols) {
    const w = (total * col.flex) / flexSum
    fillRR(c, x, y, w, h, 24, col.bg)
    text(c, col.label, x + 26, y + 58, 24, 700, col.color)
    text(c, String(col.list.length), x + w - 26, y + 62, 40, 800, col.color, 'right', -1)
    const s = 72
    const step = s - 14
    const maxAv = Math.max(1, Math.floor((w - 52 - s) / step) + 1)
    const shown = col.list.length > maxAv ? col.list.slice(0, maxAv - 1) : col.list
    shown.forEach((p, i) => avatar(c, p, x + 26 + i * step, y + 86, s, '#222a24', col.gray))
    if (col.list.length > shown.length) {
      const px = x + 26 + shown.length * step
      c.beginPath()
      c.arc(px + s / 2, y + 86 + s / 2, s / 2 + 4, 0, Math.PI * 2)
      c.fillStyle = '#222a24'
      c.fill()
      c.beginPath()
      c.arc(px + s / 2, y + 86 + s / 2, s / 2, 0, Math.PI * 2)
      c.fillStyle = 'rgba(255,255,255,0.16)'
      c.fill()
      text(c, `+${col.list.length - shown.length}`, px + s / 2, y + 86 + s / 2 + 9, 26, 700, '#fff', 'center')
    }
    if (!col.list.length) {
      c.beginPath()
      c.arc(x + 26 + s / 2, y + 86 + s / 2, s / 2 - 2, 0, Math.PI * 2)
      c.setLineDash([7, 7])
      c.lineWidth = 2.5
      c.strokeStyle = 'rgba(235,235,245,0.22)'
      c.stroke()
      c.setLineDash([])
    }
    const names = col.list.map((p) => p.name.split(' ')[0]).join(', ') || '—'
    text(c, fit(c, names, w - 52, 21, 500), x + 26, y + 188, 21, 500, SUB)
    x += w + gap
  }
  const n = v.yes.length + v.late.length
  mark(c, H, 'Встреча', n ? `Будет ${n} ${plural(n, 'человек', 'человека', 'человек')}` : 'Жми кнопку ниже')
}

function drawChip(c: Ctx, v: ChipView) {
  const H = 720
  const per = v.n > 1 ? v.total / v.n : v.total
  const got = Math.min(v.paid.length, v.n)
  const green = v.done
  base(c, H, green
    ? [[W - 120, -40, 620, '#30d158', 0.42], [80, H + 40, 400, '#64d2ff', 0.2]]
    : [[60, -60, 600, '#ff9f0a', 0.45], [W - 60, H + 40, 440, '#ff375f', 0.26]])
  if (v.n > 1) {
    // общий сбор: слева сумма и прогресс, справа кто уже скинул
    chip(c, fit(c, `${v.emoji} ${v.title}`, 400, 26), 60, 56)
    text(c, `СКИНУЛИСЬ · НА ${v.n}`, 60, 186, 24, 600, DIM, 'left', 0.6)
    const tot = money(v.total)
    const big = measure(c, tot, 112, 800, -4.5) > 380 ? 88 : 112
    text(c, tot, 56, 186 + big + 2, big, 800, green ? '#30d158' : '#fff', 'left', -4.5)
    text(c, v.currency, 56 + measure(c, tot, big, 800, -4.5) + 14, 186 + big + 2, big * 0.57, 800, 'rgba(235,235,245,0.6)')
    const perY = 186 + big + 52
    const perS = `по ${money(per)} ${v.currency}`
    text(c, perS, 60, perY, 32, 600, green ? '#30d158' : '#ff9f0a')
    text(c, ' с человека', 60 + measure(c, perS, 32, 600), perY, 32, 600, SUB)
    const barY = perY + 70
    text(c, green ? 'Собрано всё ✓' : `Собрано ${money(per * (got + 1))} ${v.currency}`, 60, barY, 24, 600, '#fff')
    text(c, `${got + 1} из ${v.n}`, 470, barY, 24, 600, SUB, 'right')
    fillRR(c, 60, barY + 18, 410, 18, 9, 'rgba(255,255,255,0.1)')
    const frac = Math.min(1, (got + 1) / v.n)
    const bg = c.createLinearGradient(60, 0, 470, 0)
    bg.addColorStop(0, green ? '#30d158' : '#ff9f0a')
    bg.addColorStop(1, green ? '#64d2ff' : '#ffd60a')
    c.save()
    c.shadowColor = green ? 'rgba(48,209,88,0.6)' : 'rgba(255,159,10,0.6)'
    c.shadowBlur = 24
    fillRR(c, 60, barY + 18, Math.max(18, 410 * frac), 18, 9, bg)
    c.restore()
    // список
    const px = 518
    const pw = W - 60 - px
    const rowsList: Array<{ p?: Person; label: string; note: string; kind: 'payer' | 'ok' | 'wait' }> = [
      { p: v.payer, label: v.payer.name.split(' ')[0], note: 'Платит за всех', kind: 'payer' },
      ...v.paid.map((p) => ({ p, label: p.name.split(' ')[0], note: `${money(per)} ${v.currency}`, kind: 'ok' as const })),
    ]
    const waiting = Math.max(0, v.n - 1 - v.paid.length)
    const maxRows = 4
    let list = rowsList
    if (list.length + (waiting ? 1 : 0) > maxRows) {
      const extra = list.length - (maxRows - (waiting ? 2 : 1))
      list = [...list.slice(0, maxRows - (waiting ? 2 : 1)), { label: `Ещё ${extra}`, note: 'уже скинули', kind: 'ok' }]
    }
    if (waiting) list.push({ label: waiting === 1 ? 'Ждём ещё 1' : `Ждём ещё ${waiting}`, note: `по ${money(per)} ${v.currency}`, kind: 'wait' })
    const rowH = 116
    const ph = list.length * rowH + 20
    fillRR(c, px, 56, pw, ph, 26, 'rgba(0,0,0,0.28)')
    list.forEach((r, i) => {
      const ry = 66 + i * rowH
      if (i) {
        c.fillStyle = 'rgba(255,255,255,0.07)'
        c.fillRect(px + 26, ry, pw - 52, 1.5)
      }
      const ay = ry + (rowH - 64) / 2
      if (r.p) avatar(c, r.p, px + 26, ay, 64)
      else {
        c.beginPath()
        c.arc(px + 58, ay + 32, 30, 0, Math.PI * 2)
        if (r.kind === 'wait') {
          c.setLineDash([6, 6])
          c.lineWidth = 2.5
          c.strokeStyle = 'rgba(255,159,10,0.6)'
          c.stroke()
          c.setLineDash([])
          text(c, '?', px + 58, ay + 42, 28, 700, '#ff9f0a', 'center')
        } else {
          c.fillStyle = 'rgba(48,209,88,0.18)'
          c.fill()
          text(c, '✓', px + 58, ay + 42, 28, 700, '#30d158', 'center')
        }
      }
      const pill = r.kind === 'payer' ? '💳 Платит' : r.kind === 'ok' ? '✓ Скинул' : 'Ждём'
      const pillW = measure(c, pill, 22, 600) + 36 + (r.kind === 'wait' ? 18 : 0)
      text(c, fit(c, r.label, pw - 140 - pillW, 30, 600), px + 110, ry + 54, 30, 600, '#fff')
      text(c, r.note, px + 110, ry + 84, 21, 500, SUB)
      const pxl = px + pw - 26 - pillW
      const py = ry + (rowH - 44) / 2
      const colors = r.kind === 'ok' ? ['rgba(48,209,88,0.16)', '#30d158'] : r.kind === 'wait' ? ['rgba(255,159,10,0.16)', '#ff9f0a'] : ['rgba(255,255,255,0.1)', 'rgba(235,235,245,0.75)']
      fillRR(c, pxl, py, pillW, 44, 22, colors[0])
      if (r.kind === 'wait') {
        c.beginPath()
        c.arc(pxl + 24, py + 22, 5, 0, Math.PI * 2)
        c.fillStyle = '#ff9f0a'
        c.fill()
      }
      text(c, pill, pxl + 18 + (r.kind === 'wait' ? 18 : 0), py + 30, 22, 600, colors[1])
    })
    mark(c, H, 'Скинулись', green ? 'Все скинулись 🎉' : `Скидываем → ${v.payer.name.split(' ')[0]}`)
    return
  }
  // один на один: «Скинь 500 ₽»
  const who = v.paid[0]
  chip(c, fit(c, `${v.emoji} ${v.title}`, 520, 26), 60, 56)
  if (green) chip(c, 'Получено', W - 60, 56, { bg: 'rgba(48,209,88,0.2)', color: '#30d158', align: 'right' })
  else if (who) chip(c, 'Ждёт подтверждения', W - 60, 56, { bg: 'rgba(255,214,10,0.18)', color: '#ffd60a', align: 'right', dot: '#ffd60a' })
  else chip(c, 'Ждём', W - 60, 56, { bg: 'rgba(255,159,10,0.2)', color: '#ff9f0a', align: 'right', dot: '#ff9f0a' })
  const ay = 160
  if (who) {
    avatar(c, who, 60, ay, 92)
    arrow(c, 174, ay + 46, 120, green)
    avatar(c, v.payer, 316, ay, 92)
    text(c, fit(c, `${who.name.split(' ')[0]} → ${v.payer.name.split(' ')[0]}`, 520, 34, 700), 444, ay + 44, 34, 700)
    text(c, green ? 'всё пришло, спасибо!' : 'скинул(а), ждём «Получил»', 444, ay + 80, 24, 500, SUB)
  } else {
    avatar(c, v.payer, 60, ay, 92)
    text(c, fit(c, v.payer.name.split(' ')[0], 700, 34, 700), 176, ay + 44, 34, 700)
    text(c, 'ждёт перевод · скинь и жми кнопку', 176, ay + 80, 24, 500, SUB)
  }
  text(c, green ? 'ПОЛУЧЕНО' : 'СУММА', 60, 378, 24, 600, DIM, 'left', 0.6)
  const amt = money(v.total)
  const big = amt.length > 6 ? 120 : 150
  c.save()
  if (green) {
    c.shadowColor = 'rgba(48,209,88,0.35)'
    c.shadowBlur = 60
  }
  text(c, amt, 54, 378 + big + 4, big, 800, green ? '#30d158' : '#fff', 'left', -6)
  c.restore()
  text(c, v.currency, 54 + measure(c, amt, big, 800, -6) + 16, 378 + big + 4, big * 0.53, 800, green ? 'rgba(48,209,88,0.7)' : 'rgba(235,235,245,0.55)')
  if (green) {
    const cx = W - 60 - 85
    const cy = 470
    c.save()
    c.shadowColor = 'rgba(48,209,88,0.45)'
    c.shadowBlur = 50
    c.shadowOffsetY = 18
    const g = c.createRadialGradient(cx - 25, cy - 30, 10, cx, cy, 90)
    g.addColorStop(0, '#4ae27a')
    g.addColorStop(1, '#1fa74a')
    c.beginPath()
    c.arc(cx, cy, 85, 0, Math.PI * 2)
    c.fillStyle = g
    c.fill()
    c.restore()
    c.beginPath()
    c.moveTo(cx - 34, cy + 2)
    c.lineTo(cx - 10, cy + 26)
    c.lineTo(cx + 36, cy - 22)
    c.lineWidth = 15
    c.lineCap = 'round'
    c.lineJoin = 'round'
    c.strokeStyle = '#fff'
    c.stroke()
  } else if (v.due && !who) {
    text(c, 'СРОК', W - 60, 470, 24, 600, DIM, 'right', 0.6)
    text(c, v.due, W - 60, 520, 44, 700, '#fff', 'right', -1)
  }
  mark(c, H, 'Скинь', green ? 'Получено ✓' : who ? 'Ждём подтверждения' : 'Скинь и жми «Скинул»')
}

function arrow(c: Ctx, x: number, y: number, len: number, solid: boolean) {
  const g = c.createLinearGradient(x, 0, x + len, 0)
  g.addColorStop(0, '#ff9f0a')
  g.addColorStop(1, '#bf5af2')
  c.strokeStyle = g
  c.lineWidth = 5
  c.lineCap = 'round'
  c.lineJoin = 'round'
  if (!solid) c.setLineDash([10, 9])
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(x + len - 12, y)
  c.stroke()
  c.setLineDash([])
  c.beginPath()
  c.moveTo(x + len - 24, y - 11)
  c.lineTo(x + len - 12, y)
  c.lineTo(x + len - 24, y + 11)
  c.stroke()
}

function drawReview(c: Ctx, v: ReviewView) {
  const H = 720
  base(c, H, [[120, -40, 600, '#bf5af2', 0.45], [W - 80, H + 40, 500, '#ff375f', 0.28]])
  const catLabel = v.cat ? `${v.cat.emoji} ${v.cat.name}` : v.state === 'choose' ? '⭐ Выбери категорию' : '⭐ Отзыв'
  chip(c, fit(c, catLabel, 500, 26), 60, 56, { bg: 'rgba(191,90,242,0.22)', color: '#e0b3ff' })
  const ownerFirst = v.owner.name.split(' ')[0]
  const ow = measure(c, ownerFirst, 26, 600)
  text(c, fit(c, ownerFirst, 380, 26, 600), W - 60, 91, 26, 600, SUB, 'right')
  avatar(c, v.owner, W - 60 - Math.min(ow, 380) - 58, 60, 44)
  if (v.state === 'done') {
    stars(c, v.stars ?? 5, 60, 160, 68, 10)
    const quote = v.comment ? `«${v.comment}»` : (v.stars ?? 5) >= 4 ? 'Спасибо за отзыв!' : 'Спасибо за честную оценку'
    const size = v.comment && v.comment.length > 90 ? 40 : 50
    const lines = wrap(c, quote, 920, size, 700, v.comment && v.comment.length > 90 ? 4 : 3)
    lines.forEach((l, i) => text(c, l, 58, 262 + size + i * size * 1.18, size, 700, '#fff', 'left', -1.2))
    const ay = 262 + size * 0.3 + lines.length * size * 1.18 + 26
    if (v.author) {
      avatar(c, v.author, 60, ay, 52)
      text(c, v.author.name.split(' ')[0], 128, ay + 36, 28, 600)
      if (v.date) text(c, `· ${v.date}`, 128 + measure(c, v.author.name.split(' ')[0], 28, 600) + 12, ay + 36, 24, 500, SUB)
    }
  } else {
    text(c, 'Оцени работу', 56, 236, 76, 800, '#fff', 'left', -2.4)
    text(c, fit(c, `${ownerFirst} будет рад твоему отзыву`, 960, 32, 500), 58, 290, 32, 500, SUB)
    stars(c, 0, 60, 350, 76, 14, false)
    if (v.state === 'choose' && v.choices?.length) {
      let x = 60
      const y = 470
      text(c, 'За что оценка?', 60, y, 24, 600, DIM)
      for (const ch of v.choices.slice(0, 4)) {
        const w = measure(c, `${ch.emoji} ${ch.name}`, 24, 600) + 44
        if (x + w > W - 60) break
        x += chip(c, `${ch.emoji} ${ch.name}`, x, y + 22, { size: 24 }) + 12
      }
    } else text(c, 'Одна карточка — один отзыв. Жми звезду ниже', 60, 500, 26, 500, DIM)
  }
  mark(c, H, 'Отзыв', v.count ? `★ ${v.rating.toFixed(1)} · ${v.count} ${plural(v.count, 'отзыв', 'отзыва', 'отзывов')}${v.cat ? ' в категории' : ''}` : 'Первый отзыв')
}

function drawProfile(c: Ctx, v: ProfileView) {
  const H = 1080
  base(c, H, [[W / 2, -60, 640, '#ff9f0a', 0.34], [W - 40, 40, 520, '#bf5af2', 0.4]])
  const s = 140
  const ax = (W - s) / 2
  const ay = 62
  const ring = c.createConicGradient(3.5, W / 2, ay + s / 2)
  for (const [o, col] of [[0, '#ff9f0a'], [0.25, '#ff375f'], [0.5, '#bf5af2'], [0.75, '#5e5ce6'], [1, '#ff9f0a']] as Array<[number, string]>) ring.addColorStop(o, col)
  c.beginPath()
  c.arc(W / 2, ay + s / 2, s / 2 + 12, 0, Math.PI * 2)
  c.fillStyle = ring
  c.fill()
  c.beginPath()
  c.arc(W / 2, ay + s / 2, s / 2 + 6, 0, Math.PI * 2)
  c.fillStyle = '#1c1c1e'
  c.fill()
  avatar(c, v.owner, ax, ay, s)
  text(c, fit(c, v.owner.name, 900, 60, 800), W / 2, ay + s + 76, 60, 800, '#fff', 'center', -2)
  const handle = [v.owner.username ? `@${v.owner.username}` : '', v.about].filter(Boolean).join(' · ')
  if (handle) text(c, fit(c, handle, 900, 28, 500), W / 2, ay + s + 118, 28, 500, SUB, 'center')
  // рейтинг
  const py = ay + s + 146
  const rs = v.count ? v.rating.toFixed(1) : 'Новичок'
  const cs = v.count ? ` · ${v.count} ${plural(v.count, 'отзыв', 'отзыва', 'отзывов')}` : ''
  const pw = 34 + 14 + measure(c, rs, 36, 800) + measure(c, cs, 26, 600) + 56
  const pxx = (W - pw) / 2
  fillRR(c, pxx, py, pw, 60, 30, 'rgba(255,214,10,0.14)')
  starPath(c, pxx + 28 + 17, py + 30, 17)
  c.fillStyle = '#ffd60a'
  c.fill()
  text(c, rs, pxx + 28 + 34 + 14, py + 43, 36, 800, '#ffd60a')
  text(c, cs, pxx + 28 + 34 + 14 + measure(c, rs, 36, 800), py + 41, 26, 600, SUB)
  // категории
  const cy = py + 88
  const cats = v.cats.slice(0, 4)
  const rowH = 84
  const colors = ['#bf5af2', '#0a84ff', '#ff9f0a', '#30d158']
  if (cats.length) {
    fillRR(c, 60, cy, W - 120, cats.length * rowH + 8, 26, 'rgba(0,0,0,0.28)')
    cats.forEach((k, i) => {
      const y = cy + 4 + i * rowH
      if (i) {
        c.fillStyle = 'rgba(255,255,255,0.07)'
        c.fillRect(88, y, W - 176, 1.5)
      }
      fillRR(c, 88, y + 14, 56, 56, 15, hexA(colors[i], 0.2))
      text(c, k.emoji, 116, y + 54, 30, 400, '#fff', 'center')
      text(c, fit(c, k.name, 200, 30, 600), 164, y + 53, 30, 600)
      fillRR(c, 380, y + 36, 400, 12, 6, 'rgba(255,255,255,0.08)')
      const frac = k.count ? Math.max(0.04, (k.rating - 3) / 2) : 0
      if (frac) fillRR(c, 380, y + 36, 400 * Math.min(1, frac), 12, 6, colors[i])
      const cnt = ` · ${k.count}`
      text(c, cnt, W - 88, y + 52, 24, 500, SUB, 'right')
      text(c, k.count ? k.rating.toFixed(1) : '—', W - 88 - measure(c, cnt, 24, 500), y + 52, 28, 700, '#fff', 'right')
    })
  }
  // значки
  const by = cy + (cats.length ? cats.length * rowH + 8 + 18 : 0)
  const badges = v.badges.slice(0, 3)
  const gap = 16
  const bw = (W - 120 - gap * (badges.length - 1)) / Math.max(1, badges.length)
  const bh = 176
  badges.forEach((b, i) => {
    const x = 60 + i * (bw + gap)
    const g = c.createLinearGradient(x, by, x + bw, by + bh)
    g.addColorStop(0, hexA(b.color, 0.18))
    g.addColorStop(1, hexA(b.color, 0.05))
    fillRR(c, x, by, bw, bh, 24, g)
    rr(c, x + 0.75, by + 0.75, bw - 1.5, bh - 1.5, 24)
    c.lineWidth = 1.5
    c.strokeStyle = hexA(b.color, 0.2)
    c.stroke()
    text(c, b.emoji, x + 22, by + 58, 38, 400)
    const lines = wrap(c, b.title, bw - 44, 26, 700, 2)
    lines.forEach((l, j) => text(c, l, x + 22, by + 100 + j * 30, 26, 700))
    text(c, fit(c, b.sub, bw - 44, 20, 500), x + 22, by + 100 + lines.length * 30 + 4, 20, 500, SUB)
  })
  mark(c, H, 'Профиль', 't.me/reshapsbot')
}

export function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

/** Нарисовать карточку → JPEG. null, если рисовать нечем (тогда шлём текст) */
export async function renderCard(v: CardView): Promise<Buffer | null> {
  const lib = await canvasLib()
  if (!lib) return null
  try {
    const h = v.kind === 'profile' ? 1080 : 720
    const canvas = lib.createCanvas(W, h)
    const c = canvas.getContext('2d')
    if (v.kind === 'meet') drawMeet(c, v)
    else if (v.kind === 'chip') drawChip(c, v)
    else if (v.kind === 'review') drawReview(c, v)
    else drawProfile(c, v)
    return canvas.toBuffer('image/jpeg', 90)
  } catch (err) {
    console.warn('[cards] render failed:', (err as Error).message)
    return null
  }
}
