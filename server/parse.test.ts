import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseInlineReminder, parseNatural, parseWhen } from './parse.ts'

const now = new Date(2026, 10, 26, 21, 45).getTime()

test('custom time', () => {
  assert.equal(parseWhen('2ч', now), now + 2 * 3600_000)
  assert.equal(parseWhen('30м', now), now + 30 * 60_000)
  assert.equal(new Date(parseWhen('завтра 10:00', now)!).getHours(), 10)
  assert.equal(parseWhen('привет', now), null)
})

test('reminder text with time', () => {
  const a = parseInlineReminder('2ч купить билеты', now)!
  assert.equal(a.text, 'купить билеты')
  assert.equal(a.when, now + 2 * 3600_000)
  const b = parseInlineReminder('через 30 мин позвонить маме', now)!
  assert.equal(b.text, 'позвонить маме')
  const c = parseInlineReminder('оплатить интернет завтра 10:00', now)!
  assert.equal(c.text, 'оплатить интернет')
  const d = parseInlineReminder('купить хлеб в 23:00', now)!
  assert.equal(d.text, 'купить хлеб')
  assert.equal(parseInlineReminder('просто текст', now), null)
})

test('natural time only when explicit', () => {
  assert.equal(parseNatural('позвонить маме завтра в 9', now)?.text, 'позвонить маме')
  assert.equal(parseNatural('просто заметка', now), null)
})
