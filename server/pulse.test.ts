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
const { isTogether, haversine, coarseDistance } = await import('./pulse/geo.ts')
const { dayKey, graceEnd, hourInTz, shiftDay } = await import('./pulse/time.ts')
const {
  acceptInvite,
  ensureUser,
  fulfillShield,
  startShield,
  touchOpen,
  updateLocation,
  setLocOptIn,
  snapshot,
  votePoll,
} = await import('./pulse/logic.ts')
const { evaluateStreak } = await import('./pulse/streaks.ts')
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
    // ноябрь: UTC+1
    assert.equal(dayKey(at('2026-11-28T10:00:00+01:00')), '2026-11-28')
    assert.equal(dayKey(at('2026-11-28T00:30:00+01:00')), '2026-11-28')
    assert.equal(dayKey(at('2026-11-27T23:30:00+01:00')), '2026-11-27')
    const g = graceEnd('2026-11-28')
    assert.equal(dayKey(g), '2026-11-28')
    assert.equal(hourInTz(g), 12)
    assert.equal(shiftDay('2026-11-28', -1), '2026-11-27')
  })

  test('together-detection: 50m yes, 200m no, stale/ghost no', () => {
    const t = at('2026-11-28T12:00:00+01:00')
    const a = { lat: 52.2297, lon: 21.0122, at: t, source: 'app' as const }
    const near = { lat: 52.2297, lon: 21.0130, at: t, source: 'app' as const } // ~55m
    const far = { lat: 52.2315, lon: 21.0122, at: t, source: 'app' as const } // ~200m
    const stale = { ...near, at: t - 40 * 60_000 }
    const dNear = haversine(a.lat, a.lon, near.lat, near.lon)
    const dFar = haversine(a.lat, a.lon, far.lat, far.lon)
    assert.ok(dNear < 100 && dNear > 20, `near ${dNear}`)
    assert.ok(dFar > 150, `far ${dFar}`)
    assert.equal(isTogether(a, near, t), true)
    assert.equal(isTogether(a, far, t), false)
    assert.equal(isTogether(a, stale, t), false)
    assert.equal(coarseDistance(50), 'рядом')
    assert.equal(coarseDistance(2000), 'в паре километров')
  })

  test('streak grows when both open the same Warsaw day; x2 on meeting', () => {
    resetPulse()
    pulseHooks.now = () => at('2026-11-20T10:00:00+01:00')
    ensureUser(oa); ensureUser(om)
    acceptInvite(om, `inv_${pulse.users['301'].invite}`)
    const sid = `p:301:302`
    touchOpen(oa)
    touchOpen(om)
    assert.equal(pulse.streaks[sid].days, 1)
    assert.equal(pulse.streaks[sid].state, 'active')

    pulseHooks.now = () => at('2026-11-21T10:00:00+01:00')
    touchOpen(oa)
    touchOpen(om)
    assert.equal(pulse.streaks[sid].days, 2)

    // встреча в тот же день — x2 (день уже закрыт: meeting boost applied if not lastDay===day for increment)
    // новая встреча в новый день
    pulseHooks.now = () => at('2026-11-22T11:00:00+01:00')
    setLocOptIn(301, true)
    setLocOptIn(302, true)
    const t = pulseHooks.now()
    updateLocation(301, { lat: 52.2297, lon: 21.0122, source: 'app' }, t)
    updateLocation(302, { lat: 52.2297, lon: 21.0130, source: 'app' }, t)
    assert.ok(pulse.meetings.some((m) => m.a === 301 && m.b === 302 && m.day === '2026-11-22'))
    assert.equal(pulse.streaks[sid].days, 4) // +2
    assert.ok(pulse.streaks[sid].boostedDays.includes('2026-11-22'))
  })

  test('missed day -> at risk until noon, then burned; shield repairs', async () => {
    resetPulse()
    pulseHooks.now = () => at('2026-11-20T10:00:00+01:00')
    ensureUser(oa); ensureUser(om)
    acceptInvite(om, `inv_${pulse.users['301'].invite}`)
    touchOpen(oa); touchOpen(om)
    assert.equal(pulse.streaks['p:301:302'].days, 1)

    // пропуск 21-го, утро 22-го до 12:00
    pulseHooks.now = () => at('2026-11-22T09:00:00+01:00')
    evaluateStreak(pulse.streaks['p:301:302'])
    assert.equal(pulse.streaks['p:301:302'].state, 'risk')
    assert.ok((pulse.streaks['p:301:302'].riskUntil ?? 0) > pulseHooks.now())

    pulseHooks.now = () => at('2026-11-22T13:00:00+01:00')
    evaluateStreak(pulse.streaks['p:301:302'])
    assert.equal(pulse.streaks['p:301:302'].state, 'burned')
    const days = pulse.streaks['p:301:302'].days
    assert.equal(days, 1)

    const inv = await startShield(oa, 'p:301:302')
    assert.equal(inv.stars, 50)
    assert.match(inv.payload, /^pulse_shield:p:301:302:301:/)
    const s = await fulfillShield(inv.payload)
    assert.equal(s.state, 'active')
    assert.equal(s.days, 1)
    const paid = await fulfillShield(inv.payload)
    assert.equal(paid.days, 1) // идемпотентно
  })

  test('корона утра: first in the circle to open', () => {
    resetPulse()
    pulseHooks.now = () => at('2026-11-28T07:10:00+01:00')
    ensureUser(oa); ensureUser(om); ensureUser(ol)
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
    ensureUser(oa); ensureUser(om)
    acceptInvite(om, `inv_${pulse.users['301'].invite}`)
    const p = await votePoll(oa, 302)
    assert.equal(p.votes['301'], 302)
    assert.deepEqual(p.notified, [302])
    await votePoll(oa, 302)
    assert.deepEqual(p.notified, [302])
  })

  test('HTTP API: 401 without initData, pulse ok with HMAC, ping between friends', async (t) => {
    resetPulse()
    pulseHooks.now = () => Date.now()
    ensureUser(oa); ensureUser(om)
    acceptInvite(om, `inv_${pulse.users['301'].invite}`)
    const server = startHttp(0)
    await new Promise<void>((resolve) => server.once('listening', resolve))
    const addr = server.address()
    assert.ok(addr && typeof addr !== 'string')
    const base = `http://127.0.0.1:${addr.port}`
    t.after(() => server.close())

    const res401 = await fetch(`${base}/api/pulse`)
    assert.equal(res401.status, 401)

    const headers = (init: string) => ({ authorization: `tma ${init}`, 'content-type': 'application/json' })
    const initA = sign(anna)
    const ok = validateInitData(initA)
    assert.equal(ok.ok, true)

    const home = await fetch(`${base}/api/pulse`, { headers: headers(initA) })
    assert.equal(home.status, 200)
    const body = (await home.json()) as { me: { name: string; invite: string }; friends: Array<{ id: number }> }
    assert.equal(body.me.name, 'Анна')
    assert.match(body.me.invite, /startapp=inv_/)
    assert.ok(body.friends.some((f) => f.id === 302))

    const ping = await fetch(`${base}/api/pulse/ping`, {
      method: 'POST',
      headers: headers(initA),
      body: JSON.stringify({ to: 302, kind: 'poke' }),
    })
    assert.equal(ping.status, 200)

    const stranger = await fetch(`${base}/api/pulse/ping`, {
      method: 'POST',
      headers: headers(initA),
      body: JSON.stringify({ to: 999, kind: 'poke' }),
    })
    assert.equal(stranger.status, 403)
  })

  test('wipeMyData removes pulse friendships', async () => {
    resetPulse()
    ensureUser(oa); ensureUser(om)
    acceptInvite(om, `inv_${pulse.users['301'].invite}`)
    const { wipeMyData } = await import('./privacy.ts')
    wipeMyData(301)
    assert.equal(pulse.users['301'], undefined)
    assert.equal(pulse.friends.some((f) => f.a === 301 || f.b === 301), false)
  })
})
