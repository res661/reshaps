import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Owner } from '../db.ts'
import { state } from '../bot/core.ts'
import { PING_KINDS, STATUS_KINDS, type PingKind, type StatusKind } from './types.ts'
import {
  acceptInvite,
  sendPing,
  setGhost,
  setLocOptIn,
  setStatus,
  snapshot,
  startShield,
  touchOpen,
  updateLocation,
  votePoll,
} from './logic.ts'

function send(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

function bot(): string {
  return state.botUsername || 'reshapsbot'
}

export async function pulseApi(req: IncomingMessage, res: ServerResponse, path: string, owner: Owner, body: Record<string, unknown>) {
  try {
    if (req.method === 'GET' && path === '/api/pulse') {
      touchOpen(owner)
      return send(res, 200, snapshot(owner, bot()))
    }
    if (req.method === 'POST' && path === '/api/pulse/open') {
      const r = touchOpen(owner)
      return send(res, 200, { ...snapshot(owner, bot()), justOpened: r })
    }
    if (req.method === 'POST' && path === '/api/pulse/status') {
      const kind = String(body.kind ?? '') as StatusKind
      if (!STATUS_KINDS.includes(kind)) return send(res, 400, { error: 'bad_status' })
      setStatus(owner.id, kind, body.emoji != null ? String(body.emoji).slice(0, 8) : undefined)
      return send(res, 200, snapshot(owner, bot()))
    }
    if (req.method === 'POST' && path === '/api/pulse/ghost') {
      setGhost(owner.id, Boolean(body.on))
      return send(res, 200, snapshot(owner, bot()))
    }
    if (req.method === 'POST' && path === '/api/pulse/geo') {
      if (body.optIn != null) setLocOptIn(owner.id, Boolean(body.optIn))
      if (body.clear) {
        setLocOptIn(owner.id, false)
        return send(res, 200, snapshot(owner, bot()))
      }
      if (body.lat != null && body.lon != null) {
        const lat = Number(body.lat)
        const lon = Number(body.lon)
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
          return send(res, 400, { error: 'bad_coords' })
        }
        updateLocation(owner.id, {
          lat,
          lon,
          acc: body.acc != null ? Number(body.acc) : undefined,
          live: Boolean(body.live),
          speed: body.speed != null ? Number(body.speed) : undefined,
          source: 'app',
        })
      }
      return send(res, 200, snapshot(owner, bot()))
    }
    if (req.method === 'POST' && path === '/api/pulse/ping') {
      const to = Number(body.to)
      const kind = String(body.kind ?? '') as PingKind
      if (!Number.isInteger(to) || !PING_KINDS.includes(kind)) return send(res, 400, { error: 'bad_ping' })
      await sendPing(owner, to, kind)
      return send(res, 200, snapshot(owner, bot()))
    }
    if (req.method === 'POST' && path === '/api/pulse/invite') {
      const code = String(body.code ?? '')
      const r = acceptInvite(owner, code)
      if (!r.ok) return send(res, 400, { error: r.error })
      return send(res, 200, snapshot(owner, bot()))
    }
    if (req.method === 'POST' && path === '/api/pulse/poll') {
      const pick = Number(body.friendId)
      if (!Number.isInteger(pick)) return send(res, 400, { error: 'bad_vote' })
      await votePoll(owner, pick)
      return send(res, 200, snapshot(owner, bot()))
    }
    if (req.method === 'POST' && path === '/api/pulse/shield') {
      const id = String(body.streakId ?? '')
      const r = await startShield(owner, id)
      return send(res, 200, r)
    }
    return send(res, 404, { error: 'not_found' })
  } catch (err) {
    const code = (err as { code?: number }).code
    if (code === 400 || code === 403 || code === 404) return send(res, code, { error: (err as Error).message })
    throw err
  }
}
