import { pulse, save } from './store.ts'
import { markOrbitProgress, pairStreakId } from './streaks.ts'
import { dayKey, now } from './time.ts'
import type { PairMission } from './types.ts'

export const QUESTIONS: Array<{ text: string; options: [string, string] }> = [
  { text: 'Как прошёл день?', options: ['Легко', 'Тяжело'] },
  { text: 'Сейчас скорее…', options: ['Спокойно', 'В деле'] },
  { text: 'Что выберешь?', options: ['Кофе', 'Чай'] },
  { text: 'Сегодня хочется…', options: ['Людей', 'Тишины'] },
  { text: 'Настроение ближе к…', options: ['🌙 Ночи', '☀️ Дню'] },
  { text: 'Планы на вечер?', options: ['Дом', 'Выход'] },
]

function pickQuestion(day: string, pairId: string) {
  const n = Math.abs(hash(`${day}:${pairId}`))
  return QUESTIONS[n % QUESTIONS.length]
}

function hash(s: string) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return h
}

export function missionKey(day: string, pairId: string) {
  return `${day}:${pairId}`
}

export function todaysMission(a: number, b: number, at = now()): PairMission {
  const pairId = pairStreakId(a, b)
  const day = dayKey(at)
  const id = missionKey(day, pairId)
  let m = pulse.missions[id]
  if (!m) {
    m = { day, pairId, question: pickQuestion(day, pairId), answers: {}, guesses: {} }
    pulse.missions[id] = m
    save()
  }
  return m
}

function bothAnswered(m: PairMission) {
  const [x, y] = m.pairId.slice(2).split(':')
  return m.answers[x] != null && m.answers[y] != null
}

function bothSignaled(a: number, b: number, day: string, at: number) {
  const start = at - 36 * 3600_000
  const fromA = pulse.pings.some((p) => p.from === a && p.to === b && p.at >= start && dayKey(p.at) === day)
  const fromB = pulse.pings.some((p) => p.from === b && p.to === a && p.at >= start && dayKey(p.at) === day)
  return { me: fromA, friend: fromB, done: fromA && fromB }
}

export function missionView(me: number, friend: number, at = now()) {
  const m = todaysMission(me, friend, at)
  const day = dayKey(at)
  const signal = bothSignaled(me, friend, day, at)
  const myAns = m.answers[String(me)]
  const theirAns = m.answers[String(friend)]
  const myGuess = m.guesses[String(me)]
  const theirGuess = m.guesses[String(friend)]
  return {
    day,
    pairId: m.pairId,
    signal,
    question: m.question,
    myAnswer: myAns ?? null,
    theirAnswer: theirAns ?? null,
    /** ответ друга виден, только если оба ответили или ты уже угадал */
    revealAnswer: bothAnswered(m) || myGuess != null,
    myGuess: myGuess ?? null,
    theirGuess: theirGuess ?? null,
    guessCorrect: myGuess != null && theirAns != null ? myGuess === theirAns : null,
  }
}

export function answerMission(me: number, friend: number, option: number, at = now()) {
  if (!Number.isInteger(option) || option < 0 || option > 1) {
    throw Object.assign(new Error('bad_option'), { code: 400 })
  }
  const m = todaysMission(me, friend, at)
  m.answers[String(me)] = option
  save()
  if (bothAnswered(m)) {
    markOrbitProgress(me, friend, at)
    markOrbitProgress(friend, me, at)
  }
  return missionView(me, friend, at)
}

export function guessMission(me: number, friend: number, option: number, at = now()) {
  if (!Number.isInteger(option) || option < 0 || option > 1) {
    throw Object.assign(new Error('bad_option'), { code: 400 })
  }
  const m = todaysMission(me, friend, at)
  if (m.answers[String(friend)] == null) throw Object.assign(new Error('friend_not_answered'), { code: 400 })
  m.guesses[String(me)] = option
  save()
  markOrbitProgress(me, friend, at)
  return missionView(me, friend, at)
}

export function noteSignal(from: number, to: number, at = now()) {
  const day = dayKey(at)
  const sig = bothSignaled(from, to, day, at)
  if (sig.me) markOrbitProgress(from, to, at)
  if (sig.done) {
    markOrbitProgress(from, to, at)
    markOrbitProgress(to, from, at)
  }
}
