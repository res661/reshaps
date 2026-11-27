/**
 * Иконки для инлайн-списка @reshapsbot: квадрат со скруглением и градиентом, как в «Настройках» iOS.
 * Рисуются один раз и отдаются по /thumb/<key>.png (через туннель).
 */
import { canvasLib } from './render.ts'

export const THUMBS: Record<string, { emoji: string; from: string; to: string }> = {
  list: { emoji: '✅', from: '#32d74b', to: '#1f8f35' },
  spy: { emoji: '🕵️', from: '#5e5ce6', to: '#3634a3' },
  quiz: { emoji: '🧠', from: '#ff9f0a', to: '#c93400' },
  poll: { emoji: '📊', from: '#ff375f', to: '#c9184a' },
  test: { emoji: '💞', from: '#ff6482', to: '#d70015' },
  mood: { emoji: '🌈', from: '#64d2ff', to: '#0a84ff' },
  streak: { emoji: '🔥', from: '#ff9f0a', to: '#ff375f' },
  app: { emoji: '✨', from: '#2c2c2e', to: '#1c1c1e' },
}

const cache = new Map<string, Buffer>()
const SIZE = 160

export async function thumbPng(key: string): Promise<Buffer | null> {
  const t = THUMBS[key]
  if (!t) return null
  const hit = cache.get(key)
  if (hit) return hit
  const lib = await canvasLib()
  if (!lib) return null
  const cv = lib.createCanvas(SIZE, SIZE)
  const c = cv.getContext('2d')
  c.fillStyle = '#000'
  c.fillRect(0, 0, SIZE, SIZE)
  const g = c.createLinearGradient(0, 0, 0, SIZE)
  g.addColorStop(0, t.from)
  g.addColorStop(1, t.to)
  c.fillStyle = g
  const r = 38
  c.beginPath()
  c.moveTo(r, 0)
  c.arcTo(SIZE, 0, SIZE, SIZE, r)
  c.arcTo(SIZE, SIZE, 0, SIZE, r)
  c.arcTo(0, SIZE, 0, 0, r)
  c.arcTo(0, 0, SIZE, 0, r)
  c.closePath()
  c.fill()
  // лёгкий блик сверху
  const gl = c.createLinearGradient(0, 0, 0, SIZE / 2)
  gl.addColorStop(0, 'rgba(255,255,255,0.18)')
  gl.addColorStop(1, 'rgba(255,255,255,0)')
  c.fillStyle = gl
  c.fill()
  c.font = `86px 'Segoe UI Emoji', 'Noto Color Emoji', 'Apple Color Emoji', sans-serif`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText(t.emoji, SIZE / 2, SIZE / 2 + 5)
  const buf: Buffer = cv.toBuffer('image/png')
  cache.set(key, buf)
  return buf
}
