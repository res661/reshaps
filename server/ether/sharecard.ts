/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Карточки для шеринга поста Рестайма: 1080×1920 (Stories/TikTok) и 1200×630 (превью ссылки в Telegram).
 * Светлый Apple/Telegram, без свечения. Анонимный автор никогда не раскрывается.
 * Ссылки подписаны HMAC — перебрать чужие посты по id нельзя.
 */
import { createHmac } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { canvasLib } from '../cards/render.ts'
import { ether } from './store.ts'
import { albumOf, etherHooks, expiresOf, savesOf } from './logic.ts'
import { etherMediaPath } from './media.ts'
import type { EtherPost } from './types.ts'
import { pulse } from '../pulse/store.ts'

export type CardFormat = 'story' | 'preview'
export type ShareCardData = {
  id: string
  text: string
  anon: boolean
  author: string
  where: string
  leftMs: number
  life: number
  urgency: 'blue' | 'amber' | 'red'
  saves: number
  burns: number
  reactions: number
  topEmojis: string[]
  expired: boolean
  /** фото поста (/ether-media/...), до 4 штук в карточке; у исчезнувшего — пусто */
  photos: string[]
}

const BLUE = '#007aff'
const AMBER = '#ff9f0a'
const RED = '#ff3b30'
const FONT = "Inter, 'Segoe UI Emoji', 'Noto Color Emoji', 'Apple Color Emoji', sans-serif"
const EMOJI_FONT = "'Segoe UI Emoji', 'Noto Color Emoji', 'Apple Color Emoji', Inter, sans-serif"
const EMOJI_RE = /(\p{Extended_Pictographic}\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*)/u

/** Текст, где эмодзи рисуются цветным шрифтом (иначе Inter отдаёт ❤ контуром). */
function rich(c: any, s: string, x: number, y: number, size: number, weight: number, align: 'left' | 'center' = 'left') {
  const parts = s.split(EMOJI_RE).filter(Boolean)
  const fontOf = (p: string) => `${weight} ${size}px ${EMOJI_RE.test(p) ? EMOJI_FONT : FONT}`
  const widths = parts.map((p) => {
    c.font = fontOf(p)
    return c.measureText(p).width
  })
  const total = widths.reduce((a, b) => a + b, 0)
  let cx = align === 'center' ? x - total / 2 : x
  const prev = c.textAlign
  c.textAlign = 'left'
  parts.forEach((p, i) => {
    c.font = fontOf(p)
    c.fillText(p, cx, y)
    cx += widths[i]!
  })
  c.textAlign = prev
  return total
}

function richWidth(c: any, s: string, size: number, weight: number) {
  return s.split(EMOJI_RE).filter(Boolean).reduce((w, p) => {
    c.font = `${weight} ${size}px ${EMOJI_RE.test(p) ? EMOJI_FONT : FONT}`
    return w + c.measureText(p).width
  }, 0)
}

function secret() {
  return createHmac('sha256', 'reshaps-share').update(process.env.BOT_TOKEN || 'reshaps-dev').digest()
}

/** Подпись ссылки на карточку/страницу поста. */
export function shareSig(id: string) {
  return createHmac('sha256', secret()).update(id).digest('hex').slice(0, 12)
}

export function checkSig(id: string, sig: string | null) {
  return Boolean(sig) && shareSig(id) === sig
}

