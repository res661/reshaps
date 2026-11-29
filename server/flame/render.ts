/** PNG огонька для запасного формата (rich message / фото с кнопками). Рисуем ту же форму, что в виджете. */
import { canvasLib } from '../cards/render.ts'
import { FLAME_PATHS, FLAME_SCALE, flamePalette } from './palette.ts'
import { daysWord, nextMilestone, streakOf, tierOf, visualOf, dayKey, VISUAL_LABEL } from './logic.ts'
import type { Flame } from './types.ts'

const FONT = "Inter, 'Noto Color Emoji', sans-serif"
const cache = new Map<string, Buffer>()

export async function flamePng(f: Flame, at = Date.now()): Promise<Buffer | null> {
  const key = `${f.id}:${f.rev}:${dayKey(at, f.tz)}`
  const hit = cache.get(key)
  if (hit) return hit
  const lib = await canvasLib()
  if (!lib) return null
  const W = 1000
  const H = 640
  const cv = lib.createCanvas(W, H)
  const c = cv.getContext('2d')
  const visual = f.status === 'pending' ? 'wait' : visualOf(f, at)
  const tier = tierOf(f)
  const [core, mid, edge, aura] = flamePalette(visual, tier)
  // фон: тёплая ночь, у ослабленного — холоднее
  const bg = c.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, visual === 'weak' ? '#1b2333' : '#22141c')
  bg.addColorStop(1, visual === 'weak' ? '#0e131d' : '#110a10')
  c.fillStyle = bg
  c.fillRect(0, 0, W, H)
  const cx = 300
  const cy = 330
  const au = c.createRadialGradient(cx, cy + 40, 10, cx, cy + 40, 300)
  au.addColorStop(0, aura)
  au.addColorStop(1, 'rgba(0,0,0,0)')
  c.fillStyle = au
  c.fillRect(0, 0, W, H)
  // этапы: кольцо искр вокруг пламени
  for (let i = 0; i < tier; i++) {
    const a = (i / Math.max(1, tier)) * Math.PI * 2 - Math.PI / 2
    c.beginPath()
    c.arc(cx + Math.cos(a) * 230, cy + 10 + Math.sin(a) * 230, 7, 0, Math.PI * 2)
    c.fillStyle = mid
    c.fill()
  }
  if (tier >= 5) {
    c.beginPath()
    c.arc(cx, cy + 10, 250, 0, Math.PI * 2)
    c.strokeStyle = edge
    c.lineWidth = 2
    c.stroke()
  }
  const s = 2.9 * (FLAME_SCALE[visual] ?? 0.8)
  c.save()
  c.translate(cx - 60 * s, cy + 175 - 134 * s)
  c.scale(s, s)
  c.shadowColor = edge
  c.shadowBlur = 30
  for (const [d, col] of [[FLAME_PATHS.outer, edge], [FLAME_PATHS.mid, mid], [FLAME_PATHS.core, core]] as const) {
    c.fillStyle = col
    c.fill(new lib.Path2D(d))
  }
  c.restore()

  const tx = 580
  if (f.status === 'pending') {
    // карточка приглашения
    const inviter = f.members[0]?.name ?? 'Друг'
    c.fillStyle = 'rgba(255,255,255,0.6)'
    c.font = `700 26px ${FONT}`
    c.fillText('ОБЩИЙ ОГОНЁК', tx, 170)
    c.fillStyle = '#ffffff'
    c.font = `800 52px ${FONT}`
    const name = inviter.length > 14 ? inviter.slice(0, 13) + '…' : inviter
    c.fillText(name, tx, 240)
    c.font = `700 40px ${FONT}`
    c.fillText('зовёт тебя', tx, 296)
    c.fillText('разжечь его вдвоём', tx, 346)
    c.fillStyle = 'rgba(255,255,255,0.62)'
    c.font = `600 24px ${FONT}`
    c.fillText('Одна живая искра на двоих.', tx, 404)
    c.fillText('Растёт, когда вы оба рядом.', tx, 436)
    const g = c.createLinearGradient(tx, 0, tx + 330, 0)
    g.addColorStop(0, mid)
    g.addColorStop(1, edge)
    c.fillStyle = g
    c.beginPath()
    c.roundRect(tx, 478, 330, 70, 35)
    c.fill()
    c.fillStyle = '#1a0f0a'
    c.font = `800 28px ${FONT}`
    const label = 'Зажечь огонёк' // ✦ нет в шрифте карточки
    c.fillText(label, tx + (330 - c.measureText(label).width) / 2, 523)
    const buf: Buffer = await cv.encode('png')
    cache.set(key, buf)
    return buf
  }
  const streak = streakOf(f, at)
  c.fillStyle = '#ffffff'
  c.font = `800 64px ${FONT}`
  c.fillText(streak ? `${streak} ${daysWord(streak)}` : visual === 'weak' ? 'Огонёк ослаб' : 'Новый огонёк', tx, 200)
  c.font = `600 30px ${FONT}`
  c.fillStyle = 'rgba(255,255,255,0.7)'
  c.fillText(streak ? 'вместе подряд' : 'Общий огонёк', tx, 246)
  c.fillText(VISUAL_LABEL[visual === 'wait' ? 'small' : visual], tx, 290)
  // участие сегодня
  const today = dayKey(at, f.tz)
  const day = f.days[today] ?? {}
  let y = 360
  for (const m of f.members) {
    const ok = Boolean(day[String(m.id)])
    c.beginPath()
    c.arc(tx + 16, y - 10, 16, 0, Math.PI * 2)
    c.fillStyle = ok ? mid : 'rgba(255,255,255,0.14)'
    c.fill()
    c.fillStyle = ok ? '#1a0f0a' : 'rgba(255,255,255,0.6)'
    c.font = `800 20px ${FONT}`
    c.fillText(ok ? '✓' : '·', tx + 9, y - 3)
    c.fillStyle = '#fff'
    c.font = `600 30px ${FONT}`
    const name = m.name.length > 16 ? m.name.slice(0, 15) + '…' : m.name
    c.fillText(`${name} — ${ok ? 'поддержал(а)' : 'ещё нет'}`, tx + 46, y)
    y += 54
  }
  // прогресс к этапу
  const ms = nextMilestone(f.total)
  c.fillStyle = 'rgba(255,255,255,0.12)'
  c.beginPath()
  c.roundRect(tx, 500, 360, 12, 6)
  c.fill()
  const gr = c.createLinearGradient(tx, 0, tx + 360, 0)
  gr.addColorStop(0, mid)
  gr.addColorStop(1, edge)
  c.fillStyle = gr
  c.beginPath()
  c.roundRect(tx, 500, Math.max(12, 360 * ms.progress), 12, 6)
  c.fill()
  c.fillStyle = 'rgba(255,255,255,0.6)'
  c.font = `600 24px ${FONT}`
  c.fillText(ms.next ? `Всего ${f.total} · до этапа ${ms.next}` : `Всего ${f.total} · все этапы открыты`, tx, 550)
  const buf: Buffer = await cv.encode('png')
  if (cache.size > 200) cache.clear()
  cache.set(key, buf)
  return buf
}
