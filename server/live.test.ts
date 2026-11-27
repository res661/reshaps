import assert from 'node:assert/strict'
import { test } from 'node:test'
process.env.DATA_FILE = '/tmp/reshaps-live-test.json'
const { parseChip, parseMeet, matchLiveCommand } = await import('./bot/live.ts')

const FRI_14 = new Date(2026, 10, 27, 14, 0).getTime()

test('Собираемся: время, место, метка', () => {
  const m = parseMeet('кино пт 19:00 · Синема Парк', FRI_14)
  assert.equal(m.tag, 'Кино')
  assert.equal(m.place, 'Синема Парк')
  assert.equal(new Date(m.when!).getDate(), 27) // сегодня, а не через неделю
  assert.equal(new Date(parseMeet('днюха Кати 5 дек', FRI_14).when!).getMonth(), 11)
  assert.equal(parseMeet('', FRI_14).tag, 'Встреча')
})

test('Скинулись: сумма, на сколько, валюта, срок', () => {
  assert.deepEqual({ ...parseChip('2400 на 4 пицца', FRI_14)!, dueAt: undefined }, { total: 2400, n: 4, currency: '₽', title: 'Пицца', emoji: '🍕', dueAt: undefined })
  const one = parseChip('500 за билеты до пт', FRI_14)!
  assert.equal(one.n, 1)
  assert.equal(one.title, 'Билеты')
  assert.ok(one.dueAt)
  assert.equal(parseChip('1500 грн на 3 такси', FRI_14)!.currency, '₴')
  assert.equal(parseChip('2.4к на 4', FRI_14)!.total, 2400)
  assert.equal(parseChip('пицца', FRI_14), null)
})

test('Команды: в личках только с точкой', () => {
  assert.equal(matchLiveCommand('скинь 500')?.kind, 'chip')
  assert.equal(matchLiveCommand('скинь 500', true), null)
  assert.equal(matchLiveCommand('.скинь 500', true)?.kind, 'chip')
  assert.equal(matchLiveCommand('.собираемся кино', true)?.kind, 'meet')
  assert.equal(matchLiveCommand('собираемся завтра?', true), null)
  assert.equal(matchLiveCommand('.карта', true)?.kind, 'profile')
})
