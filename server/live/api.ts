/**
 * API живых карточек для мини-приложения. Наружу — только то, что можно видеть этому человеку:
 * голоса — счётчиками, правильные ответы теста — только автору, роль в «Шпионе» — только своя.
 */
import type { LiveCard, Member } from '../db.ts'
import { countTap, db, newId, save } from '../db.ts'
import { KIND_LABEL, applyConfig, buildCard, pollOptions, press, quizScores, setMood, spyRole, spyTally, summary } from './model.ts'
import type { CardInput } from './model.ts'
import { cardsOf } from './bot.ts'
import { prepareMessage, refresh } from './send.ts'

export function cardBrief(c: LiveCard, uid: number) {
  return {
    id: c.id,
    kind: c.kind,
    label: KIND_LABEL[c.kind],
    title: c.title,
    emoji: c.emoji,
    theme: c.theme,
    summary: summary(c),
    own: c.ownerId === uid,
    sent: c.inline.length,
    members: c.members.length,
    updatedAt: c.updatedAt,
  }
}

export function myCards(uid: number) {
  return cardsOf(uid).slice(0, 40).map((c) => cardBrief(c, uid))
}

export function cardDetail(c: LiveCard, uid: number) {
  const own = c.ownerId === uid
  const qs = c.questions ?? []
  const counts = c.kind === 'poll' ? pollOptions(c).map((_, i) => Object.values(c.votes ?? {}).filter((v) => v === i).length) : undefined
  return {
    ...cardBrief(c, uid),
    ownerName: c.ownerName,
    closed: !!c.closed,
    phase: c.phase ?? null,
    round: c.round ?? 0,
    membersList: c.members.map((m) => ({ id: m.id, name: m.name })),
    items: c.items ?? null,
    // вопросы: автору — с ответами; остальным — без
    questions: c.kind === 'quiz' || c.kind === 'test' ? qs.map((q) => ({ q: q.q, options: q.options, ...(own || (c.kind === 'quiz' && c.phase === 'end') ? { correct: q.correct } : {}) })) : null,
    qIndex: c.qIndex ?? 0,
    scores: c.kind === 'quiz' || c.kind === 'test' ? quizScores(c).map((s) => ({ id: s.m.id, name: s.m.name, score: s.score, answered: s.answered })) : null,
    myAnswers: c.answers?.[uid] ?? null,
    question: c.question ?? null,
    pollMode: c.pollMode ?? null,
    options: c.kind === 'poll' ? pollOptions(c) : null,
    rawOptions: own ? (c.options ?? null) : null,
    counts: counts ?? null,
    myVote: c.kind === 'poll' ? (c.votes?.[uid] ?? null) : null,
    bank: c.bank !== false,
    voted: c.kind === 'spy' ? Object.keys(c.votes ?? {}).length : null,
    myRole: spyRole(c, uid),
    reveal: c.kind === 'spy' && c.phase === 'end' ? { spy: c.members.find((m) => m.id === c.spyId)?.name ?? '?', location: c.location, tally: spyTally(c).map((t) => ({ name: t.m.name, n: t.n })) } : null,
    presets: c.presets ?? null,
    moods: c.kind === 'mood' ? c.members.filter((m) => c.moods?.[m.id]).map((m) => ({ id: m.id, name: m.name, ...c.moods![m.id] })) : null,
  }
}

type Reply = { code: number; body: unknown }
const err = (code: number, error: string): Reply => ({ code, body: { error } })

export async function cardsApi(method: string, path: string, me: Member, body: Record<string, unknown>): Promise<Reply | null> {
  if (path === '/api/cards' && method === 'GET') return { code: 200, body: { cards: myCards(me.id) } }
  if (path === '/api/cards' && method === 'POST') {
    const own = Object.values(db.cards).filter((c) => c.ownerId === me.id)
    if (own.length >= 200) return err(400, 'Слишком много карточек — удали старые')
    const c = buildCard(body as unknown as CardInput, me, newId())
    if (typeof c === 'string') return err(400, c)
    db.cards[c.id] = c
    save()
    countTap(`app.card_new.${c.kind}`)
    return { code: 200, body: cardDetail(c, me.id) }
  }
  const m = path.match(/^\/api\/cards\/(\w+)$/)
  if (!m) return null
  const card = db.cards[m[1]]
  if (!card) return err(404, 'not_found')
  if (method === 'GET') return { code: 200, body: cardDetail(card, me.id) }
  if (method !== 'POST') return err(405, 'method')
  const own = card.ownerId === me.id
  const action = String(body.action ?? '')
  if (action === 'prepare') {
    const id = await prepareMessage(card, me.id)
    return { code: 200, body: { prepared: id, query: `card_${card.id}` } }
  }
  if (action === 'press') {
    const r = press(card, me, String(body.act ?? ''), Number(body.arg) || 0)
    if (r.changed) {
      save()
      refresh(card)
    }
    return { code: 200, body: { ...cardDetail(card, me.id), toast: r.toast ?? null } }
  }
  if (action === 'mood') {
    if (card.kind !== 'mood') return err(400, 'kind')
    const text = String(body.text ?? '').trim()
    if (!text) return err(400, 'Напиши пару слов')
    setMood(card, me, String(body.emoji ?? ''), text)
    save()
    refresh(card)
    return { code: 200, body: cardDetail(card, me.id) }
  }
  if (!own) return err(403, 'Менять может только автор')
  if (action === 'update') {
    const r = applyConfig(card, body as Partial<CardInput>)
    if (typeof r === 'string') return err(400, r)
    card.updatedAt = Date.now()
  } else if (action === 'close') card.closed = true
  else if (action === 'reopen') card.closed = false
  else if (action === 'reset') {
    card.members = card.kind === 'mood' ? card.members : []
    card.votes = {}
    card.answers = {}
    card.moods = card.kind === 'mood' ? {} : card.moods
    card.phase = card.kind === 'spy' || card.kind === 'quiz' ? 'lobby' : undefined
    card.qIndex = 0
    for (const it of card.items ?? []) {
      it.by = undefined
      it.done = false
    }
    card.updatedAt = Date.now()
  } else if (action === 'delete') {
    card.closed = true
    save()
    await refresh(card, 0)
    // копии в чатах остаются с пометкой «закрыто», данные удаляем чуть позже (после правки)
    setTimeout(() => {
      delete db.cards[card.id]
      save()
    }, 5000)
    return { code: 200, body: { ok: true } }
  } else return err(400, 'action')
  save()
  refresh(card)
  return { code: 200, body: cardDetail(card, me.id) }
}
