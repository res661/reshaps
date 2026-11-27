import { myData, wipeMyData } from './privacy.ts'
import { STATUS_MAX, clearStatus, rememberCustom, setStatus } from './bot/status.ts'
import { tg } from './tg.ts'
import { cardJpeg } from './cards/send.ts'
import { thumbPng } from './cards/thumbs.ts'
import { newRequest, rateInfo, reviewStats, reviewsLink, submitFromApp } from './bot/reviews.ts'
import { shareResultFor } from './bot/handlers.ts'
import { createReadStream, existsSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'
import type { AutoreplyStatus, Owner } from './db.ts'
import type { Deal, Order, Project } from './db.ts'
import { countTap, db, getOwner, newId, save, stepsOf } from './db.ts'
import { HOUR, MIN, addReminder, autoreplyText, editDealCard, editProjectCard, moveOrder, pendingThreads, setOrderNote, snoozeTarget, state } from './bot/core.ts'
import { extractDeadline, parseNatural, parseWhen } from './parse.ts'
import { validateInitData } from './validateInitData.ts'

const DIST = resolve('dist')
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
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
  return getOwner(u.id, [u.first_name, u.last_name].filter(Boolean).join(' '), u.username)
}

function cardView(o: Order) {
  const steps = stepsOf(o)
  return {
    id: o.id,
    kind: o.kind ?? 'order',
    title: o.title,
    price: o.price ?? null,
    deadline: o.deadline ?? null,
    step: o.step,
    steps,
    stepName: steps[o.step],
    note: o.note ?? null,
    clientName: o.clientName ?? null,
    ownerName: o.ownerName,
    shares: (o.shares ?? []).length + (o.inlineMessageId ? 1 : 0),
    watchers: (o.watchers ?? []).length,
    updatedAt: o.updatedAt,
  }
}

function projectView(p: Project) {
  return {
    id: p.id,
    title: p.title,
    ownerName: p.ownerName,
    items: p.items.map((i) => ({ text: i.text, takenBy: i.takenBy?.name ?? null, doneBy: i.doneBy?.name ?? null })),
    done: p.items.filter((i) => i.doneBy).length,
    shares: (p.shares ?? []).length + (p.inlineMessageId ? 1 : 0),
    updatedAt: p.updatedAt,
  }
}

function snapshot(owner: Owner) {
  const now = Date.now()
  const unit = owner.settings.testMode ? MIN : HOUR
  return {
    bot: state.botUsername,
    me: { id: owner.id, name: owner.name },
    connected: owner.connected,
    rights: owner.rights,
    status: owner.status ? { emoji: owner.status.emoji, text: owner.status.text, until: owner.status.until ?? null } : null,
    recentStatuses: owner.recentStatuses ?? [],
    statusMax: STATUS_MAX,
    autoreplyPreview: autoreplyText(owner).split('\n')[0],
    categories: (owner.categories ?? []).map((c) => {
      const st = reviewStats(owner.id, c.id)
      return { ...c, rating: st.rating, count: st.count, link: reviewsLink(owner.id, c.id) }
    }),
    reviewSummary: (() => {
      const st = reviewStats(owner.id)
      return { rating: st.rating, count: st.count }
    })(),
    reviewsLink: reviewsLink(owner.id),
    settings: owner.settings,
    reminders: db.reminders
      .filter((r) => r.ownerId === owner.id && r.status === 'active')
      .sort((a, b) => a.dueAt - b.dueAt)
      .map((r) => ({ id: r.id, contactName: r.contactName, contactUsername: r.contactUsername, text: r.text, dueAt: r.dueAt })),
    unanswered: pendingThreads(owner)
      .sort((a, b) => a.lastIncomingAt - b.lastIncomingAt)
      .map((t) => ({
        contactId: t.contactId,
        name: t.name,
        username: t.username,
        since: t.lastIncomingAt,
        overdue: now - t.lastIncomingAt >= owner.settings.unansweredHours * unit,
      })),
    deals: Object.values(db.deals)
      .filter((d) => d.creator.id === owner.id || d.partner?.id === owner.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 50)
      .map((d) => ({
        id: d.id,
        text: d.text,
        deadline: d.deadline,
        status: d.status,
        partner: d.creator.id === owner.id ? d.partner?.name ?? null : d.creator.name,
        shares: (d.shares ?? []).length + (d.inlineMessageId ? 1 : 0),
      })),
    orders: Object.values(db.orders)
      .filter((o) => o.ownerId === owner.id)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 100)
      .map((o) => cardView(o)),
    projects: Object.values(db.projects)
      .filter((p) => p.ownerId === owner.id)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 50)
      .map(projectView),
    notes: Object.values(db.notes)
      .filter((n) => n.ownerId === owner.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 200),
  }
}

