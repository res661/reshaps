import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { leftLabel, compactCount, topReactions, splitReactions, isNegativeReaction } from '../src/screens/reshaps/pulse/format.ts'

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