/** «23 мин», «2 ч 15 мин», «меньше минуты». */
export function leftRu(ms: number) {
  if (ms <= 0) return 'исчез'
  const min = Math.floor(ms / 60_000)
  if (min < 1) return 'меньше минуты'
  if (min < 60) return `${min} мин`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h} ч ${m} мин` : `${h} ч`
}

export function plural(n: number, forms: [string, string, string]) {
  const a = Math.abs(n) % 100
  const b = a % 10
  if (a > 10 && a < 20) return forms[2]
  if (b > 1 && b < 5) return forms[1]
  if (b === 1) return forms[0]
  return forms[2]
}

export function urgencyOf(leftMs: number): ShareCardData['urgency'] {
  if (leftMs < 15 * 60_000) return 'red'
  if (leftMs < 60 * 60_000) return 'amber'
  return 'blue'
}

/** Данные для карточки. Для анонимного поста — только «Аноним». */
export function shareData(p: EtherPost | undefined, id: string, at = etherHooks.now()): ShareCardData {
  if (!p) {
    return { id, text: '', anon: true, author: 'Аноним', where: 'Рестайм', leftMs: 0, life: 0, urgency: 'red', saves: 0, burns: 0, reactions: 0, topEmojis: [], expired: true, photos: [] }
  }
  const exp = expiresOf(p)
  const leftMs = Math.max(0, exp - at)
  const total = Math.max(1, exp - p.createdAt)
  const saves = savesOf(p)
  const counts = Object.entries(p.reactions ?? {}).map(([e, ids]) => [e, ids.length] as const)
  for (const [e, ids] of Object.entries(p.starReactions ?? {})) counts.push([e, ids.length])
  const reactions = counts.reduce((n, [, c]) => n + c, 0)
  const topEmojis = [...counts].sort((a, b) => b[1] - a[1]).filter(([, c]) => c > 0).slice(0, 3).map(([e]) => e)
  const anon = p.author.kind === 'anon'
  const ch = p.author.kind === 'channel' ? ether.channels[String(p.author.channelId)] : undefined
  const user = p.author.kind === 'user' ? pulse.users[String(p.author.id)] : undefined
  const author = anon ? 'Аноним' : ch ? ch.title || 'Канал' : user?.name || 'Рестайм'
  const where = anon ? 'Анонимный пост' : ch ? (ch.username ? `@${ch.username}` : 'Канал') : 'в Рестайме'
  return {
    id: p.id,
    text: p.text || (p.photo ? 'Фото' : ''),
    anon,
    author,
    where,
    leftMs,
    life: Math.max(0, Math.min(1, leftMs / total)),
    urgency: urgencyOf(leftMs),
    saves,
    burns: (p.burnedBy ?? []).length,
    reactions,
    topEmojis,
    expired: leftMs <= 0,
    photos: leftMs <= 0 ? [] : albumOf(p.photo, p.photos).slice(0, 4),
  }
}

export function compact(n: number) {
  if (n < 1000) return String(n)
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`
  if (n < 1_000_000) return `${Math.floor(n / 1000)}K`
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
}

// ---------- рисование ----------

const tint = (u: ShareCardData['urgency']) => (u === 'red' ? RED : u === 'amber' ? AMBER : BLUE)

function font(c: any, size: number, weight = 600) {
  c.font = `${weight} ${size}px ${FONT}`
}

function wrap(c: any, text: string, width: number, maxLines: number) {
  const words = text.replace(/\s+/g, ' ').trim().split(' ')
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (c.measureText(next).width <= width) cur = next
    else {
      if (cur) lines.push(cur)
      cur = w
      if (lines.length === maxLines) break
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur)
  const used = lines.join(' ').length
  if (used < text.replace(/\s+/g, ' ').trim().length && lines.length) {
    let last = lines[lines.length - 1]!
    while (last.length && c.measureText(`${last}…`).width > width) last = last.slice(0, -1)
    lines[lines.length - 1] = `${last.trimEnd()}…`
  }
  return lines
}

function rr(c: any, x: number, y: number, w: number, h: number, r: number, fill: string) {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fillStyle = fill
  c.fill()
}

/** Логотип Reshaps (server/assets/logo-mark.png), загружается один раз. */
let logoImg: any = null
const LOGO_PATH = fileURLToPath(new URL('../assets/logo-mark.png', import.meta.url))
async function loadLogo(lib: any) {
  if (logoImg || !existsSync(LOGO_PATH)) return logoImg
  try {
    logoImg = await lib.loadImage(readFileSync(LOGO_PATH))
  } catch {
    logoImg = null
  }
  return logoImg
}

/** Для тестов: логотип загружен и рисуется на карточках. */
export const hasLogo = () => !!logoImg

