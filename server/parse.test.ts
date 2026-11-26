import assert from 'node:assert/strict'
import { test } from 'node:test'
import { extractDeadline, parseOrder, parseReminderCommand } from './parse.ts'

const now = new Date(2026, 10, 26, 21, 45).getTime()

test('reminder commands', () => {
  assert.equal(parseReminderCommand('.2ч', now), now + 2 * 3600_000)
  assert.equal(parseReminderCommand('.30м', now), now + 30 * 60_000)
  assert.equal(new Date(parseReminderCommand('.завтра 10:00', now)!).getHours(), 10)
  assert.equal(parseReminderCommand('.привет', now), null)
  assert.equal(parseReminderCommand('просто текст', now), null)
})

test('deal deadline', () => {
  const r = extractDeadline('500 грн до пт', now)
  assert.equal(r.rest, '500 грн')
  assert.equal(new Date(r.deadline!).getDay(), 5)
})

test('order parse', () => {
  const o = parseOrder('Логотип до пт 3000 грн', now)
  assert.equal(o.title, 'Логотип')
  assert.equal(o.price, '3000 грн')
})

test('inline reminder', async () => {
  const { parseInlineReminder } = await import('./parse.ts')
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
