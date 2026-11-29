/** v24: шеринг, экран друга, «Тебя спас», бусты, фото-пропорции, бесплатные реакции у каналов. */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { loadBoxEnv } from './env.ts'

process.env.RESHAPS_PULSE_TEST = '1'
process.env.RESHAPS_ETHER_TEST = '1'
process.env.RESHAPS_PULSE_DATA = join(tmpdir(), 'reshaps-share-test')
process.env.RESHAPS_ETHER_DATA = process.env.RESHAPS_PULSE_DATA
loadBoxEnv()
const DATA = process.env.RESHAPS_ETHER_DATA!
rmSync(DATA, { recursive: true, force: true })
mkdirSync(DATA, { recursive: true })

const { etherHooks, publishPost, startTip, startBurn, fulfillTip, feed, toggleReaction, startPromo, startProfilePromo, withPromo, promoLeft, saverNotice, profileView } = await import('./ether/logic.ts')
const { resetEther, ether } = await import('./ether/store.ts')
const { noticesFor, resetNoticeQueue } = await import('./ether/notices.ts')
const { pulse } = await import('./pulse/store.ts')
const { state } = await import('./bot/core.ts')
const { shareSig, checkSig, shareData, leftRu, plural, urgencyOf, renderShareCard, hasLogo, cardPhotoCount, photoBlockHeight } = await import('./ether/sharecard.ts')
const { encodePostId, decodePostId, shareLinks, startPayloadReply, defaultOg } = await import('./ether/share.ts')
const { sniffSize, warmPhotoMeta } = await import('./ether/photometa.ts')
const { saveEtherPhoto } = await import('./ether/media.ts')
const { PROMO } = await import('./ether/types.ts')
const { isEtherPayload } = await import('./ether/bot.ts')
const { startHttp } = await import('./http.ts')
const { postShareResult, postQuery, handlePostInline } = await import('./ether/inline.ts')
const { votePoll, pollOf, albumOf } = await import('./ether/logic.ts')
const { adminAction, adminState, isAdmin, isTestPost, TEST_ID_BASE } = await import('./ether/admin.ts')
const { expiresOf } = await import('./ether/logic.ts')

const author = { id: 501, name: 'Аня' }
const friend = { id: 502, name: 'Макс' }
const other = { id: 503, name: 'Лена' }
const T0 = Date.parse('2026-11-29T12:00:00+01:00')
const PORT = 3297

