/** Превью публичного канала: https://t.me/s/<username>. Только для выбора постов владельцем. Чужие переписки не пишем. */

import { writeFileSync } from 'node:fs'
import { extname } from 'node:path'
import { mediaPath, mediaUrl } from './media.ts'

const testMode = () => process.env.RESHAPS_SWIPE_TEST === '1'
import type { FeaturedPost } from './types.ts'

export type PreviewPost = {
  id: string
  messageId: number
  username: string
  kind: 'photo' | 'text'
  title?: string
  text: string
  photoUrl?: string
  photo?: string
  views: number
  date: number
  link: string
}

const TTL_MS = 5 * 60_000
const cache = new Map<string, { at: number; posts: PreviewPost[] }>()

/** Подмена запроса в тестах — без сети */
export const previewHooks: { fetchHtml?: (username: string) => Promise<string> } = {}

export function clearPreviewCache() {
  cache.clear()
}

export function parseViews(raw: string): number {
  const s = raw.replace(/\s/g, '').replace(',', '.')
  const m = s.match(/^([\d.]+)(K|M|B|тыс\.?|млн)?$/i)
  if (!m) {
    const n = Number(s.replace(/[^\d]/g, ''))
    return Number.isFinite(n) ? n : 0
  }
  const n = Number(m[1])
  if (!Number.isFinite(n)) return 0
  const suf = (m[2] ?? '').toLowerCase()
  if (suf === 'k' || suf.startsWith('тыс')) return Math.round(n * 1_000)
  if (suf === 'm' || suf.startsWith('млн')) return Math.round(n * 1_000_000)
  if (suf === 'b') return Math.round(n * 1_000_000_000)
  return Math.round(n)
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
}

function htmlText(html: string): string {
  const t = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, '')
  return decodeEntities(t).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

function titleOf(text: string): string | undefined {
  const first = text.split('\n')[0]?.trim()
  if (first && first.length <= 80 && text.includes('\n')) return first
  return undefined
}

export function parseTmePreview(html: string, fallbackUser = ''): PreviewPost[] {
  const posts: PreviewPost[] = []
  const re = /<div class="tgme_widget_message\b[^>]*\bdata-post="([^"]+)"[^>]*>([\s\S]*?)(?=<div class="tgme_widget_message\b|<\/section|$)/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    const data = m[1]
    const body = m[2]
    const parts = data.split('/')
    const username = parts[0] || fallbackUser
    const messageId = Number(parts[1])
    if (!username || !/^[A-Za-z0-9_]{4,32}$/.test(username) || !Number.isInteger(messageId) || messageId <= 0) continue
    const textMatch = body.match(/class="tgme_widget_message_text\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i)
    const text = textMatch ? htmlText(textMatch[1]) : ''
    const photoMatch = body.match(/tgme_widget_message_photo_wrap[^>]*style="[^"]*background-image:\s*url\('([^']+)'\)/i)
      ?? body.match(/tgme_widget_message_photo_wrap[^>]*style="[^"]*background-image:\s*url\(&quot;([^&]+)&quot;\)/i)
    const photoUrl = photoMatch ? decodeEntities(photoMatch[1]) : undefined
    const viewsMatch = body.match(/tgme_widget_message_views[^>]*>([^<]+)/i)
    const timeMatch = body.match(/<time[^>]*datetime="([^"]+)"/i)
    const date = timeMatch ? Math.floor(new Date(timeMatch[1]).getTime() / 1000) : 0
    if (!text && !photoUrl) continue
    posts.push({
      id: `s:${username}:${messageId}`,
      messageId,
      username,
      kind: photoUrl ? 'photo' : 'text',
      title: titleOf(text),
      text,
      photoUrl,
      views: viewsMatch ? parseViews(viewsMatch[1]) : 0,
      date: Number.isFinite(date) ? date : 0,
      link: `https://t.me/${username}/${messageId}`,
    })
  }
  // самые новые — последние на странице; берём 10 свежих
  return posts.slice(-10).reverse()
}

export async function fetchPreviewHtml(username: string): Promise<string> {
  if (previewHooks.fetchHtml) return previewHooks.fetchHtml(username)
  if (testMode()) return ''
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 10000)
  try {
    const res = await fetch(`https://t.me/s/${username}`, {
      signal: ctrl.signal,
      headers: { 'user-agent': 'ReshapsPreview/1.0', accept: 'text/html' },
      redirect: 'follow',
    })
    if (!res.ok) return ''
    const url = new URL(res.url)
    if (url.hostname !== 't.me' && !url.hostname.endsWith('.t.me')) return ''
    return await res.text()
  } catch (err) {
    console.warn('[swipe] preview', (err as Error).message)
    return ''
  } finally {
    clearTimeout(timer)
  }
}

export async function previewPosts(username: string): Promise<PreviewPost[]> {
  if (!/^[A-Za-z0-9_]{4,32}$/.test(username)) return []
  const hit = cache.get(username.toLowerCase())
  if (hit && Date.now() - hit.at < TTL_MS) return hit.posts
  const html = await fetchPreviewHtml(username)
  const posts = html ? parseTmePreview(html, username) : []
  // пустой ответ не кэшируем надолго — иначе хук/сеть после сбоя молчат 5 минут
  if (posts.length) cache.set(username.toLowerCase(), { at: Date.now(), posts })
  return posts
}

export function previewById(id: string): PreviewPost | undefined {
  const m = id.match(/^s:([A-Za-z0-9_]{4,32}):(\d+)$/)
  if (!m) return undefined
  const list = cache.get(m[1].toLowerCase())
  return list?.posts.find((p) => p.id === id)
}

export function asFeaturedPreview(p: PreviewPost): FeaturedPost {
  return {
    id: p.id,
    kind: p.kind,
    title: p.title,
    text: p.text,
    photo: p.photo,
    views: p.views,
    date: p.date,
    reactions: [],
  }
}

const PHOTO_HOST = /(^|\.)telesco\.pe$/i

export function allowedPhotoHost(host: string): boolean {
  return PHOTO_HOST.test(host)
}

/** Скачать первое фото выбранного превью (только cdn telesco.pe). В карточке хранится уже локальная копия. */
export async function savePreviewPhoto(p: PreviewPost): Promise<string | undefined> {
  if (p.photo) return p.photo
  if (!p.photoUrl) return undefined
  if (testMode()) {
    p.photo = p.photoUrl
    return p.photo
  }
  let url: URL
  try {
    url = new URL(p.photoUrl)
  } catch {
    return undefined
  }
  if (url.protocol !== 'https:' || !allowedPhotoHost(url.hostname)) return undefined
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 15000)
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'user-agent': 'ReshapsPreview/1.0' }, redirect: 'follow' })
    if (!res.ok) return undefined
    const finalHost = new URL(res.url).hostname
    if (!allowedPhotoHost(finalHost)) return undefined
    const buf = Buffer.from(await res.arrayBuffer())
    if (!buf.length || buf.length > 2_000_000) return undefined
    const ext = (extname(url.pathname).toLowerCase() || '.jpg')
    const name = `s_${p.username}_${p.messageId}${ext === '.jpeg' || ext === '.jpg' || ext === '.png' || ext === '.webp' ? ext : '.jpg'}`
    writeFileSync(mediaPath(name), buf)
    p.photo = mediaUrl(name)
    return p.photo
  } catch (err) {
    console.warn('[swipe] preview photo', (err as Error).message)
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

export async function materializePreview(p: PreviewPost): Promise<FeaturedPost> {
  const photo = p.kind === 'photo' ? await savePreviewPhoto(p) : undefined
  return { ...asFeaturedPreview(p), photo }
}
