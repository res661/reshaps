import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { leftLabel } from '../src/screens/reshaps/pulse/format.ts'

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