/** Значок Reshaps: настоящий логотип в скруглённом квадрате; запасной вариант — нарисованная искра. */
function mark(c: any, x: number, y: number, s: number) {
  if (logoImg) {
    c.save()
    c.beginPath()
    c.roundRect(x, y, s, s, s * 0.225)
    c.clip()
    c.drawImage(logoImg, x, y, s, s)
    c.restore()
    return
  }
  const g = c.createLinearGradient(x, y, x + s, y + s)
  g.addColorStop(0, '#5e5ce6')
  g.addColorStop(1, '#0a84ff')
  c.beginPath()
  c.roundRect(x, y, s, s, s * 0.26)
  c.fillStyle = g
  c.fill()
  const cx = x + s / 2
  const cy = y + s / 2
  const r = s * 0.3
  const k = r * 0.22
  c.beginPath()
  c.moveTo(cx, cy - r)
  c.quadraticCurveTo(cx + k, cy - k, cx + r, cy)
  c.quadraticCurveTo(cx + k, cy + k, cx, cy + r)
  c.quadraticCurveTo(cx - k, cy + k, cx - r, cy)
  c.quadraticCurveTo(cx - k, cy - k, cx, cy - r)
  c.fillStyle = '#fff'
  c.fill()
}

function avatar(c: any, x: number, y: number, s: number, d: ShareCardData) {
  const g = c.createLinearGradient(x, y, x + s, y + s)
  if (d.anon) {
    g.addColorStop(0, '#8e8e93')
    g.addColorStop(1, '#48484a')
  } else {
    g.addColorStop(0, '#0a84ff')
    g.addColorStop(1, '#5e5ce6')
  }
  c.beginPath()
  c.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2)
  c.fillStyle = g
  c.fill()
  c.fillStyle = '#fff'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  font(c, s * 0.46, 700)
  c.fillText(d.anon ? '?' : (d.author[0] ?? 'Р').toUpperCase(), x + s / 2, y + s / 2 + s * 0.03)
  c.textBaseline = 'alphabetic'
}

function chip(c: any, x: number, y: number, h: number, label: string, fg: string, bg: string, size: number) {
  const w = richWidth(c, label, size, 600) + h * 0.9
  rr(c, x, y, w, h, h / 2, bg)
  c.fillStyle = fg
  c.textBaseline = 'middle'
  rich(c, label, x + h * 0.45, y + h / 2 + 1, size, 600)
  c.textBaseline = 'alphabetic'
  return w
}

/** Текст поста; в режиме тизера — первые слова видно, дальше размыто. */
function drawText(c: any, lib: any, d: ShareCardData, x: number, y: number, width: number, size: number, lh: number, maxLines: number, teaser: boolean) {
  font(c, size, 500)
  const body = d.expired ? 'Этот пост уже исчез. Здесь были слова, которых больше нет.' : d.text || ' '
  const lines = wrap(c, body, width, maxLines)
  const blurAll = d.expired
  const clearWords = teaser ? 3 : Infinity
  c.textAlign = 'left'
  c.fillStyle = '#000'
  if (!teaser && !blurAll) {
    lines.forEach((l, i) => c.fillText(l, x, y + size + i * lh))
    return lines.length
  }
  // первая строка: несколько слов чётко, хвост — в размытый слой
  const words = lines.join(' ').split(' ')
  const head = blurAll ? '' : words.slice(0, clearWords).join(' ')
  const layer = lib.createCanvas(Math.ceil(width + 80), Math.ceil(lines.length * lh + size + 80))
  const lc = layer.getContext('2d')
  font(lc, size, 500)
  lc.fillStyle = '#1c1c1e'
  lc.textAlign = 'left'
  let skip = head.length
  lines.forEach((l, i) => {
    let s = l
    if (skip > 0) {
      const cut = Math.min(skip, s.length)
      s = ' '.repeat(0) + s.slice(cut)
      const pad = lc.measureText(l.slice(0, cut)).width
      lc.fillText(s, 40 + pad, 40 + size + i * lh)
      skip -= cut + 1
    } else lc.fillText(s, 40, 40 + size + i * lh)
  })
  c.save()
  try {
    c.filter = `blur(${Math.round(size * 0.34)}px)`
  } catch {
    /* без фильтра — ниже накроем вуалью */
  }
  c.globalAlpha = 0.9
  c.drawImage(layer, x - 40, y - 40)
  c.restore()
  c.filter = 'none'
  if (head) {
    c.fillStyle = '#000'
    c.fillText(head, x, y + size)
  }
  return lines.length
}

/** Загружает фото поста для карточки (по пути на диске, не по сети). Битые пропускаем. */
async function loadPhotos(lib: any, urls: string[]) {
  const out: any[] = []
  for (const u of urls) {
    const m = u.match(/^\/ether-media\/([A-Za-z0-9._-]+)$/)
    if (!m) continue
    const file = etherMediaPath(m[1]!)
    if (!existsSync(file)) continue
    try {
      out.push(await lib.loadImage(readFileSync(file)))
    } catch {
      /* пропускаем */
    }
  }
  return out
}