const STATUSES: AutoreplyStatus[] = ['busy', 'sleep', 'road', 'custom']
const HHMM = /^\d{1,2}:\d{2}$/

function applySettings(owner: Owner, body: Record<string, unknown>) {
  const s = owner.settings
  if (typeof body.unansweredEnabled === 'boolean') s.unansweredEnabled = body.unansweredEnabled
  if (typeof body.unansweredHours === 'number' && body.unansweredHours >= 1 && body.unansweredHours <= 168)
    s.unansweredHours = Math.round(body.unansweredHours)
  if (typeof body.testMode === 'boolean') s.testMode = body.testMode
  const a = body.autoreply as Record<string, unknown> | undefined
  if (a && typeof a === 'object') {
    if (typeof a.enabled === 'boolean') s.autoreply.enabled = a.enabled
    if (typeof a.status === 'string' && STATUSES.includes(a.status as AutoreplyStatus)) s.autoreply.status = a.status as AutoreplyStatus
    if (typeof a.customText === 'string') s.autoreply.customText = a.customText.slice(0, 500)
    if (typeof a.cooldownHours === 'number' && a.cooldownHours >= 1 && a.cooldownHours <= 48)
      s.autoreply.cooldownHours = Math.round(a.cooldownHours)
    if (typeof a.scheduleEnabled === 'boolean') s.autoreply.scheduleEnabled = a.scheduleEnabled
    if (typeof a.from === 'string' && HHMM.test(a.from)) s.autoreply.from = a.from
    if (typeof a.to === 'string' && HHMM.test(a.to)) s.autoreply.to = a.to
    // новые настройки — новая «сессия отсутствия»: заново отвечаем всем по одному разу
    owner.autoreplySent = {}
  }
  save()
}

