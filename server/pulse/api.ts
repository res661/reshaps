import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Owner } from '../db.ts'
import { state } from '../bot/core.ts'
import { PING_KINDS, PRESENCE_KINDS, STATUS_KINDS, type PingKind, type PresenceKind, type StatusKind } from './types.ts'
import { acceptInvite, areFriends, sendPing, setPresence, setStatus, snapshot, startShield, touchOpen, votePoll } from './logic.ts'
import { answerMission, guessMission } from './missions.ts'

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
    if (req.method === 'POST' && path === '/api/pulse/presence') {
      const kind = String(body.kind ?? '') as PresenceKind
      if (!PRESENCE_KINDS.includes(kind)) return send(res, 400, { error: 'bad_presence' })
      setPresence(owner.id, kind)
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
    if (req.method === 'POST' && path === '/api/pulse/mission') {
      const to = Number(body.to)
      if (!Number.isInteger(to) || !areFriends(owner.id, to)) return send(res, 403, { error: 'not_friends' })
      const action = String(body.action ?? 'answer')
      const option = Number(body.option)
      const view = action === 'guess' ? guessMission(owner.id, to, option) : answerMission(owner.id, to, option)
      return send(res, 200, { ...snapshot(owner, bot()), mission: view })
    }
    return send(res, 404, { error: 'not_found' })
  } catch (err) {
    const code = (err as { code?: number }).code
    if (code === 400 || code === 403 || code === 404) return send(res, code, { error: (err as Error).message })
    throw err
  }
}