/** Картинка «cover» в прямоугольнике со скруглением. */
function cover(c: any, img: any, x: number, y: number, w: number, h: number, r: number, blur = 0) {
  const iw = img.width || 1
  const ih = img.height || 1
  const k = Math.max(w / iw, h / ih)
  const sw = w / k
  const sh = h / k
  c.save()
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.clip()
  if (blur) {
    try {
      c.filter = `blur(${blur}px)`
    } catch {
      /* без фильтра */
    }
  }
  c.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x - blur * 2, y - blur * 2, w + blur * 4, h + blur * 4)
  c.restore()
  c.filter = 'none'
}

/** Высота блока фото для ширины w: одно фото — по пропорции (в пределах), альбом — сетка. */
export function photoBlockHeight(imgs: { width: number; height: number }[], w: number, maxH: number, minH: number) {
  if (!imgs.length) return 0
  if (imgs.length === 1) {
    const a = (imgs[0]!.height || 1) / (imgs[0]!.width || 1)
    return Math.round(Math.max(minH, Math.min(maxH, w * a)))
  }
  if (imgs.length === 2) return Math.round(Math.min(maxH, w * 0.62))
  return Math.round(Math.min(maxH, w * 0.78))
}

/** Сетка как альбом Telegram: 1 — целиком, 2 — рядом, 3 — большое слева + два справа, 4 — 2×2. */
function photoGrid(c: any, imgs: any[], x: number, y: number, w: number, h: number, r: number, gap: number, blur = 0) {
  const n = imgs.length
  if (n === 1) return cover(c, imgs[0], x, y, w, h, r, blur)
  if (n === 2) {
    const cw = (w - gap) / 2
    cover(c, imgs[0], x, y, cw, h, r, blur)
    cover(c, imgs[1], x + cw + gap, y, cw, h, r, blur)
    return
  }
  if (n === 3) {
    const big = Math.round((w - gap) * 0.62)
    const sw = w - gap - big
    const sh = (h - gap) / 2
    cover(c, imgs[0], x, y, big, h, r, blur)
    cover(c, imgs[1], x + big + gap, y, sw, sh, r, blur)
    cover(c, imgs[2], x + big + gap, y + sh + gap, sw, sh, r, blur)
    return
  }
  const cw = (w - gap) / 2
  const ch = (h - gap) / 2
  imgs.slice(0, 4).forEach((im, i) => cover(c, im, x + (i % 2) * (cw + gap), y + Math.floor(i / 2) * (ch + gap), cw, ch, r, blur))
}

function timeLabel(d: ShareCardData) {
  if (d.expired) return 'Пост исчез'
  return `Исчезнет через ${leftRu(d.leftMs)}`
}

export async function renderShareCard(d: ShareCardData, fmt: CardFormat, teaser = false): Promise<Buffer | null> {
  const lib = await canvasLib()
  if (!lib) return null
  await loadLogo(lib)
  const imgs = d.photos?.length ? await loadPhotos(lib, d.photos) : []
  return fmt === 'story' ? story(lib, d, teaser, imgs) : preview(lib, d, teaser, imgs)
}

/** Для тестов: сколько фото попадёт в карточку. */
export async function cardPhotoCount(d: ShareCardData) {
  const lib = await canvasLib()
  return lib ? (await loadPhotos(lib, d.photos ?? [])).length : 0
}

