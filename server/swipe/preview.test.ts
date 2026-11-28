process.env.RESHAPS_CHANNELS = '1'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  allowedPhotoHost,
  clearPreviewCache,
  parseTmePreview,
  parseViews,
  previewHooks,
  previewPosts,
} from './preview.ts'

const dir = dirname(fileURLToPath(import.meta.url))
const fixture = readFileSync(join(dir, 'fixtures/tme-s-demo.html'), 'utf8')

describe('t.me/s preview parser', () => {
  afterEach(() => {
    clearPreviewCache()
    delete previewHooks.fetchHtml
  })

  test('parseViews understands K/M and spaces', () => {
    assert.equal(parseViews('100'), 100)
    assert.equal(parseViews('1.2K'), 1200)
    assert.equal(parseViews('15.4K'), 15400)
    assert.equal(parseViews('1 234'), 1234)
    assert.equal(parseViews('2.5M'), 2_500_000)
    assert.equal(parseViews('3.1M'), 3_100_000)
  })

  test('parses fixture: last 10 posts, newest first, no older ones', () => {
    const posts = parseTmePreview(fixture)
    assert.equal(posts.length, 10)
    assert.deepEqual(posts.map((p) => p.messageId), [210, 209, 208, 207, 206, 205, 204, 203, 202, 201])
    assert.ok(!posts.some((p) => p.messageId === 101 || p.messageId === 102))
    const latest = posts[0]
    assert.equal(latest.id, 's:demo_channel:210')
    assert.equal(latest.kind, 'photo')
    assert.equal(latest.title, 'Свежий заголовок')
    assert.match(latest.text, /Самый новый пост с фото/)
    assert.equal(latest.photoUrl, 'https://cdn4.telesco.pe/file/fresh_photo.jpg')
    assert.equal(latest.views, 3_100_000)
    assert.equal(latest.date, Date.parse('2026-11-28T15:00:00+00:00') / 1000)
    assert.equal(latest.link, 'https://t.me/demo_channel/210')
    const withPhoto = posts.find((p) => p.messageId === 202)
    assert.ok(withPhoto)
    assert.equal(withPhoto.kind, 'photo')
    assert.equal(withPhoto.photoUrl, 'https://cdn1.telesco.pe/file/demo_photo_202.jpg')
    assert.equal(withPhoto.views, 15400)
    assert.match(withPhoto.text, /Фото с подписью/)
    assert.equal(withPhoto.title, 'Фото с подписью.')
    const textOnly = posts.find((p) => p.messageId === 201)
    assert.equal(textOnly?.kind, 'text')
    assert.equal(textOnly?.photoUrl, undefined)
  })

  test('empty or junk html yields no posts', () => {
    assert.deepEqual(parseTmePreview(''), [])
    assert.deepEqual(parseTmePreview('<html><body>no messages</body></html>'), [])
  })

  test('previewPosts caches briefly and uses hook, rejects bad usernames', async () => {
    let n = 0
    previewHooks.fetchHtml = async (username) => {
      n += 1
      assert.equal(username, 'demo_channel')
      return fixture
    }
    const a = await previewPosts('demo_channel')
    const b = await previewPosts('demo_channel')
    assert.equal(n, 1)
    assert.equal(a.length, 10)
    assert.equal(b[0].id, a[0].id)
    assert.deepEqual(await previewPosts('bad name'), [])
    assert.deepEqual(await previewPosts('ab'), [])
    assert.equal(n, 1)
    clearPreviewCache()
    await previewPosts('demo_channel')
    assert.equal(n, 2)
  })

  test('allowedPhotoHost only telesco.pe', () => {
    assert.equal(allowedPhotoHost('cdn1.telesco.pe'), true)
    assert.equal(allowedPhotoHost('telesco.pe'), true)
    assert.equal(allowedPhotoHost('evil.example'), false)
    assert.equal(allowedPhotoHost('telesco.pe.evil.com'), false)
    assert.equal(allowedPhotoHost('cdn.telegram.org'), false)
  })
})
