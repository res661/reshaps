import { createHmac } from 'node:crypto'
import { mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { loadBoxEnv } from './env.ts'

process.env.RESHAPS_CHANNELS = '1'
process.env.RESHAPS_SWIPE_TEST = '1'
process.env.RESHAPS_SWIPE_DATA = join(tmpdir(), 'reshaps-swipe-test')
loadBoxEnv()

const { flush, putChat, addForward, swipe } = await import('./swipe/store.ts')
const { colorsFor, deck, publishListing, unpublish, rememberPost } = await import('./swipe/logic.ts')
const { startHttp } = await import('./http.ts')
const { validateInitData } = await import('./validateInitData.ts')
const { clearPreviewCache, previewHooks } = await import('./swipe/preview.ts')
const { readFileSync } = await import('node:fs')
const fixtureHtml = readFileSync(new URL('./swipe/fixtures/tme-s-demo.html', import.meta.url), 'utf8')

const DATA = process.env.RESHAPS_SWIPE_DATA!
rmSync(DATA, { recursive: true, force: true })
mkdirSync(DATA, { recursive: true })

function sign(user: { id: number; first_name: string }): string {
  const token = process.env.BOT_TOKEN ?? ''
  assert.ok(token, 'BOT_TOKEN must be available for HMAC tests (not printed)')
  const fields: Record<string, string> = {
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: 'swipe-test',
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

const admin = { id: 111001, first_name: 'Анна' }
const viewer = { id: 222002, first_name: 'Борис' }
const initAdmin = sign(admin)
const initViewer = sign(viewer)

describe('swipe live', { concurrency: false }, () => {
test('validateInitData: valid HMAC and rejected spoof', () => {
  const ok = validateInitData(initAdmin)
  assert.equal(ok.ok, true)
  if (ok.ok) assert.equal(ok.user?.id, 111001)
  const bad = initAdmin.replace(/hash=[0-9a-f]+/, 'hash=' + 'ab'.repeat(32))
  const no = validateInitData(bad)
  assert.equal(no.ok, false)
})

const channelId = -100111
const groupId = -100222

before(() => {
  putChat({
    id: channelId,
    kind: 'channel',
    title: 'Утренний эспрессо',
    username: 'morning_espresso_demo',
    description: 'Кофейни и рецепты. Тестовый канал для проверки свайпа.',
    memberCount: 48300,
    colors: colorsFor(channelId),
    botAdmin: true,
    botCanInvite: true,
    addedAt: Date.now() - 60_000,
    addedBy: admin.id,
    recent: [],
  })
  rememberPost(channelId, {
    messageId: 10,
    kind: 'photo',
    text: 'Флэт уайт и круассан — тестовый пост с фото.',
    photo: '/swipe/coffee.jpg',
    views: 1200,
    date: Math.floor(Date.now() / 1000) - 100,
  })
  rememberPost(channelId, {
    messageId: 11,
    kind: 'text',
    title: 'Как не пересушить пуровер',
    text: 'Вода 92–94°, помол как морская соль.',
    views: 800,
    date: Math.floor(Date.now() / 1000) - 50,
  })
  putChat({
    id: groupId,
    kind: 'group',
    title: 'Клуб настолок',
    username: 'boardclub_demo',
    description: 'Ищем игроков на выходные. Тестовая группа.',
    memberCount: 128,
    colors: colorsFor(groupId),
    botAdmin: true,
    botCanInvite: true,
    addedAt: Date.now() - 60_000,
    addedBy: admin.id,
    recent: [],
  })
  addForward(admin.id, {
    id: 'f_111001_1',
    fromChatId: groupId,
    kind: 'text',
    title: 'Партия в субботу',
    text: 'Собираемся в 16:00, играем в «Тикет ту райд».',
    views: 0,
    date: Math.floor(Date.now() / 1000) - 20,
  })
  flush()
})

test('publish channel and group, deck visible to another user', async () => {
  await publishListing(channelId, admin.id, {
    topic: 'Еда',
    about: 'Кофейни и рецепты.',
    posts: [
      { id: 't:10', kind: 'photo', text: 'Флэт уайт и круассан — тестовый пост с фото.', photo: '/swipe/coffee.jpg', views: 1200, date: Math.floor(Date.now() / 1000), reactions: [] },
      { id: 't:11', kind: 'text', title: 'Как не пересушить пуровер', text: 'Вода 92–94°.', views: 800, date: Math.floor(Date.now() / 1000), reactions: [] },
    ],
  })
  await publishListing(groupId, admin.id, {
    topic: 'Игры',
    about: 'Ищем игроков на выходные.',
    rules: 'Без спойлеров к новым партиям.',
    tags: ['настолки', 'офлайн'],
    posts: [{ id: 'f_111001_1', kind: 'text', title: 'Партия в субботу', text: 'Собираемся в 16:00.', views: 0, date: Math.floor(Date.now() / 1000), reactions: [] }],
  })
  const d = deck()
  assert.equal(d.demo, false)
  assert.equal(d.items.length, 2)
  const ch = d.items.find((x) => x.kind === 'channel')
  const gr = d.items.find((x) => x.kind === 'group')
  assert.ok(ch && ch.posts.length === 2 && ch.posts[0].kind === 'photo' && ch.joinLabel === 'Подписаться')
  assert.ok(gr && gr.vibe && gr.rules && gr.joinLabel === 'Вступить')
})

test('viewer cannot unpublish someone else’s listing', () => {
  assert.equal(unpublish(channelId, viewer.id), false)
  assert.ok(swipe.chats[String(channelId)]?.listing)
  assert.equal(unpublish(channelId, admin.id), true)
  // re-publish for HTTP tests
})

test('HTTP API: 401 without initData, deck and publish with signed initData', async (t) => {
  // re-publish channel after previous unpublish
  await publishListing(channelId, admin.id, {
    topic: 'Еда',
    about: 'Кофейни и рецепты.',
    posts: [{ id: 't:10', kind: 'photo', text: 'фото', photo: '/swipe/coffee.jpg', views: 1, date: Math.floor(Date.now() / 1000), reactions: [] }],
  })
  const server = startHttp(0)
  await new Promise<void>((resolve) => server.once('listening', resolve))
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const base = `http://127.0.0.1:${addr.port}`
  t.after(() => server.close())

  const res401 = await fetch(`${base}/api/swipe/deck`)
  assert.equal(res401.status, 401)

  const headers = (init: string) => ({ authorization: `tma ${init}`, 'content-type': 'application/json' })
  const deckRes = await fetch(`${base}/api/swipe/deck`, { headers: headers(initViewer) })
  assert.equal(deckRes.status, 200)
  const body = (await deckRes.json()) as { demo: boolean; items: Array<{ kind: string; title: string }> }
  assert.equal(body.demo, false)
  assert.ok(body.items.some((i) => i.kind === 'channel'))
  assert.ok(body.items.some((i) => i.kind === 'group'))

  const mine = await fetch(`${base}/api/swipe/mine`, { headers: headers(initAdmin) })
  assert.equal(mine.status, 200)
  const mineBody = (await mine.json()) as { chats: Array<{ id: string }> }
  assert.equal(mineBody.chats.length, 2)

  const forbidden = await fetch(`${base}/api/swipe/chat/${channelId}`, { headers: headers(initViewer) })
  assert.equal(forbidden.status, 403)

  const health = await fetch(`${base}/health`)
  assert.equal(health.status, 200)
})


test('rememberPost keeps posts older than addedAt', () => {
  rememberPost(channelId, {
    messageId: 3,
    kind: 'text',
    text: 'Старый пост до добавления бота.',
    views: 10,
    date: Math.floor((Date.now() - 86400_000 * 30) / 1000),
  })
  assert.ok(swipe.chats[String(channelId)]?.recent.some((p) => p.messageId === 3))
})

test('HTTP: public preview posts can be published without a new channel_post', async (t) => {
  clearPreviewCache()
  previewHooks.fetchHtml = async (username) => fixtureHtml.replaceAll('demo_channel', username)
  t.after(() => {
    delete previewHooks.fetchHtml
    clearPreviewCache()
  })
  const server = startHttp(0)
  await new Promise<void>((resolve) => server.once('listening', resolve))
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const base = `http://127.0.0.1:${addr.port}`
  t.after(() => server.close())
  const headers = { authorization: `tma ${initAdmin}`, 'content-type': 'application/json' }

  const mine = await fetch(`${base}/api/swipe/mine`, { headers })
  assert.equal(mine.status, 200)
  const mineBody = (await mine.json()) as {
    bot: string
    addChannel: string
    addGroup: string
    chats: Array<{ id: string; username?: string; preview: Array<{ id: string; kind: string; photo?: string; views: number }> }>
  }
  assert.match(mineBody.addChannel, /t\.me\/\w+\?startchannel&admin=post_messages\+invite_users/)
  assert.match(mineBody.addGroup, /t\.me\/\w+\?startgroup&admin=invite_users/)
  const ch = mineBody.chats.find((c) => c.id === String(channelId))
  assert.ok(ch)
  assert.equal(ch.preview.length, 10)
  assert.equal(ch.preview[0].id, 's:morning_espresso_demo:210')
  assert.equal(ch.preview[0].kind, 'photo')
  assert.ok(ch.preview[0].photo?.includes('fresh_photo.jpg'))
  assert.equal(ch.preview[0].views, 3_100_000)

  const pub = await fetch(`${base}/api/swipe/chat/${channelId}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      topic: 'Еда',
      about: 'Кофейни и рецепты.',
      posts: ['s:morning_espresso_demo:210', 's:morning_espresso_demo:201'],
    }),
  })
  assert.equal(pub.status, 200)
  const after = (await pub.json()) as { chats: Array<{ id: string; listingPosts: Array<{ id: string; photo?: string }> }> }
  const listed = after.chats.find((c) => c.id === String(channelId))?.listingPosts ?? []
  assert.deepEqual(listed.map((p) => p.id), ['s:morning_espresso_demo:210', 's:morning_espresso_demo:201'])
  // в persist только выбранные, не вся лента t.me/s
  const stored = swipe.chats[String(channelId)]?.listing?.posts ?? []
  assert.deepEqual(stored.map((p) => p.id), ['s:morning_espresso_demo:210', 's:morning_espresso_demo:201'])
  assert.equal(stored.length, 2)
  const d = deck()
  const card = d.items.find((x) => x.id === String(channelId))
  assert.ok(card && card.posts.some((p) => p.id === 's:morning_espresso_demo:210'))
})

test('wipeMyData removes this user’s listings', async () => {
  const { wipeMyData } = await import('./privacy.ts')
  wipeMyData(admin.id)
  const d = deck()
  assert.equal(d.items.some((i) => !i.demo && i.id === String(channelId)), false)
})

after(() => {
  flush()
})
})