function story(lib: any, d: ShareCardData, teaser: boolean, imgs: any[] = []): Buffer {
  const W = 1080
  const H = 1920
  const cv = lib.createCanvas(W, H)
  const c = cv.getContext('2d')
  const bg = c.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#f2f2f7')
  bg.addColorStop(1, '#e5e5ea')
  c.fillStyle = bg
  c.fillRect(0, 0, W, H)

  // знак сверху (вне зоны интерфейса сторис)
  mark(c, 80, 190, 76)
  font(c, 44, 700)
  c.fillStyle = '#1c1c1e'
  c.textAlign = 'left'
  c.fillText('Рестайм', 180, 243)
  font(c, 34, 500)
  c.fillStyle = '#8e8e93'
  c.textAlign = 'right'
  c.fillText('посты, которые исчезают', W - 80, 241)

  // карточка
  const x = 80
  const w = W - 160
  const pad = 72
  const inner = w - pad * 2
  const wantMedia = photoBlockHeight(imgs, inner, 720, 360)
  const maxLines = wantMedia ? 4 : 9
  const hasText = !(wantMedia && d.text === 'Фото')
  font(c, 66, 500)
  const lines = hasText ? wrap(c, d.expired ? 'Этот пост уже исчез. Здесь были слова, которых больше нет.' : d.text || ' ', inner, maxLines).length : 0
  // карточка (до 1240 px) + кнопка и подпись должны уместиться в 1920: фото ужимаем, текст не трогаем
  const baseH = pad + 112 + 56 + (lines ? 66 + (lines - 1) * 88 : -72) + 72 + 18 + 40 + 60 + 72 + pad
  const mediaH = wantMedia ? Math.max(300, Math.min(wantMedia, 1240 - baseH - 48)) : 0
  const textH = (lines ? 66 + (lines - 1) * 88 : -72) + (mediaH ? mediaH + 48 : 0)
  const statsH = 72
  const h = pad + 112 + 56 + textH + 72 + 18 + 40 + 60 + statsH + pad
  const y = Math.round(360 + Math.max(0, (1240 - h) / 2))
  c.save()
  c.shadowColor = 'rgba(0,0,0,0.08)'
  c.shadowBlur = 60
  c.shadowOffsetY = 18
  rr(c, x, y, w, h, 64, '#ffffff')
  c.restore()

  let cy = y + pad
  avatar(c, x + pad, cy, 112, d)
  font(c, 46, 700)
  c.fillStyle = '#000'
  c.textAlign = 'left'
  c.fillText(d.author, x + pad + 140, cy + 50)
  font(c, 34, 500)
  c.fillStyle = '#8e8e93'
  c.fillText(d.where, x + pad + 140, cy + 98)
  cy += 112 + 56

  if (mediaH) {
    photoGrid(c, imgs, x + pad, cy, inner, mediaH, 28, 8, teaser ? 18 : 0)
    cy += mediaH + 48
  }
  if (lines) drawText(c, lib, d, x + pad, cy, inner, 66, 88, maxLines, teaser && !d.expired)
  cy += (lines ? 66 + (lines - 1) * 88 : -72) + 72

  // полоска жизни
  const col = d.expired ? '#c7c7cc' : tint(d.urgency)
  rr(c, x + pad, cy, inner, 18, 9, '#e5e5ea')
  if (!d.expired) rr(c, x + pad, cy, Math.max(24, inner * d.life), 18, 9, col)
  cy += 18 + 40

  font(c, 44, 700)
  c.fillStyle = col
  c.textAlign = 'left'
  c.fillText(timeLabel(d), x + pad, cy + 44)
  cy += 60 + 20

  let sx = x + pad
  if (d.saves) sx += chip(c, sx, cy, statsH, `⭐ спасли ${d.saves} ${plural(d.saves, ['раз', 'раза', 'раз'])}`, '#248a3d', 'rgba(52,199,89,0.14)', 32) + 14
  if (d.burns) sx += chip(c, sx, cy, statsH, `🔥 сожгли ${d.burns} ${plural(d.burns, ['раз', 'раза', 'раз'])}`, '#d70015', 'rgba(255,59,48,0.12)', 32) + 14
  if (d.reactions && sx < x + w - 260) chip(c, sx, cy, statsH, `${d.topEmojis.slice(0, 2).join('')} ${compact(d.reactions)}`, '#3a3a3c', 'rgba(118,118,128,0.12)', 32)

  // призыв: выразительно, но без баннеров
  const by = Math.max(y + h + 90, 1620)
  font(c, 46, 700)
  const cta = d.expired ? 'Смотри, что ещё живо' : teaser ? 'Открой, пока не исчез' : d.anon ? 'Спаси или сожги' : 'Спаси, пока не исчез'
  const cw = c.measureText(cta).width + 120
  rr(c, (W - cw) / 2, by, cw, 108, 54, d.expired ? '#1c1c1e' : col === BLUE ? BLUE : col)
  c.fillStyle = '#fff'
  c.textAlign = 'center'
  c.fillText(cta, W / 2, by + 70)
  // подпись с логотипом: [лого] в Telegram · @reshapsbot
  font(c, 34, 500)
  const sig = 'в Telegram · @reshapsbot'
  const sw = c.measureText(sig).width
  const ls = 48
  const sx0 = W / 2 - (sw + ls + 16) / 2
  mark(c, sx0, by + 170 - 37, ls)
  c.fillStyle = '#8e8e93'
  c.textAlign = 'left'
  c.fillText(sig, sx0 + ls + 16, by + 170)
  c.textAlign = 'center'
  return cv.toBuffer('image/png')
}

