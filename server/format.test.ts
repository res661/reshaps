import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { leftLabel, compactCount, topReactions, splitReactions, isNegativeReaction, lifeTint, optimisticReact, swipeAction, pickDefault, islandPlacement, deepPostId, mediaBox, menuPlacement } from '../src/screens/reshaps/pulse/format.ts'
import { isLightColor, launchParams, resolveScheme } from '../src/lib/tgTheme.ts'

describe('leftLabel', () => {
  test('keeps remaining time on one compact line', () => {
    assert.equal(leftLabel(0), 'исчезает')
    assert.equal(leftLabel(-1), 'исчезает')
    assert.equal(leftLabel(12_000), '12с')
    assert.equal(leftLabel(5 * 60_000), '5м')
    assert.equal(leftLabel((5 * 60 + 51) * 60_000), '5ч 51м')
    assert.equal(leftLabel(6 * 3600_000), '6ч')
  })
})

describe('compactCount', () => {
  test('formats large action-row numbers compactly', () => {
    assert.equal(compactCount(0), '0')
    assert.equal(compactCount(42), '42')
    assert.equal(compactCount(999), '999')
    assert.equal(compactCount(1000), '1K')
    assert.equal(compactCount(1200), '1.2K')
    assert.equal(compactCount(15_000), '15K')
    assert.equal(compactCount(15_400), '15K')
    assert.equal(compactCount(99_000), '99K')
    assert.equal(compactCount(99_499), '99K')
    assert.equal(compactCount(999_499), '999K')
    assert.equal(compactCount(1_200_000), '1.2M')
    assert.equal(compactCount(15_000_000), '15M')
  })
})

describe('topReactions', () => {
  test('picks the 2–3 leading emojis and the total count', () => {
    const list = [
      { emoji: '❤️', count: 1200 },
      { emoji: '👎', count: 10 },
      { emoji: '🤡', count: 50 },
      { emoji: '💩', count: 1 },
    ]
    assert.deepEqual(topReactions(list), { emojis: ['❤️', '🤡', '👎'], total: 1261 })
    assert.deepEqual(topReactions(list, 2), { emojis: ['❤️', '🤡'], total: 1261 })
    assert.deepEqual(topReactions([]), { emojis: [], total: 0 })
    assert.deepEqual(topReactions([{ emoji: '❤️', count: 0 }, { emoji: '👎', count: 0 }]), { emojis: [], total: 0 })
  })
})

describe('splitReactions', () => {
  test('keeps negative reactions visible as their own group', () => {
    const list = [
      { emoji: '❤️', count: 99_000 },
      { emoji: '👎', count: 10 },
      { emoji: '🤡', count: 50 },
      { emoji: '💩', count: 1 },
    ]
    const { positive, negative } = splitReactions(list)
    assert.deepEqual(topReactions(positive), { emojis: ['❤️'], total: 99_000 })
    assert.deepEqual(topReactions(negative), { emojis: ['🤡', '👎', '💩'], total: 61 })
    assert.deepEqual(topReactions(negative, 2), { emojis: ['🤡', '👎'], total: 61 })
    assert.equal(isNegativeReaction('❤️'), false)
    assert.equal(isNegativeReaction('👎'), true)
    assert.equal(isNegativeReaction('🤡'), true)
    assert.equal(isNegativeReaction('💩'), true)
    assert.deepEqual(splitReactions([]), { positive: [], negative: [] })
  })
})

describe('lifeTint', () => {
  test('blue while plenty of time, amber under 15 min, red under 5 min', () => {
    assert.equal(lifeTint(3 * 3600_000), 'blue')
    assert.equal(lifeTint(15 * 60_000), 'blue')
    assert.equal(lifeTint(14 * 60_000), 'amber')
    assert.equal(lifeTint(5 * 60_000), 'amber')
    assert.equal(lifeTint(4 * 60_000 + 59_000), 'red')
    assert.equal(lifeTint(0), 'red')
  })
})

describe('optimisticReact', () => {
  const base = [
    { emoji: '❤️', count: 10, mine: false, paid: false, stars: 0 },
    { emoji: '👎', count: 3, mine: true, paid: false, stars: 0 },
  ]
  test('switches my single free reaction like the server does', () => {
    const r = optimisticReact(base, '❤️')
    assert.deepEqual(r.map((x) => [x.emoji, x.count, x.mine]), [['❤️', 11, true], ['👎', 2, false]])
  })
  test('same emoji removes it; new emoji is appended', () => {
    assert.deepEqual(optimisticReact(base, '👎').map((x) => [x.emoji, x.count, x.mine]), [['❤️', 10, false], ['👎', 2, false]])
    const r = optimisticReact(base, '🤡')
    assert.equal(r.find((x) => x.emoji === '🤡')?.mine, true)
    assert.equal(r.find((x) => x.emoji === '👎')?.mine, false)
  })
})

describe('swipeAction', () => {
  test('right = react, left = extend, short or vertical = nothing', () => {
    assert.equal(swipeAction(90, 10), 'react')
    assert.equal(swipeAction(-90, 5), 'extend')
    assert.equal(swipeAction(50, 0), null)
    assert.equal(swipeAction(80, 70), null)
  })
})

