/**
 * Размер фото и крошечная размытая заглушка (≈20 px JPEG в data URL),
 * чтобы карточка сразу занимала правильную высоту и не прыгала при загрузке.
 * Считается один раз и лежит рядом с файлом (<name>.meta.json).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { canvasLib } from '../cards/render.ts'
import { etherMediaPath } from './media.ts'

export type PhotoMeta = { w: number; h: number; thumb?: string }

const cache = new Map<string, PhotoMeta | null>()
const pending = new Set<string>()

function nameOf(url: string) {
  return url.match(/^\/ether-media\/([A-Za-z0-9._-]+)$/)?.[1]
}

/** Размеры из заголовка JPEG/PNG/WebP — без декодирования. */
export function sniffSize(buf: Buffer): { w: number; h: number } | null {
  if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }
  if (buf.length > 30 && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') {
    const kind = buf.slice(12, 16).toString()
    if (kind === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff }
    if (kind === 'VP8L') {
      const b = buf.readUInt32LE(21)
      return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 }
    }
    if (kind === 'VP8X') return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) }
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return null
      const m = buf[i + 1]!
      const len = buf.readUInt16BE(i + 2)
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) }
      i += 2 + len
    }
  }
  return null
}

async function compute(url: string): Promise<PhotoMeta | null> {
  const name = nameOf(url)
  if (!name) return null
  const file = etherMediaPath(name)
  const side = `${file}.meta.json`
  try {
    if (existsSync(side)) return JSON.parse(readFileSync(side, 'utf8')) as PhotoMeta
  } catch {
    /* пересчитаем */
  }
  if (!existsSync(file)) return null
  const buf = readFileSync(file)
  const size = sniffSize(buf)
  if (!size || !size.w || !size.h) return null
  const meta: PhotoMeta = { ...size }
  try {
    const lib = await canvasLib()
    if (lib) {
      const img = await lib.loadImage(buf)
      const tw = size.w >= size.h ? 20 : Math.max(4, Math.round((20 * size.w) / size.h))
      const th = size.w >= size.h ? Math.max(4, Math.round((20 * size.h) / size.w)) : 20
      const cv = lib.createCanvas(tw, th)
      cv.getContext('2d').drawImage(img, 0, 0, tw, th)
      meta.thumb = `data:image/jpeg;base64,${cv.toBuffer('image/jpeg', 60).toString('base64')}`
    }
  } catch {
    /* без заглушки — только размеры */
  }
  try {
    writeFileSync(side, JSON.stringify(meta))
  } catch {
    /* не страшно */
  }
  return meta
}

/** Есть в кэше — вернём; нет — посчитаем в фоне и вернём undefined. */
export function photoMeta(url?: string): PhotoMeta | undefined {
  if (!url) return undefined
  if (cache.has(url)) return cache.get(url) ?? undefined
  void warmPhotoMeta(url)
  return undefined
}

export async function warmPhotoMeta(url?: string) {
  if (!url || cache.has(url) || pending.has(url)) return cache.get(url ?? '') ?? undefined
  pending.add(url)
  try {
    const m = await compute(url)
    cache.set(url, m)
    return m ?? undefined
  } finally {
    pending.delete(url)
  }
}
