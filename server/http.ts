import { createReadStream, existsSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'
import { MIN, addReminder, snoozeTarget, state } from './bot/core.ts'
import { newRequest, rateInfo, reviewStats, reviewsLink, submitFromApp } from './bot/reviews.ts'
import type { Owner } from './db.ts'
import { countTap, db, getOwner, newId, save } from './db.ts'
import { parseNatural, parseWhen } from './parse.ts'
import { myData, wipeMyData } from './privacy.ts'
import { validateInitData } from './validateInitData.ts'
import { cardsApi, myCards, mySpaces, spacesApi } from './live/api.ts'
import { linkMode } from './bot/core.ts'
import { cardJpeg } from './live/send.ts'
import { validTz } from './live/streak.ts'
import { thumbPng } from './cards/thumbs.ts'
import { swipeApi } from './swipe/api.ts'
import { serveAvatar, type AvatarKind } from './avatars.ts'
import { serveEtherMedia } from './ether/media.ts'
import { serveSwipeMedia } from './swipe/media.ts'
import { pulseApi } from './pulse/api.ts'
import { channelsEnabled, friendsEnabled } from './pulse/flag.ts'
import { setInitPhoto } from './initPhoto.ts'
import { etherApi } from './ether/api.ts'
import { serveShare } from './ether/share.ts'
import { flameApi, serveFlameImg } from './flame/api.ts'
import { serveShareJpg } from './ether/inline.ts'

const DIST = resolve('dist')
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
}

function send(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

const bodies = new WeakMap<IncomingMessage, Promise<Record<string, unknown>>>()
/** Тело читается один раз: повторный вызов отдаёт то же самое (раньше второй вызов получал пустой объект) */
function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let p = bodies.get(req)
  if (!p) {
    p = readBodyOnce(req)
    bodies.set(req, p)
  }
  return p
}

async function readBodyOnce(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req) {
    size += (c as Buffer).length
    if (size > 64_000) throw new Error('too_big')
    chunks.push(c as Buffer)
  }
  if (!chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
}

function auth(req: IncomingMessage): Owner | null {
  const header = String(req.headers.authorization ?? '')
  const initData = header.startsWith('tma ') ? header.slice(4) : ''
  const result = validateInitData(initData, { maxAgeSec: 7 * 24 * 3600 })
  if (!result.ok || !result.user) return null
  const u = result.user
  const owner = getOwner(u.id, [u.first_name, u.last_name].filter(Boolean).join(' '), u.username)
  setInitPhoto(u.id, u.photo_url)
  // часовой пояс телефона — для стриков и вечерних напоминаний
  const tz = validTz(String(req.headers['x-tz'] ?? ''))
  if (tz && owner.tz !== tz) {
    owner.tz = tz
    save()
  }
  return owner
}

function snapshot(owner: Owner) {
  const st = reviewStats(owner.id)
  return {
    bot: state.botUsername,
    me: { id: owner.id, name: owner.name },
    categories: (owner.categories ?? []).map((c) => {
      const cs = reviewStats(owner.id, c.id)
      return { ...c, rating: cs.rating, count: cs.count, link: reviewsLink(owner.id, c.id) }
    }),
    reviewSummary: { rating: st.rating, count: st.count },
    reviewsLink: reviewsLink(owner.id),
    reminders: db.reminders
      .filter((r) => r.ownerId === owner.id && r.status === 'active')
      .sort((a, b) => a.dueAt - b.dueAt)
      .map((r) => ({ id: r.id, contactName: r.contactName, contactUsername: r.contactUsername, text: r.text, dueAt: r.dueAt })),
    notes: Object.values(db.notes)
      .filter((n) => n.ownerId === owner.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 200),
    cards: myCards(owner.id),
    spaces: mySpaces(owner.id),
    linkMode: linkMode(),
    settings: { streakRemind: owner.streakRemind !== false, tz: owner.tz ?? 'Europe/Warsaw' },
    channels: channelsEnabled(),
    friends: friendsEnabled(),
  }
}

