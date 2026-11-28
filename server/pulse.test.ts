import { createHmac } from 'node:crypto'
import { mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { loadBoxEnv } from './env.ts'

process.env.RESHAPS_PULSE_TEST = '1'
process.env.RESHAPS_PULSE_DATA = join(tmpdir(), 'reshaps-pulse-test')
process.env.PULSE_TZ = 'Europe/Warsaw'
process.env.PULSE_STREAK_GRACE_HOUR = '12'
loadBoxEnv()

const DATA = process.env.RESHAPS_PULSE_DATA!
rmSync(DATA, { recursive: true, force: true })
mkdirSync(DATA, { recursive: true })

const { pulseHooks } = await import('./pulse/time.ts')
const { resetPulse, pulse, flush } = await import('./pulse/store.ts')
const { dayKey, graceEnd, hourInTz, shiftDay } = await import('./pulse/time.ts')
const { acceptInvite, areFriends, ensureUser, fulfillShield, inviteLink, inviteShare, setPresence, startShield, touchOpen, snapshot, votePoll, sendPing } = await import('./pulse/logic.ts')
const { evaluateStreak, orbitLevel } = await import('./pulse/streaks.ts')
const { answerMission, guessMission, missionView, noteSignal } = await import('./pulse/missions.ts')
const { startHttp } = await import('./http.ts')
const { validateInitData } = await import('./validateInitData.ts')

function sign(user: { id: number; first_name: string }): string {
  const token = process.env.BOT_TOKEN ?? ''
  assert.ok(token, 'BOT_TOKEN must be available for HMAC tests (not printed)')
  const fields: Record<string, string> = {
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: 'pulse-test',
    user: JSON.stringify(user),
  }
  const dataCheck = Object.entries(fields)
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n')
  const secret = createHmac('sha256', 'WebAppData').update(token).digest()
  const hash = createHmac('sha256', secret).update(dataCheck).digest('hex')
  return new URLSearchParams({ ...fields, hash }).toString()
}

const anna = { id: 301, first_name: 'Анна' }
const oa = { id: 301, name: 'Анна' }
const om = { id: 302, name: 'Макс' }
const ol = { id: 303, name: 'Лена' }

function at(iso: string) {
  return Date.parse(iso)
}

describe('pulse', { concurrency: false }, () => {
  before(() => {
    resetPulse()
    pulseHooks.tz = () => 'Europe/Warsaw'
    pulseHooks.graceHour = () => 12
  })

  after(() => {
    pulseHooks.now = () => Date.now()
    flush()
  })

  test('dayKey and graceEnd in Europe/Warsaw', () => {
    assert.equal(dayKey(at('2026-11-28T10:00:00+01:00')), '2026-11-28')
    assert.equal(dayKey(at('2026-11-28T00:30:00+01:00')), '2026-11-28')
    assert.equal(dayKey(at('2026-11-27T23:30:00+01:00')), '2026-11-27')
    const g = graceEnd('2026-11-28')
    assert.equal(dayKey(g), '2026-11-28')
    assert.equal(hourInTz(g), 12)
    assert.equal(shiftDay('2026-11-28', -1), '2026-11-27')
  })

  test('orbit levels: Спутник → Планета → Звезда → Галактика', () => {
    assert.equal(orbitLevel(0).name, 'Спутник')
    assert.equal(orbitLevel(6).name, 'Спутник')
    assert.equal(orbitLevel(7).name, 'Планета')
    assert.equal(orbitLevel(29).name, 'Планета')
    assert.equal(orbitLevel(30).name, 'Звезда')
    assert.equal(orbitLevel(99).name, 'Звезда')
    assert.equal(orbitLevel(100).name, 'Галактика')
  })

  test('opening the app alone does not grow the orbit; both missions do', () => {
    resetPulse()
    pulseHooks.now = () => at('2026-11-20T10:00:00+01:00')
    ensureUser(oa)
    ensureUser(om)
    acceptInvite(om, `inv_${pulse.users['301'].invite}`)
    const sid = 'p:301:302'
    touchOpen(oa)
    touchOpen(om)
    assert.equal(pulse.streaks[sid].days, 0)

    pulseHooks.now = () => at('2026-11-20T10:05:00+01:00')
    void sendPing(oa, 302, 'poke')
    assert.equal(pulse.streaks[sid].days, 0, 'one signal is not enough')
    void sendPing(om, 301, 'pat')
    assert.equal(pulse.streaks[sid].days, 1)
    assert.equal(pulse.streaks[sid].state, 'active')
    assert.equal(orbitLevel(pulse.streaks[sid].days).name, 'Спутник')
  })

  test('1-tap question and guess; orbit grows when both answered', () => {
    resetPulse()
    pulseHooks.now = () => at('2026-11-21T10:00:00+01:00')
    ensureUser(oa)
    ensureUser(om)
    acceptInvite(om, `inv_${pulse.users['301'].invite}`)
    const sid = 'p:301:302'
    const a = answerMission(301, 302, 0)
    assert.equal(a.myAnswer, 0)
    assert.equal(pulse.streaks[sid].days, 0)
    const b = answerMission(302, 301, 1)
    assert.equal(b.theirAnswer, 0)
    assert.equal(pulse.streaks[sid].days, 1)
    const g = guessMission(301, 302, 1)
    assert.equal(g.guessCorrect, true)
    const miss = guessMission(302, 301, 1)
    assert.equal(miss.guessCorrect, false)
    void missionView
    void noteSignal
  })

  test('missed day -> at risk until noon, then burned; stabilizer repairs', async () => {
    resetPulse()
    pulseHooks.now = () => at('2026-11-20T10:00:00+01:00')
    ensureUser(oa)
    ensureUser(om)
    acceptInvite(om, `inv_${pulse.users['301'].invite}`)
    const sid = 'p:301:302'
    void sendPing(oa, 302, 'poke')
    void sendPing(om, 301, 'poke')
    assert.equal(pulse.streaks[sid].days, 1)

    pulseHooks.now = () => at('2026-11-22T09:00:00+01:00')
    evaluateStreak(pulse.streaks[sid])
    assert.equal(pulse.streaks[sid].state, 'risk')

    pulseHooks.now = () => at('2026-11-22T12:01:00+01:00')
    evaluateStreak(pulse.streaks[sid])
    assert.equal(pulse.streaks[sid].state, 'burned')

    pulseHooks.now = () => at('2026-11-22T13:00:00+01:00')
    const inv = await startShield(oa, sid)
    assert.ok(inv.url)
    await fulfillShield(inv.payload)
    assert.equal(pulse.streaks[sid].state, 'active')
    const again = await startShield(oa, sid).then(
      () => 'ok',
      (e: { code?: number }) => e.code,
    )
    assert.equal(again, 400)
  })

  test('корона утра: first in the circle to open', () => {
    resetPulse()
    pulseHooks.now = () => at('2026-11-28T07:10:00+01:00')
    ensureUser(oa)
    ensureUser(om)
    ensureUser(ol)
    acceptInvite(om, `inv_${pulse.users['301'].invite}`)
    acceptInvite(ol, `inv_${pulse.users['301'].invite}`)
    touchOpen(om)
    pulseHooks.now = () => at('2026-11-28T07:40:00+01:00')
    touchOpen(oa)
    const snap = snapshot(oa, 'reshapsbot')
    assert.equal(snap.me.crown, false)
    assert.equal(snap.friends.find((f) => f.id === 302)?.crown, true)
    assert.equal(snap.friends.find((f) => f.id === 303)?.crown, false)
  })

  test('poll vote notifies chosen friend once', async () => {
    resetPulse()
    pulseHooks.now = () => at('2026-11-28T15:00:00+01:00')
    ensureUser(oa)
    ensureUser(om)
    acceptInvite(om, `inv_${pulse.users['301'].invite}`)
    const notes: string[] = []
    const { notifyHooks } = await import('./pulse/logic.ts')
    const prev = notifyHooks.send
    notifyHooks.send = async (_id, text) => {
      notes.push(text)
    }
    await votePoll(oa, 302)
    await votePoll(oa, 302)
    notifyHooks.send = prev
    assert.equal(notes.length, 1)
    assert.match(notes[0], /созвездии дня|выбрали/)
  })

  test('HTTP API: 401 without initData, pulse ok with HMAC, ping between friends', async () => {
    resetPulse()
    ensureUser(oa)
    ensureUser(om)
    acceptInvite(om, `inv_${pulse.users['301'].invite}`)
    const server = startHttp(0)
    const addr = server.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0
    const base = `http://127.0.0.1:${port}`
    const no = await fetch(`${base}/api/pulse`)
    assert.equal(no.status, 401)
    const initA = sign(anna)
    const ok = validateInitData(initA)
    assert.equal(ok.ok, true)
    const res = await fetch(`${base}/api/pulse`, { headers: { authorization: `tma ${initA}` } })
    assert.equal(res.status, 200)
    const body = (await res.json()) as { friends: Array<{ id: number }> }
    assert.equal(body.friends.some((f) => f.id === 302), true)
    const bad = sign({ id: 301, first_name: 'Хакер' }).replace(/hash=[0-9a-f]+/, 'hash=' + '0'.repeat(64))
    const spoof = await fetch(`${base}/api/pulse`, { headers: { authorization: `tma ${bad}` } })
    assert.equal(spoof.status, 401)
    const stranger = sign({ id: 399, first_name: 'Чужой' })
    const ping = await fetch(`${base}/api/pulse/ping`, {
      method: 'POST',
      headers: { authorization: `tma ${stranger}`, 'content-type': 'application/json' },
      body: JSON.stringify({ to: 302, kind: 'poke' }),
    })
    assert.equal(ping.status, 403)
    server.close()
  })

  test('wipeMyData removes pulse friendships', async () => {
    resetPulse()
    ensureUser(oa)
    ensureUser(om)
    acceptInvite(om, `inv_${pulse.users['301'].invite}`)
    const { wipeMyData, myData } = await import('./privacy.ts')
    const before = myData(301)
    assert.ok(before.pulse.friends >= 1)
    wipeMyData(301)
    assert.equal(pulse.users['301'], undefined)
    assert.equal(pulse.friends.filter((f) => f.a === 301 || f.b === 301).length, 0)
  })

  test('invite share uses start= not startapp, and /start inv_ records friendship', async () => {
    resetPulse()
    ensureUser(oa)
    const link = inviteLink(301, 'reshapsbot')
    assert.match(link, /^https:\/\/t\.me\/reshapsbot\?start=inv_[A-Za-z0-9]+$/)
    assert.equal(link.includes('startapp='), false)
    const app = inviteLink(301, 'reshapsbot', true)
    assert.match(app, /^https:\/\/t\.me\/reshapsbot\?startapp=inv_/)
    const share = inviteShare(301, 'reshapsbot')
    assert.equal(share.start, link)
    assert.ok(share.share.startsWith('https://t.me/share/url?'))
    assert.ok(share.share.includes(encodeURIComponent(link)))
    const snap = snapshot(oa, 'reshapsbot')
    assert.equal(snap.me.invite, link)
    assert.equal(snap.me.inviteStartapp, app)
    const { handlePulseUpdate } = await import('./pulse/bot.ts')
    const ok = await handlePulseUpdate({
      message: {
        chat: { id: 302, type: 'private' },
        from: { id: 302, first_name: 'Макс' },
        text: `/start inv_${pulse.users['301'].invite}`,
      },
    })
    assert.equal(ok, true)
    assert.equal(areFriends(301, 302), true)
  })

  test('presence is saved and hidden when invisible', () => {
    resetPulse()
    ensureUser(oa)
    ensureUser(om)
    acceptInvite(om, `inv_${pulse.users['301'].invite}`)
    setPresence(301, 'idle')
    let snap = snapshot(oa, 'bot')
    assert.equal(snap.me.presence, 'idle')
    setPresence(301, 'invisible')
    snap = snapshot(om, 'bot')
    const anna = snap.friends.find((f) => f.id === 301)
    assert.equal(anna?.presence, 'offline')
    snap = snapshot(oa, 'bot')
    assert.equal(snap.me.presence, 'invisible')
  })

  test('avatar proxy serves cached photo and 404 without one', async () => {
    const { avatarHooks, warmAvatar } = await import('./avatars.ts')
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    )
    avatarHooks.fetchUser = async (id) => (id === 301 ? png : null)
    avatarHooks.fetchChannel = async (id) => (id === -1001 ? png : null)
    const u = await warmAvatar('u', 301)
    const c = await warmAvatar('c', -1001)
    assert.equal(u, '/avatar/u/301')
    assert.equal(c, '/avatar/c/-1001')
    const server = startHttp(0)
    const addr = server.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0
    const base = `http://127.0.0.1:${port}`
    const ok = await fetch(`${base}/avatar/u/301`)
    assert.equal(ok.status, 200)
    assert.match(ok.headers.get('content-type') ?? '', /image\//)
    const miss = await fetch(`${base}/avatar/u/399`)
    assert.equal(miss.status, 404)
    const ch = await fetch(`${base}/avatar/c/-1001`)
    assert.equal(ch.status, 200)
    server.close()
  })
})
