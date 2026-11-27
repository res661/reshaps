import { test } from 'node:test'
import assert from 'node:assert/strict'
process.env.DATA_FILE = '/tmp/live-test-db.json'
const { buildCard, markup, press, quizScores, renderText, spyRole } = await import('./live/model.ts')
import type { LiveCard } from './db.ts'

const owner = { id: 1, name: 'Рес' }
const u = (id: number, name: string) => ({ id, name })
const mk = (input: Record<string, unknown>) => buildCard(input as never, owner, 'abc12345') as LiveCard

test('list: беру / готово / чужой пункт', () => {
  const c = mk({ kind: 'list', items: ['A', 'B'] })
  assert.equal(press(c, u(2, 'Вася'), 't', 0).changed, true)
  assert.equal(press(c, u(3, 'Маша'), 't', 0).changed, false)
  press(c, u(3, 'Маша'), 'd', 1)
  assert.match(renderText(c), /1\/2 готово/)
  const cb = markup(c, { bot: 'reshapsbot' }).inline_keyboard.flat().map((b) => b.callback_data).filter(Boolean) as string[]
  assert.ok(cb.every((d) => Buffer.byteLength(d) <= 64))
})

test('spy: один шпион, роль только игрокам', () => {
  const c = mk({ kind: 'spy' })
  for (const p of [owner, u(2, 'A'), u(3, 'B'), u(4, 'C')]) press(c, p, 'j', 0)
  press(c, owner, 's', 0)
  const roles = [1, 2, 3, 4].map((id) => spyRole(c, id) ?? '')
  assert.equal(roles.filter((r) => r.includes('ШПИОН')).length, 1)
  assert.equal(spyRole(c, 99), null)
})

test('quiz: счёт до раскрытия не виден', () => {
  const c = mk({ kind: 'quiz', questions: [{ q: 'Q1', options: ['a', 'b'], correct: 1 }, { q: 'Q2', options: ['a', 'b'], correct: 0 }] })
  press(c, owner, 's', 0)
  press(c, u(2, 'A'), 'a', 1)
  assert.equal(quizScores(c)[0].score, 0)
  press(c, owner, 'q', 0)
  assert.equal(quizScores(c)[0].score, 1)
})

test('poll: один голос на человека, можно передумать', () => {
  const c = mk({ kind: 'poll', pollMode: 'names', options: ['Аня', 'Боря'] })
  press(c, u(2, 'A'), 'x', 0)
  press(c, u(2, 'A'), 'x', 1)
  assert.deepEqual(Object.values(c.votes ?? {}), [1])
})