const cleanName = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)

async function api(req: IncomingMessage, res: ServerResponse, path: string) {
  const owner = auth(req)
  if (!owner) return send(res, 401, { error: 'unauthorized' })
  if (path.startsWith('/api/swipe')) {
    if (!channelsEnabled()) return send(res, 404, { error: 'disabled' })
    const body = req.method === 'GET' ? {} : await readBody(req)
    return swipeApi(req, res, path, owner, body)
  }
  if (path.startsWith('/api/pulse')) {
    const body = req.method === 'GET' ? {} : await readBody(req)
    return pulseApi(req, res, path, owner, body)
  }
  if (path.startsWith('/api/ether')) {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const body = req.method === 'GET' || path === '/api/ether/photo' ? {} : await readBody(req)
    return etherApi(req, res, path, owner, body, url)
  }
  if (path.startsWith('/api/flame/')) {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const body = req.method === 'GET' ? {} : await readBody(req)
    return flameApi(req, res, path, owner, body, url)
  }
  if (req.method === 'GET' && path === '/api/state') return send(res, 200, snapshot(owner))
  if (path === '/api/mydata') {
    if (req.method === 'GET') return send(res, 200, myData(owner.id))
    if (req.method === 'DELETE') {
      wipeMyData(owner.id)
      return send(res, 200, { ok: true })
    }
  }
  const rate = path.match(/^\/api\/rate\/(\w+)$/)
  if (rate && req.method === 'GET') {
    const info = rateInfo(rate[1], owner.id)
    return info ? send(res, 200, info) : send(res, 404, { error: 'not_found' })
  }
  if (rate && req.method === 'POST') {
    const b = await readBody(req)
    const stars = Math.round(Number(b.stars))
    if (!(stars >= 1 && stars <= 5)) return send(res, 400, { error: 'stars' })
    const r = await submitFromApp(rate[1], { id: owner.id, first_name: owner.name }, stars, typeof b.comment === 'string' ? b.comment : undefined, typeof b.categoryId === 'string' ? b.categoryId : undefined)
    if (!r.ok) return send(res, r.error === 'not_found' ? 404 : 409, { error: r.error })
    countTap('app.rate')
    return send(res, 200, rateInfo(rate[1], owner.id))
  }
  const rv = path.match(/^\/api\/reviews\/(\d+)(?:\/(\w+))?$/)
  if (rv && req.method === 'GET') {
    const uid = Number(rv[1])
    const target = db.owners[String(uid)]
    const cats = target?.categories ?? []
    const cat = rv[2] ? cats.find((c) => c.id === rv[2]) : undefined
    if (rv[2] && !cat) return send(res, 404, { error: 'not_found' })
    const st = reviewStats(uid, cat?.id)
    return send(res, 200, {
      id: uid,
      own: uid === owner.id,
      name: target?.name ?? 'Пользователь',
      category: cat ?? null,
      categories: cats.map((c) => {
        const cs = reviewStats(uid, c.id)
        return { id: c.id, name: c.name, emoji: c.emoji, rating: cs.rating, count: cs.count }
      }),
      rating: st.rating,
      count: st.count,
      link: reviewsLink(uid, cat?.id),
      dist: [5, 4, 3, 2, 1].map((n) => st.list.filter((r) => r.stars === n).length),
      // публично показываем только имя автора (без фамилии и id)
      reviews: st.list.slice(0, 100).map((r) => ({
        id: r.id,
        stars: r.stars,
        service: cats.find((c) => c.id === r.categoryId)?.name ?? r.service,
        comment: r.comment ?? null,
        author: r.authorName.split(' ')[0],
        createdAt: r.createdAt,
      })),
    })
  }
  if (path.startsWith('/api/spaces')) {
    const r = await spacesApi(req.method ?? 'GET', path, { id: owner.id, name: owner.name }, req.method === 'POST' ? await readBody(req) : {})
    if (r) return send(res, r.code, r.body)
  }
  if (path.startsWith('/api/cards')) {
    const r = await cardsApi(req.method ?? 'GET', path, { id: owner.id, name: owner.name }, req.method === 'POST' ? await readBody(req) : {})
    if (r) return send(res, r.code, r.body)
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'method' })
  const body = await readBody(req)
  if (path === '/api/settings') {
    if (typeof body.streakRemind === 'boolean') owner.streakRemind = body.streakRemind
    save()
    return send(res, 200, snapshot(owner))
  }
  if (path === '/api/tap') {
    if (typeof body.f === 'string') countTap(`app.${body.f}`)
    return send(res, 200, { ok: true })
  }
  if (path === '/api/categories') {
    const cats = (owner.categories ??= [])
    const name = cleanName(body.name)
    const emoji = String(body.emoji ?? '⭐').trim().slice(0, 16) || '⭐'
    if (body.action === 'add') {
      if (!name) return send(res, 400, { error: 'empty' })
      if (cats.length >= 20) return send(res, 400, { error: 'limit' })
      const cat = { id: newId().slice(0, 6), name, emoji, createdAt: Date.now() }
      cats.push(cat)
      save()
      return send(res, 200, { ...snapshot(owner), created: cat.id })
    }
    const cat = cats.find((c) => c.id === body.id)
    if (!cat) return send(res, 404, { error: 'not_found' })
    if (body.action === 'edit') {
      if (name) cat.name = name
      cat.emoji = emoji
    } else if (body.action === 'delete') {
      owner.categories = cats.filter((c) => c.id !== cat.id)
      // отзывы остаются в общем рейтинге, просто без категории
      for (const r of Object.values(db.reviews)) if (r.ownerId === owner.id && r.categoryId === cat.id) r.categoryId = undefined
    }
    save()
    return send(res, 200, snapshot(owner))
  }
  if (path === '/api/review-request') {
    let categoryId = typeof body.categoryId === 'string' ? body.categoryId : undefined
    // новая категория прямо из «Попросить отзыв»
    const nc = body.newCategory as { name?: unknown; emoji?: unknown } | undefined
    const ncName = nc ? cleanName(nc.name) : ''
    if (ncName) {
      const cats = (owner.categories ??= [])
      const found = cats.find((c) => c.name.toLowerCase() === ncName.toLowerCase())
      if (found) categoryId = found.id
      else if (cats.length < 20) {
        const cat = { id: newId().slice(0, 6), name: ncName, emoji: String(nc?.emoji ?? '⭐').slice(0, 16) || '⭐', createdAt: Date.now() }
        cats.push(cat)
        categoryId = cat.id
      }
    }
    const rq = newRequest(owner, categoryId)
    countTap('app.review_request')
    return send(res, 200, { ...snapshot(owner), created: rq.id })
  }
  let m = path.match(/^\/api\/reminder\/(\w+)$/)
  if (m) {
    const rem = db.reminders.find((r) => r.id === m![1] && r.ownerId === owner.id)
    if (!rem) return send(res, 404, { error: 'not_found' })
    if (body.action === 'done' || body.action === 'delete') rem.status = 'done'
    if (body.action === 'snooze') {
      rem.dueAt = body.to === 'tm' || body.to === 'ev' ? snoozeTarget(body.to) : Date.now() + Math.max(1, Number(body.minutes) || 60) * MIN
      rem.status = 'active'
    }
    save()
    return send(res, 200, snapshot(owner))
  }
  if (path === '/api/reminder') {
    let text = String(body.text ?? '').trim().slice(0, 500)
    let due = parseWhen(String(body.when ?? ''))
    // время прямо в тексте («позвонить завтра в 9») важнее чипа по умолчанию
    const natural = body.auto ? parseNatural(text) : null
    if (natural) {
      due = natural.when
      text = natural.text
    }
    if (!text || !due || due <= Date.now()) return send(res, 400, { error: 'when' })
    addReminder({ ownerId: owner.id, contactId: 0, contactName: 'Заметка', text, dueAt: due, source: 'app' })
    return send(res, 200, snapshot(owner))
  }
  if (path === '/api/note') {
    const text = String(body.text ?? '').trim().slice(0, 2000)
    if (!text) return send(res, 400, { error: 'text' })
    const note = { id: newId(), ownerId: owner.id, text, tag: String(body.tag ?? '').slice(0, 20), createdAt: Date.now() }
    db.notes[note.id] = note
    save()
    return send(res, 200, snapshot(owner))
  }
  m = path.match(/^\/api\/note\/(\w+)$/)
  if (m) {
    const n = db.notes[m[1]]
    if (!n || n.ownerId !== owner.id) return send(res, 404, { error: 'not_found' })
    if (body.action === 'delete') delete db.notes[n.id]
    save()
    return send(res, 200, snapshot(owner))
  }
  return send(res, 404, { error: 'not_found' })
}

