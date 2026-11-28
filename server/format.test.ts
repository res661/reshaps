import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { leftLabel, compactCount } from '../src/screens/reshaps/pulse/format.ts'

describe('leftLabel', () => {
  test('keeps remaining time on one compact line', () => {
    assert.equal(leftLabel(0), 'исчезает')
    assert.equal(leftLabel(-1), 'исчезает')
    assert.equal(leftLabel(12_000), '12с')
    assert.equal(leftLabel(5 * 60_000), '5м')
    assert.equal(leftLabel((5 * 60 + 51) * 60_000), '5ч 51м')
    assert.equal(leftLabel(6 * 3600_000), '6ч')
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
    assert.equal(compactCount(999_499), '999K')
    assert.equal(compactCount(1_200_000), '1.2M')
    assert.equal(compactCount(15_000_000), '15M')
  })
})
})
