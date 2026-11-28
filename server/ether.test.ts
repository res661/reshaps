import { createHmac } from 'node:crypto'
import { mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { loadBoxEnv } from './env.ts'

process.env.RESHAPS_PULSE_TEST = '1'
process.env.RESHAPS_ETHER_TEST = '1'
process.env.RESHAPS_PULSE_DATA = join(tmpdir(), 'reshaps-ether-test')
process.env.RESHAPS_ETHER_DATA = process.env.RESHAPS_PULSE_DATA
loadBoxEnv()

const DATA = process.env.RESHAPS_ETHER_DATA!
rmSync(DATA, { recursive: true, force: true })
mkdirSync(DATA, { recursive: true })

const { etherHooks, publishPost, toggleLike, reportPost, startTip, fulfillTip, feed, purgeExpired, hoursLeft, activeChannelPost, onBotAddedToChannel } = await import('./ether/logic.ts')
const { resetEther, ether, flushEther } = await import('./ether/store.ts')
const { blockedText } = await import('./ether/filter.ts')
const { startHttp } = await import('./http.ts')
const { STARS_PER_HOUR } = await import('./ether/types.ts')

const oa = { id: 401, name: 'Анна' }
const om = { id: 402, name: 'Макс' }
const ol = { id: 403, name: 'Лена' }

function at(iso: string) {
  return Date.parse(iso)
}

function sign(user: { id: number; first_name: string }): string {
  const token = process.env.BOT_TOKEN ?? ''
  assert.ok(token, 'BOT_TOKEN must be available for HMAC tests (not printed)')
  const fields: Record<string, string> = {
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: 'ether-test',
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

describe('ether', { concurrency: false }, () => {
  before(() => {
    resetEther()
    etherHooks.now = () => at('2026-11-28T12:00:00+01:00')
  })
  after(() => {
    etherHooks.now = () => Date.now()
    flushEther()
  })

  test('blockedText catches obvious abuse', () => {
    assert.equal(blockedText('привет, как дела'), false)
    assert.equal(blockedText('ну ты и блядь'), true)
    assert.equal(blockedText('what the fuck'), true)
  })

  test('post lives for chosen hours, then is hard-deleted', () => {
    resetEther()
    etherHooks.now = () => at('2026-11-28T12:00:00+01:00')
    const p = publishPost(oa, { text: 'Короткий сигнал из Эфира', hours: 1 })
    assert.equal(p.lifetimeHours, 1)
    assert.equal(Math.round(hoursLeft(p)), 1)
    assert.equal(feed(oa, 'new', {}).length, 1)

    etherHooks.now = () => at('2026-11-28T12:59:00+01:00')
    purgeExpired()
    assert.equal(ether.posts.length, 1)

    etherHooks.now = () => at('2026-11-28T13:00:01+01:00')
    purgeExpired()
    assert.equal(ether.posts.length, 0)
    assert.equal(feed(oa, 'hot', {}).length, 0)
  })

  test('anonymous post hides author from others, owner still sees mine', () => {
    resetEther()
    etherHooks.now = () => at('2026-11-28T12:00:00+01:00')
    publishPost(oa, { text: 'Пишу тихо', hours: 6, anon: true })
    const forMax = feed(om, 'new', { 401: { name: 'Анна', colors: ['#000', '#111'] } })
    assert.equal(forMax[0].author.kind, 'anon')
    assert.equal(forMax[0].author.title, 'Аноним')
    assert.equal(forMax[0].author.mine, false)
    const forAnna = feed(oa, 'new', {})
    assert.equal(forAnna[0].author.kind, 'anon')
    assert.equal(forAnna[0].author.mine, true)
  })

  test('likes and tips; stars extend lifetime by 1h per 5⭐', () => {
    resetEther()
    etherHooks.now = () => at('2026-11-28T12:00:00+01:00')
    const p = publishPost(oa, { text: 'Держится на звёздах', hours: 1 })
    toggleLike(om, p.id)
    assert.equal(p.likes.length, 1)
    toggleLike(om, p.id)
    assert.equal(p.likes.length, 0)
    const tip = startTip(om, p.id, 15)
    assert.equal(tip.extraHours, Math.floor(15 / STARS_PER_HOUR))
    fulfillTip(tip.payload)
    assert.equal(p.stars, 15)
    assert.equal(p.extraHours, 3)
    // 1h + 3h = 4h, still live at +3h
    etherHooks.now = () => at('2026-11-28T15:30:00+01:00')
    purgeExpired()
    assert.equal(ether.posts.length, 1)
    etherHooks.now = () => at('2026-11-28T16:00:01+01:00')
    purgeExpired()
    assert.equal(ether.posts.length, 0)
  })

  test('channel may have only one live post at a time; after expiry can post again', async () => {
    resetEther()
    etherHooks.now = () => at('2026-11-28T12:00:00+01:00')
    etherHooks.getChat = async () => ({ id: -1001, title: 'Утро', username: 'morning' })
    etherHooks.getChatMember = async () => ({ status: 'creator' })
    const ch = await onBotAddedToChannel({ id: -1001, title: 'Утро', username: 'morning', type: 'channel' }, oa.id)
    assert.ok(ch)
    publishPost(oa, { text: 'Первый эфир канала', hours: 2, channelId: -1001 })
    assert.ok(activeChannelPost(-1001))
    assert.throws(() => publishPost(oa, { text: 'Второй сразу', hours: 1, channelId: -1001 }), (e: { code?: number }) => e.code === 409)
    etherHooks.now = () => at('2026-11-28T14:00:01+01:00')
    purgeExpired()
    assert.equal(activeChannelPost(-1001), undefined)
    const again = publishPost(oa, { text: 'Уже можно', hours: 1, channelId: -1001 })
    assert.equal(again.author.kind, 'channel')
  })

  test('report: 3 unique reports hard-delete the post', () => {
    resetEther()
    etherHooks.now = () => at('2026-11-28T12:00:00+01:00')
    const p = publishPost(oa, { text: 'Спорный текст про космос', hours: 24 })
    assert.equal(reportPost(om, p.id).removed, false)
    assert.equal(reportPost(ol, p.id).removed, false)
    const third = reportPost({ id: 404, name: 'Илья' }, p.id)
    assert.equal(third.removed, true)
    assert.equal(ether.posts.length, 0)
  })

  test('rate limit and length; bad words rejected', () => {
    resetEther()
    etherHooks.now = () => at('2026-11-28T12:00:00+01:00')
    assert.throws(() => publishPost(oa, { text: 'это хуйня', hours: 1 }), (e: { code?: number }) => e.code === 400)
    for (let i = 0; i < 5; i++) publishPost(oa, { text: `пост ${i} нормальный`, hours: 1 })
    assert.throws(() => publishPost(oa, { text: 'шестой подряд', hours: 1 }), (e: { code?: number }) => e.code === 429)
  })

  test('hot ranks engaged posts above stale ones', () => {
    resetEther()
    etherHooks.now = () => at('2026-11-28T10:00:00+01:00')
    const old = publishPost(oa, { text: 'Вчерашний шёпот', hours: 24 })
    toggleLike(om, old.id)
    etherHooks.now = () => at('2026-11-28T12:00:00+01:00')
    const fresh = publishPost(om, { text: 'Яркий сегодня', hours: 6 })
    for (const u of [oa, ol, { id: 404, name: 'Илья' }, { id: 405, name: 'Оля' }]) toggleLike(u, fresh.id)
    const tip = startTip(oa, fresh.id, 15)
    fulfillTip(tip.payload)
    const hot = feed(oa, 'hot', {})
    assert.equal(hot[0].id, fresh.id)
    const neu = feed(oa, 'new', {})
    assert.equal(neu[0].id, fresh.id)
  })

  test('HTTP: 401 without HMAC, post and feed with signed initData', async () => {
    resetEther()
    etherHooks.now = () => Date.now()
    const server = startHttp(0)
    const addr = server.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0
    const base = `http://127.0.0.1:${port}`
    const no = await fetch(`${base}/api/ether`)
    assert.equal(no.status, 401)
    const init = sign({ id: 401, first_name: 'Анна' })
    const res = await fetch(`${base}/api/ether/post`, {
      method: 'POST',
      headers: { authorization: `tma ${init}`, 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Живой эфир с сервера', hours: 2 }),
    })
    assert.equal(res.status, 200)
    const body = (await res.json()) as { posts: Array<{ text: string; lifetimeHours: number }> }
    assert.equal(body.posts[0].text, 'Живой эфир с сервера')
    assert.equal(body.posts[0].lifetimeHours, 2)
    server.close()
  })
})