function serveStatic(res: ServerResponse, urlPath: string) {
  const clean = normalize(decodeURIComponent(urlPath)).replace(/^([/\\])+/, '')
  let file = join(DIST, clean)
  if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html')
  if (!existsSync(file)) {
    res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' })
    return res.end('Mini app не собран: npm run build')
  }
  const ext = extname(file)
  res.writeHead(200, {
    'content-type': TYPES[ext] ?? 'application/octet-stream',
    // хэшированные сборкой файлы — навсегда; иконки/логотип/манифест — на сутки (могут смениться)
    'cache-control': ext === '.html' ? 'no-store' : clean.startsWith('assets') ? 'public, max-age=31536000, immutable' : 'public, max-age=86400',
  })
  createReadStream(file).pipe(res)
}

export function startHttp(port: number) {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (url.pathname === '/health') return send(res, 200, { ok: true })
    if ((url.pathname.startsWith('/s/') || url.pathname.startsWith('/p/')) && serveShare(req, res, url)) return
    const card = url.pathname.match(/^\/card\/([a-f0-9]{20})\.jpg$/)
    if (card) {
      const buf = cardJpeg(card[1])
      if (!buf) {
        res.writeHead(404)
        return res.end()
      }
      res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': buf.length, 'cache-control': 'public, max-age=86400' })
      return res.end(buf)
    }
    const thumb = url.pathname.match(/^\/thumb\/(\w+)\.png$/)
    if (thumb) {
      void thumbPng(thumb[1]).then((buf) => {
        if (!buf) {
          res.writeHead(404)
          return res.end()
        }
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' })
        res.end(buf)
      })
      return
    }
    if (url.pathname.startsWith('/swipe-media/')) return serveSwipeMedia(res, url.pathname)
    if (url.pathname.startsWith('/ether-media/')) return serveEtherMedia(res, url.pathname)
    if (url.pathname.startsWith('/flame-img/')) return void serveFlameImg(res, url.pathname)
    if (url.pathname.startsWith('/sj/') && serveShareJpg(res, url)) return
    const av = url.pathname.match(/^\/avatar\/(u|c)\/(-?\d+)$/)
    if (av) return serveAvatar(res, av[1] as AvatarKind, Number(av[2]))
    // макет: чужие API выключены, свайп живой
    if (
      process.env.RESHAPS_FULL !== '1' &&
      (url.pathname.startsWith('/api/') || url.pathname.startsWith('/card/') || url.pathname.startsWith('/thumb/')) &&
      !url.pathname.startsWith('/api/swipe') &&
      !url.pathname.startsWith('/api/pulse') &&
      !url.pathname.startsWith('/api/ether') &&
      !url.pathname.startsWith('/api/flame/') &&
      url.pathname !== '/api/state' &&
      url.pathname !== '/api/mydata'
    ) return send(res, 410, { error: 'design_mode' })
    if (url.pathname.startsWith('/api/')) {
      api(req, res, url.pathname).catch((err) => {
        console.error('[api]', (err as Error).message)
        send(res, 500, { error: 'server' })
      })
      return
    }
    serveStatic(res, url.pathname)
  })
  server.listen(port, () => console.log(`[http] http://localhost:${port}`))
  return server
}