async function api(req: IncomingMessage, res: ServerResponse, path: string) {
  const owner = auth(req)
  if (!owner) return send(res, 401, { error: 'unauthorized' })
  if (req.method === 'GET' && path === '/api/state') return send(res, 200, snapshot(owner))
  if (path === '/api/status') {
    const body = (await readBody(req)) as Record<string, unknown>
    if (body.clear) {
      clearStatus(owner)
      return send(res, 200, snapshot(owner))
    }
    if (body.forget) {
      const f = body.forget as { emoji?: string; text?: string }
      owner.recentStatuses = (owner.recentStatuses ?? []).filter((x) => !(x.emoji === f.emoji && x.text === f.text))
      save()
      return send(res, 200, snapshot(owner))
    }
    const emoji = String(body.emoji ?? '').slice(0, 16)
    const text = String(body.text ?? '').slice(0, 64)
    const m = body.minutes === 'morning' ? 'morning' : typeof body.minutes === 'number' ? body.minutes : undefined
    const err = setStatus(owner, emoji, text, m)
    if (err) return send(res, 400, { error: err })
    if (body.custom) rememberCustom(owner, emoji, text.trim())
    return send(res, 200, snapshot(owner))
  }
  if (path === '/api/mydata') {
    if (req.method === 'GET') return send(res, 200, myData(owner.id))
    if (req.method === 'DELETE') {
      wipeMyData(owner.id)
      return send(res, 200, { ok: true })
    }
  }
  const view = path.match(/^\/api\/view\/(\w+)$/)
  if (req.method === 'GET' && view) {
    const o = db.orders[view[1]]
    if (o) {
      if (o.ownerId !== owner.id) {
        o.watchers = [...new Set([...(o.watchers ?? []), owner.id])]
        save()
      }
      return send(res, 200, { type: 'card', own: o.ownerId === owner.id, card: cardView(o) })
    }
    const pr = db.projects[view[1]]
    if (pr) return send(res, 200, { type: 'project', own: pr.ownerId === owner.id, project: projectView(pr) })
    const d = db.deals[view[1]]
    if (d)
      return send(res, 200, {
        type: 'deal',
        own: d.creator.id === owner.id,
        deal: { id: d.id, text: d.text, deadline: d.deadline ?? null, status: d.status, creator: d.creator.name, partner: d.partner?.name ?? null },
      })
    return send(res, 404, { error: 'not_found' })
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
  if (req.method !== 'POST') return send(res, 405, { error: 'method' })
  const body = await readBody(req)
  if (path === '/api/settings') {
    applySettings(owner, body)
    return send(res, 200, snapshot(owner))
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
  m = path.match(/^\/api\/unanswered\/(-?\d+)$/)
  if (m) {
    const t = db.threads[`${owner.id}:${m[1]}`]
    if (!t) return send(res, 404, { error: 'not_found' })
    if (body.action === 'mute') t.muted = true
    if (body.action === 'remind')
      addReminder({
        ownerId: owner.id,
        contactId: t.contactId,
        contactName: t.name,
        contactUsername: t.username,
        text: `Ответить: ${t.name}`,
        dueAt: Date.now() + 2 * HOUR,
        source: 'unanswered',
      })
    save()
    return send(res, 200, snapshot(owner))
  }
  m = path.match(/^\/api\/order\/(\w+)$/)
  if (m) {
    const o = db.orders[m[1]]
    if (!o || o.ownerId !== owner.id) return send(res, 404, { error: 'not_found' })
    if (body.action === 'note') await setOrderNote(o, String(body.note ?? ''))
    else if (body.action === 'delete') delete db.orders[o.id]
    else await moveOrder(o, body.action === 'back' ? -1 : 1)
    save()
    return send(res, 200, snapshot(owner))
  }
  if (path === '/api/card') {
    const kind = body.kind === 'task' ? 'task' : 'order'
    const title = String(body.title ?? '').trim().slice(0, 80)
    if (!title) return send(res, 400, { error: 'title' })
    const dl = body.deadline ? parseWhen(String(body.deadline)) : null
    const now = Date.now()
    const order: Order = {
      id: newId(),
      kind,
      ownerId: owner.id,
      ownerName: owner.name,
      title,
      price: kind === 'order' && body.price ? String(body.price).slice(0, 40) : undefined,
      deadline: dl ?? undefined,
      step: 0,
      clientName: body.client ? String(body.client).slice(0, 60) : undefined,
      shares: [],
      createdAt: now,
      updatedAt: now,
    }
    db.orders[order.id] = order
    save()
    return send(res, 200, { ...snapshot(owner), created: order.id })
  }
  if (path === '/api/tap') {
    const body = await readBody(req)
    if (typeof body.f === 'string') countTap(`app.${body.f}`)
    return send(res, 200, { ok: true })
  }
  if (path === '/api/categories') {
    const body = await readBody(req)
    const cats = (owner.categories ??= [])
    const name = String(body.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)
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
    const body = await readBody(req)
    let categoryId = typeof body.categoryId === 'string' ? body.categoryId : undefined
    // новая категория прямо из листа «Попросить отзыв»
    const nc = body.newCategory as { name?: unknown; emoji?: unknown } | undefined
    const ncName = nc ? String(nc.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 40) : ''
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
    const rq = newRequest(owner, undefined, undefined, categoryId)
    countTap('app.review_request')
    return send(res, 200, { ...snapshot(owner), created: rq.id })
  }
  m = path.match(/^\/api\/prepare\/(\w+)$/)
  if (m) {
    const result = shareResultFor(owner.id, m[1])
    if (!result) return send(res, 404, { error: 'not_found' })
    try {
      const prepared = await tg<{ id: string; expiration_date: number }>('savePreparedInlineMessage', {
        user_id: owner.id,
        result,
        allow_user_chats: true,
        allow_bot_chats: false,
        allow_group_chats: true,
        allow_channel_chats: true,
      })
      db.prepared[prepared.id] = { itemId: m[1], userId: owner.id, at: Date.now(), expiresAt: prepared.expiration_date * 1000 }
      for (const [k, v] of Object.entries(db.prepared)) if (v.expiresAt < Date.now()) delete db.prepared[k]
      save()
      console.log('[prepared]', m[1], 'buttons:', (result.reply_markup?.inline_keyboard ?? []).flat().length)
      return send(res, 200, { id: prepared.id })
    } catch (err) {
      console.error('[prepared] fail', (err as Error).message)
      return send(res, 502, { error: 'prepare_failed' })
    }
  }
  if (path === '/api/project') {
    const title = String(body.title ?? '').trim().slice(0, 60)
    const items = (Array.isArray(body.items) ? body.items : []).map((x) => String(x).trim().slice(0, 80)).filter(Boolean).slice(0, 12)
    if (!title || !items.length) return send(res, 400, { error: 'project' })
    const project: Project = {
      id: newId(),
      ownerId: owner.id,
      ownerName: owner.name,
      title,
      items: items.map((text) => ({ text })),
      shares: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    db.projects[project.id] = project
    save()
    return send(res, 200, { ...snapshot(owner), created: project.id })
  }
  m = path.match(/^\/api\/project\/(\w+)$/)
  if (m) {
    const pr = db.projects[m[1]]
    if (!pr || pr.ownerId !== owner.id) return send(res, 404, { error: 'not_found' })
    const idx = Number(body.index)
    if (body.action === 'add' && String(body.text ?? '').trim() && pr.items.length < 12) pr.items.push({ text: String(body.text).trim().slice(0, 80) })
    if (body.action === 'remove' && pr.items[idx]) pr.items.splice(idx, 1)
    if (body.action === 'reset' && pr.items[idx]) pr.items[idx] = { text: pr.items[idx].text }
    if (body.action === 'delete') delete db.projects[pr.id]
    else {
      pr.updatedAt = Date.now()
      await editProjectCard(pr)
    }
    save()
    return send(res, 200, snapshot(owner))
  }
  if (path === '/api/deal') {
    const raw = String(body.text ?? '').trim().slice(0, 300)
    if (!raw) return send(res, 400, { error: 'text' })
    const dl = extractDeadline(raw)
    const deal: Deal = {
      id: newId(),
      text: dl.rest || raw,
      deadline: dl.deadline,
      deadlineLabel: dl.label,
      creator: { id: owner.id, name: owner.name, confirmed: true },
      status: 'pending',
      createdAt: Date.now(),
      shares: [],
    }
    db.deals[deal.id] = deal
    save()
    return send(res, 200, { ...snapshot(owner), created: deal.id })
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
    addReminder({ ownerId: owner.id, contactId: 0, contactName: 'Заметка', text, dueAt: due, source: 'forward' })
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
  m = path.match(/^\/api\/deal\/(\w+)$/)
  if (m) {
    const d = db.deals[m[1]]
    if (!d || (d.creator.id !== owner.id && d.partner?.id !== owner.id)) return send(res, 404, { error: 'not_found' })
    if (body.action === 'done') d.status = 'done'
    save()
    await editDealCard(d)
    return send(res, 200, snapshot(owner))
  }
  if (path === '/api/test-reminder') {
    addReminder({
      ownerId: owner.id,
      contactId: 0,
      contactName: 'Проверка',
      text: 'Это тестовое напоминание из Reshaps. Так будут выглядеть напоминания о сообщениях',
      dueAt: Date.now() + MIN,
      source: 'forward',
    })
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
    'cache-control': ext === '.html' ? 'no-store' : 'public, max-age=31536000, immutable',
  })
  createReadStream(file).pipe(res)
}

export function startHttp(port: number) {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (url.pathname === '/health') return send(res, 200, { ok: true })
    const thumb = url.pathname.match(/^\/thumb\/([a-z]{2,10})\.png$/)
    if (thumb) {
      void thumbPng(thumb[1]).then((png) => {
        if (!png) {
          res.writeHead(404)
          return res.end()
        }
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=604800', 'content-length': png.length })
        res.end(png)
      })
      return
    }
    const card = url.pathname.match(/^\/card\/([a-f0-9]{20})\.jpg$/)
    if (card) {
      const buf = cardJpeg(card[1])
      if (!buf) {
        res.writeHead(404, { 'content-type': 'text/plain' })
        return res.end('not found')
      }
      res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': buf.length, 'cache-control': 'public, max-age=86400, immutable' })
      return res.end(buf)
    }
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
