/** HTTP API огонька: /api/flame/*. Авторизация — та же initData HMAC, что у остального Mini App (owner приходит из http.ts). */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Owner } from '../db.ts'
import { state } from '../bot/core.ts'
import {
  FlameError, createFlame, flameView, inviteInfo, joinFlame, myFlames, requireMember, setMood, setNotify, spark, support, warmth,
} from './logic.ts'
import { flamePng } from './render.ts'
import { flameDb } from './store.ts'
import { prepareFlameInvite, sendFlameChat } from './bot.ts'
import { toJpeg } from '../share/inline.ts'

function send(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

export function inviteLink(code: string) {
  const bot = state.botUsername || 'reshapsbot'
  return `https://t.me/${bot}?start=f_${code}`
}

const key = (body: Record<string, unknown>) => (typeof body.key === 'string' ? body.key.slice(0, 40) : undefined)

export async function flameApi(req: IncomingMessage, res: ServerResponse, path: string, owner: Owner, body: Record<string, unknown>, url: URL) {
  const uid = owner.id
  try {
    const view = (id: string) => {
      const f = requireMember(id, uid)
      return { flame: flameView(f, uid), link: f.status === 'pending' ? inviteLink(f.code) : null }
    }
    if (req.method === 'GET' && path === '/api/flame/list') {
      return send(res, 200, { flames: myFlames(uid).map((f) => ({ ...flameView(f, uid), link: f.status === 'pending' ? inviteLink(f.code) : null })), bot: state.botUsername })
    }
    if (req.method === 'GET' && path === '/api/flame/one') return send(res, 200, view(String(url.searchParams.get('id') ?? '')))
    if (req.method === 'GET' && path === '/api/flame/invite') return send(res, 200, inviteInfo(String(url.searchParams.get('code') ?? ''), uid))
    if (req.method !== 'POST') return send(res, 405, { error: 'method' })
    const id = String(body.id ?? '')
    switch (path) {
      case '/api/flame/create': {
        const f = createFlame(uid, owner.name || 'Друг', owner.tz)
        return send(res, 200, view(f.id))
      }
      case '/api/flame/join': {
        const f = joinFlame(String(body.code ?? ''), uid, owner.name || 'Друг')
        return send(res, 200, view(f.id))
      }
      case '/api/flame/support':
        return send(res, 200, { result: support(id, uid, key(body)), ...view(id) })
      case '/api/flame/spark':
        return send(res, 200, { result: spark(id, uid, key(body)), ...view(id) })
      case '/api/flame/warmth':
        return send(res, 200, { result: warmth(id, uid, key(body)), ...view(id) })
      case '/api/flame/mood':
        setMood(id, uid, String(body.mood ?? ''))
        return send(res, 200, view(id))
      case '/api/flame/notify':
        setNotify(id, uid, Boolean(body.on))
        return send(res, 200, view(id))
      case '/api/flame/prepare': {
        // приглашение сообщением via @бот: картинка + кнопка «Зажечь огонёк ✦»
        const f = requireMember(id, uid)
        if (f.status !== 'pending') return send(res, 409, { error: 'not_pending' })
        return send(res, 200, { ...(await prepareFlameInvite(uid, f)), link: inviteLink(f.code) })
      }
      case '/api/flame/chat': {
        requireMember(id, uid)
        const kind = await sendFlameChat(uid, id)
        return send(res, kind ? 200 : 502, { kind })
      }
    }
    return send(res, 404, { error: 'not_found' })
  } catch (e) {
    if (e instanceof FlameError) return send(res, e.status, { error: e.message })
    throw e
  }
}

/** /flame-img/<id>/<rev>.png — картинка для запасного формата сообщения. rev в пути сбивает кэш Telegram. */
export async function serveFlameImg(res: ServerResponse, pathname: string) {
  const m = pathname.match(/^\/flame-img\/(\w{4,16})\/\d+\.(png|jpg)$/)
  const f = m ? flameDb.flames[m[1]!] : undefined
  const png = f ? await flamePng(f) : null
  const jpg = m?.[2] === 'jpg'
  const buf = jpg ? await toJpeg(png) : png
  if (!buf) {
    res.writeHead(404)
    return res.end()
  }
  res.writeHead(200, { 'content-type': jpg ? 'image/jpeg' : 'image/png', 'content-length': buf.length, 'cache-control': 'public, max-age=300' })
  res.end(buf)
}
