/**
 * Шеринг поста: подписанные картинки (/s/…), страница с превью для ссылок (/p/…),
 * диплинк в бота (t.me/<bot>?start=p_<id>) — работает без Main Mini App; startapp — если он включён.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { state } from '../bot/core.ts'
import { ether } from './store.ts'
import { checkSig, leftRu, renderShareCard, shareData, shareSig, type CardFormat } from './sharecard.ts'
import { etherHooks, expiresOf } from './logic.ts'

/** id поста → безопасный start-параметр (только [A-Za-z0-9_-]) и обратно. */
export function encodePostId(id: string) {
  return id.replace(/:/g, '_')
}
export function decodePostId(v: string) {
  return v.replace(/_/g, ':')
}

export function baseUrl(req?: IncomingMessage) {
  const fromEnv = (state.webappUrl || '').replace(/\/+$/, '')
  if (fromEnv) return fromEnv
  const host = (req?.headers['x-forwarded-host'] as string) || req?.headers.host || 'localhost'
  const proto = (req?.headers['x-forwarded-proto'] as string) || (host.startsWith('localhost') || host.startsWith('127.') ? 'http' : 'https')
  return `${proto}://${host}`
}

export function shareLinks(postId: string, base: string) {
  const p = ether.posts.find((x) => x.id === postId)
  const enc = encodePostId(postId)
  const k = shareSig(postId)
  const bot = state.botUsername || 'reshapsbot'
  const left = p ? Math.max(0, expiresOf(p) - etherHooks.now()) : 0
  const anon = p?.author.kind === 'anon'
  return {
    story: `${base}/s/${enc}/story.png?k=${k}`,
    storyTeaser: `${base}/s/${enc}/story.png?k=${k}&t=1`,
    preview: `${base}/s/${enc}/preview.png?k=${k}`,
    page: `${base}/p/${enc}?k=${k}`,
    pageTeaser: `${base}/p/${enc}?k=${k}&t=1`,
    deep: `https://t.me/${bot}?start=p_${enc}`,
    startapp: state.mainApp ? `https://t.me/${bot}?startapp=p_${enc}` : null,
    left: leftRu(left),
    anon,
    inviteText: `Мой пост исчезнет через ${leftRu(left)} — спаси 🙏`,
    shareText: anon ? 'Анонимный пост в Рестайме — открой, пока не исчез' : `Пост в Рестайме · исчезнет через ${leftRu(left)}`,
  }
}

function esc(s: string) {
  return s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!)
}

/** Публичные маршруты шеринга. Возвращает true, если запрос обработан. */
/** Превью по умолчанию: из собранного dist, иначе из public. */
export function defaultOg(): Buffer | null {
  for (const rel of ['../../dist/og-default.png', '../../public/og-default.png']) {
    const f = fileURLToPath(new URL(rel, import.meta.url))
    if (existsSync(f)) return readFileSync(f)
  }
  return null
}

export function serveShare(req: IncomingMessage, res: ServerResponse, url: URL): boolean {
  const img = url.pathname.match(/^\/s\/([A-Za-z0-9_-]{4,64})\/(story|preview)\.png$/)
  if (img) {
    const id = decodePostId(img[1]!)
    if (!checkSig(id, url.searchParams.get('k'))) {
      res.writeHead(403)
      res.end()
      return true
    }
    const p = ether.posts.find((x) => x.id === id)
    const data = shareData(p, id)
    void renderShareCard(data, img[2] as CardFormat, url.searchParams.get('t') === '1').then((buf) => {
      if (!buf) {
        // без canvas: превью по умолчанию 1200×630 с логотипом (public/og-default.png)
        const og = defaultOg()
        if (img[2] === 'preview' && og) {
          res.writeHead(200, { 'content-type': 'image/png', 'content-length': og.length, 'cache-control': 'public, max-age=60' })
          return res.end(og)
        }
        res.writeHead(503)
        return res.end()
      }
      res.writeHead(200, { 'content-type': 'image/png', 'content-length': buf.length, 'cache-control': 'public, max-age=60' })
      res.end(buf)
    })
    return true
  }
  const page = url.pathname.match(/^\/p\/([A-Za-z0-9_-]{4,64})$/)
  if (page) {
    const id = decodePostId(page[1]!)
    const k = url.searchParams.get('k')
    if (!checkSig(id, k)) {
      res.writeHead(403)
      res.end()
      return true
    }
    const base = baseUrl(req)
    const links = shareLinks(id, base)
    const p = ether.posts.find((x) => x.id === id)
    const d = shareData(p, id)
    const teaser = url.searchParams.get('t') === '1'
    const title = d.expired ? 'Пост уже исчез' : `Исчезнет через ${links.left}`
    const desc = d.expired ? 'Здесь был пост, которого больше нет.' : teaser ? `${d.text.split(/\s+/).slice(0, 3).join(' ')}… открой, пока не исчез` : d.text.slice(0, 180)
    const image = `${links.preview}${teaser ? '&t=1' : ''}`
    const target = links.startapp ?? links.deep
    const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" type="image/png" sizes="32x32" href="${esc(base)}/icons/favicon-32.png">
<link rel="apple-touch-icon" href="${esc(base)}/icons/icon-180.png">
<title>${esc(title)} · Рестайм</title>
<meta property="og:type" content="website">
<meta property="og:site_name" content="Рестайм">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta http-equiv="refresh" content="1;url=${esc(target)}">
<style>body{margin:0;background:#f2f2f7;font:500 17px -apple-system,system-ui,Inter,sans-serif;display:grid;place-items:center;min-height:100vh}main{max-width:560px;padding:24px;text-align:center}img{width:100%;border-radius:20px}img.logo{width:64px;height:64px;border-radius:15px;margin-bottom:16px}a{display:inline-block;margin-top:20px;padding:14px 28px;border-radius:12px;background:#007aff;color:#fff;text-decoration:none;font-weight:600}</style>
</head><body><main><img class="logo" src="${esc(base)}/logo-mark.png" alt="Reshaps"><img src="${esc(image)}" alt=""><a href="${esc(target)}">Открыть в Telegram</a></main></body></html>`
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60' })
    res.end(html)
    return true
  }
  return false
}

/** Ответ бота на /start p_<id>: картинка поста и кнопка, открывающая его прямо в мини-приложении. */
export function startPayloadReply(payload: string) {
  if (!payload.startsWith('p_')) return null
  const enc = payload.slice(2)
  const id = decodePostId(enc)
  const base = baseUrl()
  const links = shareLinks(id, base)
  const p = ether.posts.find((x) => x.id === id)
  const app = (state.webappUrl || base).replace(/\/+$/, '')
  const open = `${app}/?post=${enc}`
  if (!p || expiresOf(p) <= etherHooks.now()) {
    return {
      photo: null,
      text: 'Этот пост уже исчез. В Рестайме всё живёт недолго — загляни, пока остальные посты ещё здесь.',
      button: { text: 'Открыть Рестайм', web_app: { url: `${app}/` } },
    }
  }
  return {
    photo: links.preview,
    text: `⏳ Пост исчезнет через <b>${links.left}</b>.\nСпаси его — продли жизнь звёздами, или просто посмотри, пока не поздно.`,
    button: { text: 'Спасти пост ⭐', web_app: { url: open } },
  }
}