describe('pickDefault', () => {
  test('keeps a valid saved value, falls back otherwise', () => {
    assert.equal(pickDefault(24, [1, 6, 24], 6), 24)
    assert.equal(pickDefault('x', [1, 6, 24], 6), 6)
    assert.equal(pickDefault(undefined, [5, 15, 50], 5), 5)
  })
})

describe('islandPlacement', () => {
  const view = { width: 360, height: 780 }
  const size = { width: 212, height: 52 }
  test('centred above the pill', () => {
    const p = islandPlacement({ left: 150, top: 400, width: 60, height: 26 }, view, size)
    assert.equal(p.below, false)
    assert.equal(p.top, 400 - 8 - 52)
    assert.equal(p.left, 180 - 106)
    assert.equal(p.originX, 106)
  })
  test('never clips at the left or right edge at 360px', () => {
    const l = islandPlacement({ left: 16, top: 400, width: 58, height: 26 }, view, size)
    assert.equal(l.left, 8)
    assert.ok(l.originX >= 14 && l.originX < 106)
    const r = islandPlacement({ left: 300, top: 400, width: 50, height: 26 }, view, size)
    assert.equal(r.left + r.width, 352)
    assert.ok(r.originX > 106)
  })
  test('flips below when there is no room on top; shrinks on tiny screens', () => {
    assert.equal(islandPlacement({ left: 150, top: 30, width: 60, height: 26 }, view, size).below, true)
    assert.equal(islandPlacement({ left: 10, top: 300, width: 40, height: 26 }, { width: 200, height: 400 }, size).width, 184)
  })
})

describe('v24 client helpers', () => {
  test('deepPostId: start_param p_… or ?post=…, rejects junk', () => {
    assert.equal(deepPostId('p_e_mx1hskik_bf77dd', null), 'e:mx1hskik:bf77dd')
    assert.equal(deepPostId('', 'e_abc_123'), 'e:abc:123')
    assert.equal(deepPostId('inv_42', null), null)
    assert.equal(deepPostId(null, '<script>'), null)
  })
  test('mediaBox: exact ratio inside 4:5…1.91:1 → cover (no crop); outside → clamped + contain (no empty space thanks to blur)', () => {
    assert.deepEqual(mediaBox(1), { box: 1, fit: 'cover' })
    assert.deepEqual(mediaBox(16 / 9), { box: 16 / 9, fit: 'cover' })
    assert.deepEqual(mediaBox(0.5), { box: 0.8, fit: 'contain' })
    assert.deepEqual(mediaBox(3), { box: 1.91, fit: 'contain' })
    assert.equal(mediaBox(undefined).box, 4 / 3)
  })
})

describe('menuPlacement (меню «…» островком)', () => {
  const view = { width: 390, height: 844 }
  test('drops below the button, right-aligned to it', () => {
    const p = menuPlacement({ left: 340, top: 120, width: 32, height: 32 }, view, { width: 248, height: 200 })
    assert.equal(p.below, true)
    assert.equal(p.left + p.width, 372)
    assert.equal(p.top, 158)
  })
  test('flips above near the bottom and stays inside safe areas', () => {
    const p = menuPlacement({ left: 340, top: 760, width: 32, height: 32 }, view, { width: 248, height: 200 }, 90, 34)
    assert.equal(p.below, false)
    assert.ok(p.top + 200 <= 760)
    const q = menuPlacement({ left: 10, top: 100, width: 32, height: 32 }, { width: 390, height: 300 }, { width: 248, height: 260 }, 90, 0)
    assert.ok(q.top >= 98, 'never under the Telegram header')
    assert.ok(q.left >= 8)
  })
})

describe('Telegram theme follows the client (no forced dark)', () => {
  test('bg colour decides light/dark, then colorScheme, then hash params, then system', () => {
    assert.equal(isLightColor('#ffffff'), true)
    assert.equal(isLightColor('#212121'), false)
    assert.equal(isLightColor('nope'), null)
    assert.equal(resolveScheme('dark', { bg_color: '#ffffff' }), 'light')
    assert.equal(resolveScheme('light', { bg_color: '#18222d' }), 'dark')
    assert.equal(resolveScheme('light', {}), 'light')
    assert.equal(resolveScheme(undefined, undefined, { bg_color: '#f0f0f0' }), 'light')
    assert.equal(resolveScheme(undefined, undefined, undefined, false), 'light')
    assert.equal(resolveScheme(undefined, undefined, undefined, true), 'dark')
  })
  test('launch params from the URL hash', () => {
    const theme = encodeURIComponent(JSON.stringify({ bg_color: '#ffffff', text_color: '#000000' }))
    const p = launchParams(`#tgWebAppData=query_id%3D1&tgWebAppVersion=8.0&tgWebAppPlatform=ios&tgWebAppThemeParams=${theme}`)
    assert.equal(p.platform, 'ios')
    assert.equal(p.initData, 'query_id=1')
    assert.equal(p.theme?.bg_color, '#ffffff')
    assert.deepEqual(launchParams(''), { theme: undefined, initData: undefined, platform: undefined })
  })
})