function preview(lib: any, d: ShareCardData, teaser: boolean, imgs: any[] = []): Buffer {
  const W = 1200
  const H = 630
  const cv = lib.createCanvas(W, H)
  const c = cv.getContext('2d')
  c.fillStyle = '#f2f2f7'
  c.fillRect(0, 0, W, H)
  c.save()
  c.shadowColor = 'rgba(0,0,0,0.07)'
  c.shadowBlur = 40
  c.shadowOffsetY = 10
  rr(c, 36, 36, W - 72, H - 72, 44, '#ffffff')
  c.restore()

  const col = d.expired ? '#c7c7cc' : tint(d.urgency)
  mark(c, 88, 84, 56)
  font(c, 34, 700)
  c.fillStyle = '#1c1c1e'
  c.textAlign = 'left'
  c.fillText('Рестайм', 162, 124)
  font(c, 28, 500)
  c.fillStyle = '#8e8e93'
  c.fillText(d.anon ? '· анонимно' : `· ${d.author}`, 162 + c.measureText('Рестайм').width + 56, 123)

  drawText(c, lib, d, 88, 178, 700, 50, 66, 3, teaser && !d.expired)

  rr(c, 88, 440, 700, 14, 7, '#e5e5ea')
  if (!d.expired) rr(c, 88, 440, Math.max(18, 700 * d.life), 14, 7, col)
  font(c, 36, 700)
  c.fillStyle = col
  c.fillText(timeLabel(d), 88, 512)

  // с фото: справа фото/альбом вместо кольца, счётчики — под временем
  if (imgs.length) {
    photoGrid(c, imgs, 828, 72, 300, 486, 28, 6, teaser ? 14 : 0)
    const st = [d.saves ? `⭐ ${d.saves}` : '', d.burns ? `🔥 ${d.burns}` : '', d.reactions ? `${d.topEmojis[0] ?? '❤️'} ${compact(d.reactions)}` : ''].filter(Boolean).join('   ')
    if (st) {
      c.fillStyle = '#3a3a3c'
      rich(c, st, 88, 562, 28, 600)
    }
    return cv.toBuffer('image/png')
  }

  // кольцо-таймер
  const cx = 990
  const cy = 300
  const r = 128
  c.lineCap = 'round'
  c.lineWidth = 22
  c.strokeStyle = '#e5e5ea'
  c.beginPath()
  c.arc(cx, cy, r, 0, Math.PI * 2)
  c.stroke()
  if (!d.expired) {
    c.strokeStyle = col
    c.beginPath()
    c.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, d.life))
    c.stroke()
  }
  const lbl = d.expired ? ['—', 'исчез'] : (() => {
    const min = Math.floor(d.leftMs / 60_000)
    if (min < 1) return ['<1', 'мин']
    if (min < 60) return [String(min), 'мин']
    const h = Math.floor(min / 60)
    return [min % 60 ? `${h}:${String(min % 60).padStart(2, '0')}` : String(h), min % 60 ? 'ч:мин' : 'ч']
  })()
  c.textAlign = 'center'
  font(c, lbl[0]!.length > 3 ? 74 : 96, 800)
  c.fillStyle = '#000'
  c.fillText(lbl[0]!, cx, cy + 22)
  font(c, 30, 600)
  c.fillStyle = '#8e8e93'
  c.fillText(lbl[1]!, cx, cy + 68)

  const stats = [d.saves ? `⭐ ${d.saves}` : '', d.burns ? `🔥 ${d.burns}` : '', d.reactions ? `${d.topEmojis[0] ?? '❤️'} ${compact(d.reactions)}` : ''].filter(Boolean).join('   ')
  if (stats) {
    c.fillStyle = '#3a3a3c'
    rich(c, stats, cx, 510, 30, 600, 'center')
  }
  return cv.toBuffer('image/png')
}