describe('v24 share + boosts', { concurrency: false }, () => {
  let server: ReturnType<typeof startHttp>
  before(() => {
    resetEther()
    etherHooks.now = () => T0
    state.webappUrl = ''
    server = startHttp(PORT)
  })
  after(() => {
    etherHooks.now = () => Date.now()
    server.close()
  })

  test('post id ↔ start param round-trip uses only allowed characters', () => {
    const id = 'e:mx1hskik:bf77dd'
    const enc = encodePostId(id)
    assert.match(`p_${enc}`, /^[A-Za-z0-9_-]{1,64}$/)
    assert.equal(decodePostId(enc), id)
  })

  test('share links: deep link without Main Mini App, startapp only when enabled, signed images', () => {
    const p = publishPost(author, { text: 'Тайна, которая скоро исчезнет навсегда', hours: 1, anon: true }, T0 - 37 * 60_000)
    state.mainApp = false
    const l = shareLinks(p.id, 'https://x.test')
    assert.equal(l.deep, `https://t.me/${state.botUsername || 'reshapsbot'}?start=p_${encodePostId(p.id)}`)
    assert.equal(l.startapp, null)
    assert.ok(l.story.includes(`k=${shareSig(p.id)}`))
    assert.ok(l.storyTeaser.endsWith('&t=1'))
    assert.equal(l.inviteText, 'Мой пост исчезнет через 23 мин — спаси 🙏')
    state.mainApp = true
    assert.ok(shareLinks(p.id, 'https://x.test').startapp?.includes('startapp=p_'))
    state.mainApp = false
    assert.ok(checkSig(p.id, shareSig(p.id)))
    assert.ok(!checkSig(p.id, '000000000000'))
    assert.ok(!checkSig('e:other:1', shareSig(p.id)))
  })

  test('card data never reveals an anonymous author; counts saves and burns', () => {
    pulse.users['501'] = { id: 501, name: 'Аня Секретная', username: 'anya_secret', invite: 'x', colors: ['#000', '#fff'], lastActiveAt: 0 } as never
    const p = publishPost(author, { text: 'Анонимно о важном', hours: 1, anon: true }, T0 - 30 * 60_000)
    fulfillTip(startTip(friend, p.id, 5, T0).payload, T0)
    fulfillTip(startTip(other, p.id, 5, T0).payload, T0)
    fulfillTip(startBurn(other, p.id, T0, 30).payload, T0)
    const d = shareData(ether.posts.find((x) => x.id === p.id), p.id, T0)
    assert.equal(d.author, 'Аноним')
    assert.equal(d.anon, true)
    assert.ok(!JSON.stringify(d).includes('Секретная'))
    assert.ok(!JSON.stringify(d).includes('anya_secret'))
    assert.equal(d.saves, 2)
    assert.equal(d.burns, 1)
    const named = publishPost(author, { text: 'От себя', hours: 2 }, T0)
    assert.equal(shareData(ether.posts.find((x) => x.id === named.id), named.id, T0).author, 'Аня Секретная')
  })

  test('russian plurals, time labels and urgency colours', () => {
    assert.equal(plural(1, ['раз', 'раза', 'раз']), 'раз')
    assert.equal(plural(3, ['раз', 'раза', 'раз']), 'раза')
    assert.equal(plural(12, ['раз', 'раза', 'раз']), 'раз')
    assert.equal(plural(22, ['раз', 'раза', 'раз']), 'раза')
    assert.equal(leftRu(23 * 60_000 + 5000), '23 мин')
    assert.equal(leftRu(135 * 60_000), '2 ч 15 мин')
    assert.equal(leftRu(0), 'исчез')
    assert.equal(urgencyOf(10 * 60_000), 'red')
    assert.equal(urgencyOf(40 * 60_000), 'amber')
    assert.equal(urgencyOf(3 * 3600_000), 'blue')
  })

  test('renders story 1080×1920 and preview 1200×630 PNGs', async () => {
    const p = ether.posts[0]!
    const d = shareData(p, p.id, T0)
    for (const [fmt, w, h] of [['story', 1080, 1920], ['preview', 1200, 630]] as const) {
      const buf = await renderShareCard(d, fmt, true)
      assert.ok(buf, 'canvas available')
      assert.equal(buf!.readUInt32BE(16), w)
      assert.equal(buf!.readUInt32BE(20), h)
    }
    assert.ok(hasLogo(), 'official logo drawn on cards')
  })

  test('default 1200×630 preview with logo exists', () => {
    const og = defaultOg()
    assert.ok(og)
    assert.equal(og!.readUInt32BE(16), 1200)
    assert.equal(og!.readUInt32BE(20), 630)
  })

  test('public routes: bad signature 403, good signature PNG, /p page with og tags + redirect', async () => {
    const p = ether.posts[0]!
    const enc = encodePostId(p.id)
    const bad = await fetch(`http://127.0.0.1:${PORT}/s/${enc}/story.png?k=nope`)
    assert.equal(bad.status, 403)
    const ok = await fetch(`http://127.0.0.1:${PORT}/s/${enc}/preview.png?k=${shareSig(p.id)}`)
    assert.equal(ok.status, 200)
    assert.equal(ok.headers.get('content-type'), 'image/png')
    const page = await fetch(`http://127.0.0.1:${PORT}/p/${enc}?k=${shareSig(p.id)}&t=1`)
    const html = await page.text()
    assert.equal(page.status, 200)
    assert.match(html, /og:image" content="[^"]+preview\.png\?k=[0-9a-f]{12}&amp;t=1/)
    assert.match(html, /http-equiv="refresh" content="1;url=https:\/\/t\.me\/[^"]+start=p_/)
    assert.ok(!html.includes('Секретная'))
  })

  test('/start p_<id>: photo + web_app button to the post; expired post says so', () => {
    state.webappUrl = 'https://app.test'
    const p = publishPost(author, { text: 'Живой', hours: 1 }, T0 - 10 * 60_000)
    const r = startPayloadReply(`p_${encodePostId(p.id)}`)!
    assert.ok(r.photo?.includes('/preview.png?k='))
    assert.equal(r.button.web_app.url, `https://app.test/?post=${encodePostId(p.id)}`)
    assert.match(r.text, /исчезнет через <b>50 мин<\/b>/)
    const gone = startPayloadReply('p_e_missing_000')!
    assert.equal(gone.photo, null)
    assert.match(gone.text, /уже исчез/)
    assert.equal(startPayloadReply('inv_123'), null)
    state.webappUrl = ''
  })

  test('a friend extending your post notifies «Тебя спас @name»', () => {
    resetNoticeQueue()
    pulse.users['502'] = { id: 502, name: 'Макс', username: 'maxorbit', invite: 'y', colors: ['#000', '#fff'], lastActiveAt: 0 } as never
    const p = publishPost(author, { text: 'Спасите', hours: 1 }, T0 - 40 * 60_000)
    fulfillTip(startTip(friend, p.id, 5, T0).payload, T0)
    assert.ok(noticesFor(author.id).some((n) => n.kind === 'extend' && n.text === 'Тебя спас @maxorbit · +1 ч'))
    assert.equal(saverNotice(999, 2), 'Тебя спас кто-то · +2 ч')
  })

  test('channel posts take free reactions too', async () => {
    const { onBotAddedToChannel } = await import('./ether/logic.ts')
    await onBotAddedToChannel({ id: -1009, title: 'Ч', username: 'ch', type: 'channel' }, author.id)
    const p = publishPost(author, { text: 'Канал', hours: 2, channelId: -1009 }, T0)
    toggleReaction(friend, p.id, '❤️')
    toggleReaction(other, p.id, '💩')
    const v = feed(friend, 'new', {}).find((x) => x.id === p.id)!
    assert.equal(v.reactions.find((r) => r.emoji === '❤️')?.mine, true)
    assert.equal(v.reactions.find((r) => r.emoji === '💩')?.count, 1)
    assert.ok(v.paidReactions?.length)
  })

  test('post boost: pins post above others in Лента/Топ for N hours, not in Сгорают; author only', () => {
    resetEther()
    const a = publishPost(author, { text: 'старый', hours: 6 }, T0 - 3 * 3600_000)
    const b = publishPost(friend, { text: 'новый', hours: 6 }, T0 - 60_000)
    assert.equal(feed(other, 'new', {})[0]!.id, b.id)
    assert.throws(() => startPromo(friend, a.id, 1, T0), (e: { code?: number }) => e.code === 403)
    const inv = startPromo(author, a.id, 3, T0)
    assert.equal(inv.stars, PROMO.post.find((x) => x.hours === 3)!.stars)
    assert.ok(isEtherPayload(inv.payload))
    assert.equal(feed(other, 'new', {})[0]!.id, b.id, 'unpaid boost does nothing')
    fulfillTip(inv.payload, T0)
    assert.equal(feed(other, 'new', {})[0]!.id, a.id)
    assert.equal(feed(other, 'hot', {})[0]!.id, a.id)
    const v = feed(other, 'new', {})[0]!
    assert.equal(v.promoLeftMs, 3 * 3600_000)
    assert.equal(v.extraHours, 0, 'boost does not extend life')
    // в «Сгорают» порядок по времени, буст не влияет
    const finalOrder = feed(other, 'final', {}).map((x) => x.id)
    assert.deepEqual(finalOrder, withPromo(ether.posts.filter(() => true).sort((x, y) => x.expiresAt - y.expiresAt), 'final', T0).map((x) => x.id))
    // стакается и кончается
    fulfillTip(startPromo(author, a.id, 1, T0 + 1).payload, T0 + 1)
    assert.equal(promoLeft(ether.posts.find((x) => x.id === a.id)!, T0), 4 * 3600_000)
    etherHooks.now = () => T0 + 4 * 3600_000 + 1
    assert.equal(feed(other, 'new', {})[0]!.id, b.id)
    etherHooks.now = () => T0
  })

  test('profile boost: one purchase lifts ALL live posts; costs more; needs a live post', () => {
    resetEther()
    assert.throws(() => startProfilePromo(author, 1, T0), (e: { code?: number }) => e.code === 409)
    const x = publishPost(author, { text: 'раз', hours: 6 }, T0 - 2 * 3600_000)
    const y = publishPost(author, { text: 'два', hours: 6, anon: true }, T0 - 90 * 60_000)
    const z = publishPost(friend, { text: 'чужой', hours: 6 }, T0 - 60_000)
    const inv = startProfilePromo(author, 1, T0)
    assert.equal(inv.posts, 2)
    assert.ok(inv.stars > PROMO.post[0].stars)
    fulfillTip(inv.payload, T0)
    const order = feed(other, 'new', {}).map((p) => p.id)
    assert.deepEqual(order.slice(0, 2).sort(), [x.id, y.id].sort())
    assert.equal(order[2], z.id)
    const prof = profileView(author, {}, T0)
    assert.equal(prof.profilePromoLeftMs, 3600_000)
    assert.ok(prof.purchases.some((p) => p.kind === 'promoall' && p.hours === 1))
    assert.deepEqual(prof.promo, PROMO)
  })

  test('photo meta: size sniffing and blur thumb for aspect-correct cards', async () => {
    const { canvasLib } = await import('./cards/render.ts')
    const lib = await canvasLib()
    const cv = lib.createCanvas(300, 600)
    cv.getContext('2d').fillRect(0, 0, 300, 600)
    const png = cv.toBuffer('image/png')
    const jpg = cv.toBuffer('image/jpeg')
    assert.deepEqual(sniffSize(png), { w: 300, h: 600 })
    assert.deepEqual(sniffSize(jpg), { w: 300, h: 600 })
    const url = saveEtherPhoto(jpg)
    const meta = await warmPhotoMeta(url)
    assert.equal(meta?.w, 300)
    assert.equal(meta?.h, 600)
    assert.match(meta?.thumb ?? '', /^data:image\/jpeg;base64,/)
    const p = publishPost(other, { text: '', hours: 1, anon: true, photo: url }, T0)
    const v = feed(author, 'new', {}).find((q) => q.id === p.id)!
    assert.equal(v.photo, url, 'anonymous posts can carry a photo')
    assert.equal(v.photoMeta?.h, 600)
    writeFileSync(join(DATA, 'noop'), '')
  })

  test('share cards include the post photos (single and album) and change size with them', async () => {
    const { canvasLib } = await import('./cards/render.ts')
    const lib = await canvasLib()
    const mk = (w: number, h: number, color: string) => {
      const cv = lib.createCanvas(w, h)
      const c = cv.getContext('2d')
      c.fillStyle = color
      c.fillRect(0, 0, w, h)
      return saveEtherPhoto(cv.toBuffer('image/jpeg'))
    }
    const a = mk(800, 600, '#ff0000')
    const b = mk(600, 800, '#00ff00')
    const c = mk(700, 700, '#0000ff')
    const one = publishPost(author, { text: 'С фото', hours: 2, photo: a }, T0)
    const album = publishPost(author, { text: 'Альбом', hours: 2, photos: [a, b, c] }, T0)
    const d1 = shareData(one, one.id, T0)
    const d3 = shareData(album, album.id, T0)
    assert.deepEqual(d1.photos, [a])
    assert.equal(d3.photos.length, 3)
    assert.equal(await cardPhotoCount(d3), 3)
    assert.deepEqual(shareData(undefined, 'x', T0).photos, [], 'gone post has no photos')
    const plain = await renderShareCard({ ...d1, photos: [] }, 'story')
    const withPhoto = await renderShareCard(d1, 'story')
    assert.ok(plain && withPhoto)
    assert.notDeepEqual(plain, withPhoto, 'photo changes the story card')
    const prev = await renderShareCard(d3, 'preview')
    assert.equal(prev!.readUInt32BE(16), 1200)
    // красный пиксель из фото попал в правую часть превью
    const img = await lib.loadImage(prev!)
    const cv = lib.createCanvas(1200, 630)
    const ctx = cv.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const px = ctx.getImageData(900, 200, 1, 1).data
    assert.ok(px[0] > 200 && px[1] < 80 && px[2] < 80, `photo drawn in preview, got ${px[0]},${px[1]},${px[2]}`)
    assert.equal(photoBlockHeight([{ width: 800, height: 600 }], 800, 720, 360), 600)
    assert.equal(photoBlockHeight([{ width: 100, height: 1000 }], 800, 720, 360), 720)
    assert.equal(photoBlockHeight([], 800, 720, 360), 0)
  })

  test('polls: anon only, 2–10 unique options, one anonymous vote, results after voting', () => {
    resetEther()
    assert.throws(() => pollOf(['один']), (e: { code?: number }) => e.code === 400)
    assert.throws(() => pollOf(Array.from({ length: 11 }, (_, i) => `в${i}`)), (e: { code?: number }) => e.code === 400)
    assert.deepEqual(pollOf([' Да ', 'да', 'Нет', '']), ['Да', 'Нет'])
    const p = publishPost(author, { text: 'Кофе или чай?', hours: 2, anon: true, poll: ['Кофе', 'Чай', 'Вода'] }, T0)
    const named = publishPost(author, { text: 'Без опроса', hours: 2, poll: ['a', 'b'] }, T0)
    assert.equal(ether.posts.find((x) => x.id === named.id)!.poll, undefined, 'polls only on anonymous posts')
    let v = feed(friend, 'new', {}).find((x) => x.id === p.id)!
    assert.equal(v.poll!.results, false)
    assert.ok(v.poll!.options.every((o) => o.count === null), 'no peeking before voting')
    votePoll(friend, p.id, 1, T0)
    votePoll(other, p.id, 1, T0)
    assert.throws(() => votePoll(friend, p.id, 0, T0), (e: { code?: number }) => e.code === 409)
    assert.throws(() => votePoll(author, p.id, 7, T0), (e: { code?: number }) => e.code === 400)
    v = feed(friend, 'new', {}).find((x) => x.id === p.id)!
    assert.equal(v.poll!.mine, 1)
    assert.deepEqual(v.poll!.options.map((o) => o.count), [0, 2, 0])
    assert.equal(v.poll!.total, 2)
    assert.ok(!JSON.stringify(v.poll).includes(String(friend.id)), 'voters are never exposed')
    const mineView = feed(author, 'new', {}).find((x) => x.id === p.id)!
    assert.equal(mineView.poll!.results, true, 'author sees results')
  })

  test('albums: up to 4 own photos, deduped; views counted once per viewer', async () => {
    resetEther()
    const { canvasLib } = await import('./cards/render.ts')
    const lib = await canvasLib()
    const urls = [0, 1, 2, 3, 4].map((i) => {
      const cv = lib.createCanvas(40 + i, 30)
      return saveEtherPhoto(cv.toBuffer('image/png'))
    })
    assert.equal(albumOf(undefined, [...urls, urls[0], '/ether-media/nope.jpg', 'https://evil/x.png']).length, 4)
    const p = publishPost(author, { text: 'альбом', hours: 2, anon: true, photos: urls.slice(0, 3) }, T0)
    const v = feed(friend, 'new', {}).find((x) => x.id === p.id)!
    assert.equal(v.album?.length, 3)
    assert.equal(v.photo, urls[0])
    feed(friend, 'new', {})
    feed(other, 'hot', {})
    assert.equal(feed(friend, 'new', {}).find((x) => x.id === p.id)!.views, 2)
  })

  test('admin panel: denied without RESHAPS_ADMIN_IDS, works for listed id; clear removes only test data', async () => {
    resetEther()
    delete process.env.RESHAPS_ADMIN_IDS
    assert.equal(isAdmin(author.id), false)
    assert.throws(() => adminState(author), (e: { code?: number }) => e.code === 403)
    await assert.rejects(adminAction(author, { action: 'seed', kind: 'anon' }), (e: { code?: number }) => e.code === 403)
    process.env.RESHAPS_ADMIN_IDS = `123, ${author.id}`
    assert.equal(isAdmin(author.id), true)
    assert.equal(isAdmin(friend.id), false)
    await assert.rejects(adminAction(friend, { action: 'clear' }), (e: { code?: number }) => e.code === 403)
    const real = publishPost(friend, { text: 'настоящий', hours: 6, anon: true }, T0 - 30 * 60_000)
    await adminAction(author, { action: 'seed', kind: 'anon' })
    await adminAction(author, { action: 'seed', kind: 'poll' })
    await adminAction(author, { action: 'seed', kind: 'channel' })
    await adminAction(author, { action: 'seed', kind: 'image', n: 2 })
    assert.equal(ether.posts.filter(isTestPost).length, 4)
    assert.ok(ether.posts.some((p) => p.poll && isTestPost(p)))
    assert.ok(ether.posts.some((p) => (p.photos?.length ?? 0) === 2))
    // время
    await adminAction(author, { action: 'setLeft', id: real.id, minutes: 9 })
    assert.equal(expiresOf(ether.posts.find((p) => p.id === real.id)!) - T0, 9 * 60_000)
    await adminAction(author, { action: 'shift', id: real.id, minutes: -60 })
    assert.equal(expiresOf(ether.posts.find((p) => p.id === real.id)!) - T0, 69 * 60_000)
    // реакции, продление, сжигание без звёзд
    await adminAction(author, { action: 'react', id: real.id, side: 'neg', n: 6 })
    const rp = ether.posts.find((p) => p.id === real.id)!
    assert.equal((rp.reactions!['👎']?.length ?? 0) + (rp.reactions!['🤡']?.length ?? 0) + (rp.reactions!['💩']?.length ?? 0), 6)
    await adminAction(author, { action: 'extend', id: real.id, hours: 1 })
    assert.equal(rp.extraHours, 1)
    await adminAction(author, { action: 'burn', id: real.id, minutes: 45 })
    assert.equal(rp.burnMs, 45 * 60_000)
    await adminAction(author, { action: 'resetBurns', id: real.id })
    assert.equal(rp.burnMs, 0)
    assert.deepEqual(rp.burnedBy, [])
    // уведомления и флаги
    await adminAction(author, { action: 'notify', kind: 'saver' })
    assert.ok(noticesFor(author.id).some((n) => n.text.startsWith('[тест] Тебя спас')))
    await adminAction(author, { action: 'flag', key: 'RESHAPS_HALL', on: true })
    assert.equal(process.env.RESHAPS_HALL, '1')
    await adminAction(author, { action: 'flag', key: 'RESHAPS_HALL', on: false })
    await assert.rejects(adminAction(author, { action: 'flag', key: 'BOT_TOKEN', on: true }), (e: { code?: number }) => e.code === 400)
    // очистка: тестовое ушло, настоящее осталось без фейковых реакций
    await adminAction(author, { action: 'clear' })
    assert.equal(ether.posts.filter(isTestPost).length, 0)
    assert.ok(ether.posts.some((p) => p.id === real.id))
    assert.ok(Object.values(rp.reactions ?? {}).flat().every((id) => id < TEST_ID_BASE))
    delete process.env.RESHAPS_ADMIN_IDS
  })

  test('admin HTTP route requires signed initData and admin id', async () => {
    const res = await fetch(`http://127.0.0.1:${PORT}/api/ether/admin`)
    assert.equal(res.status, 401)
  })

  test('Restime share to chat goes via bot: JPEG card + button, inline query p_/pt_/ps_', async () => {
    const author = { id: 777001, name: 'Автор' } as any
    const p = publishPost(author, { text: 'Поделюсь через бота', hours: 2 }, T0)
    const enc = encodePostId(p.id)
    const base = 'https://example.trycloudflare.com'
    const r = postShareResult(p.id, base, 'invite') as { type: string; photo_url: string; reply_markup: { inline_keyboard: { text: string; url: string }[][] } }
    assert.equal(r.type, 'photo')
    assert.match(r.photo_url, new RegExp(`^${base}/sj/${enc}/preview\\.jpg\\?k=`))
    assert.match(r.reply_markup.inline_keyboard[0]![0]!.url, new RegExp(`^https://t\\.me/.+start=p_${enc}$`))
    assert.equal(postShareResult(p.id, 'http://localhost', 'chat').type, 'article')
    assert.equal(postQuery(p.id, 'teaser'), `pt_${enc}`)
    assert.equal(await handlePostInline({ id: 'q', query: `ps_${enc}` }, base), true)
    assert.equal(await handlePostInline({ id: 'q', query: '' }, base), false)
    // JPEG отдаётся только с подписью
    const path = new URL(r.photo_url).pathname + new URL(r.photo_url).search
    const ok = await fetch(`http://127.0.0.1:${PORT}${path}`)
    assert.equal(ok.status, 200)
    assert.equal(ok.headers.get('content-type'), 'image/jpeg')
    const jpg = Buffer.from(await ok.arrayBuffer())
    assert.equal(jpg[0], 0xff)
    assert.equal(jpg[1], 0xd8)
    assert.equal((await fetch(`http://127.0.0.1:${PORT}/sj/${enc}/preview.jpg?k=nope`)).status, 403)
  })
})
