/**
 * API живых карточек для мини-приложения. Наружу — только то, что можно видеть этому человеку:
 * голоса — счётчиками, правильные ответы теста — только автору, роль в «Шпионе» — только своя.
 */
import type { LiveCard, Member, Space } from '../db.ts'
import { countTap, db, newId, save } from '../db.ts'
import { KIND_LABEL, applyConfig, buildCard, pollOptions, press, quizScores, setMood, spyRole, spyTally, summary } from './model.ts'
import type { CardInput } from './model.ts'
import { cardsOf } from './bot.ts'
import { attachCard, canSee, cardLink, createSpace, isMember, joinCard, joinSpace, leaveCard, leaveSpace, shareText, spaceLink, spacesOf } from './spaces.ts'
import { linkMode } from '../bot/core.ts'
import { image, prepareMessage, refresh } from './send.ts'
import { dayKey, fmtLeft, streakState, addDays, dayStatus } from './streak.ts'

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
    streak: c.kind === 'streak' ? briefStreak(c, uid) : undefined,
  }
}

function briefStreak(c: LiveCard, uid: number) {
  const st = streakState(c)
  return { count: st.count, best: st.best, state: st.state, me: st.checkedToday.includes(uid), done: st.checkedToday.length, need: st.need.length, tier: st.tier, left: fmtLeft(st.leftMs) }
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
    link: cardLink(c),
    shareText: shareText('card', c.title, c.emoji),
    following: c.ownerId === uid || canSee(c, uid),
    space: c.spaceId && db.spaces[c.spaceId] ? { id: c.spaceId, title: db.spaces[c.spaceId].title, emoji: db.spaces[c.spaceId].emoji } : null,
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
    streak: c.kind === 'streak' ? streakInfo(c, uid) : null,
  }
}

export function streakInfo(c: LiveCard, uid: number, now = Date.now()) {
  const st = streakState(c, now)
  const got = new Set(st.checkedToday)
  // календарь: последние 6 недель (с понедельника)
  const dow = (new Date(`${st.today}T12:00:00Z`).getUTCDay() + 6) % 7
  const from = addDays(st.today, -(35 + dow))
  const days = Array.from({ length: 42 }, (_, i) => {
    const d = addDays(from, i)
    return { day: d, status: dayStatus(c, d, st.today) }
  })
  return {
    count: st.count,
    best: st.best,
    state: st.state,
    tier: st.tier,
    milestone: st.milestone,
    left: fmtLeft(st.leftMs),
    me: got.has(uid),
    members: st.need.map((m) => ({ id: m.id, name: m.name, checked: got.has(m.id) })),
    freeze: st.freezeAvailable,
    tz: c.tz ?? 'Europe/Warsaw',
    days,
    total: Object.keys(c.checkins ?? {}).filter((d) => dayStatus(c, d, st.today) === 'done').length,
  }
}

/** Пример состояния для превью настройки */
function demo(c: LiveCard, me: Member) {
  const a = { id: -11, name: 'Аня' }
  const b = { id: -12, name: 'Макс' }
  if (c.kind === 'list' && c.items?.[0]) {
    c.items[0].by = me
    if (c.items[1]) c.items[1] = { ...c.items[1], done: true, by: a }
  }
  if (c.kind === 'spy' || c.kind === 'quiz') c.members = [me, a, b]
  if (c.kind === 'poll') {
    if (c.pollMode !== 'names') c.members = [me, a, b]
    c.votes = { 1: 1, 2: 1, 3: 0 }
  }
  if (c.kind === 'test') {
    c.members = [a]
    c.answers = { [a.id]: (c.questions ?? []).map((q, i) => (i % 3 === 2 ? ((q.correct ?? 0) + 1) % q.options.length : (q.correct ?? 0))) }
  }
  if (c.kind === 'mood' && c.presets?.[0]) {
    c.members = [me, a]
    c.moods = { [me.id]: { ...c.presets[0], at: Date.now() - 120_000 }, [a.id]: { ...(c.presets[1] ?? c.presets[0]), at: Date.now() - 1_500_000 } }
  }
  if (c.kind === 'streak') {
    const today = dayKey(Date.now(), c.tz)
    c.members = [me, a]
    c.startDay = addDays(today, -6)
    c.joined = { [me.id]: c.startDay, [a.id]: c.startDay }
    c.checkins = {}
    for (let i = 1; i <= 6; i++) c.checkins[addDays(today, -i)] = [me.id, a.id]
    c.checkins[today] = [me.id]
  }
}

async function withImage(c: LiveCard, uid: number) {
  const img = await image(c).catch(() => null)
  return { ...cardDetail(c, uid), image: img ? `/card/${img.hash}.jpg` : null }
}

type Reply = { code: number; body: unknown }
const err = (code: number, error: string): Reply => ({ code, body: { error } })

export async function cardsApi(method: string, path: string, me: Member, body: Record<string, unknown>): Promise<Reply | null> {
  if (path === '/api/cards' && method === 'GET') return { code: 200, body: { cards: myCards(me.id) } }
  if (path === '/api/cards/preview' && method === 'POST') {
    const c = buildCard(body as unknown as CardInput, me, 'preview')
    if (typeof c === 'string') return { code: 200, body: { image: null, error: c } }
    demo(c, me)
    const img = await image(c).catch(() => null)
    return { code: 200, body: { image: img ? `/card/${img.hash}.jpg` : null } }
  }
  if (path === '/api/cards' && method === 'POST') {
    const own = Object.values(db.cards).filter((c) => c.ownerId === me.id)
    if (own.length >= 200) return err(400, 'Слишком много карточек — удали старые')
    const c = buildCard(body as unknown as CardInput, me, newId())
    if (typeof c === 'string') return err(400, c)
    const sp = typeof body.spaceId === 'string' ? db.spaces[body.spaceId] : undefined
    if (body.spaceId && (!sp || !isMember(sp, me.id))) return err(403, 'Ты не в этом пространстве')
    if (sp && !attachCard(sp, c)) return err(400, 'В пространстве слишком много карточек')
    db.cards[c.id] = c
    save()
    countTap(`app.card_new.${c.kind}`)
    return { code: 200, body: await withImage(c, me.id) }
  }
  const m = path.match(/^\/api\/cards\/(\w+)$/)
  if (!m) return null
  const card = db.cards[m[1]]
  if (!card) return err(404, 'not_found')
  if (method === 'GET') return { code: 200, body: await withImage(card, me.id) }
  if (method !== 'POST') return err(405, 'method')
  const own = card.ownerId === me.id
  const action = String(body.action ?? '')
  if (action === 'prepare') {
    const id = await prepareMessage(card, me.id)
    return { code: 200, body: { prepared: id, query: `card_${card.id}` } }
  }
  if (action === 'join') {
    // вход по ссылке: личность из подписанного initData (проверено в http.ts)
    const changed = joinCard(card, me)
    if (changed) {
      save()
      refresh(card)
    }
    return { code: 200, body: { ...(await withImage(card, me.id)), joined: changed } }
  }
  if (action === 'leave') {
    if (leaveCard(card, me.id)) {
      save()
      refresh(card)
    }
    return { code: 200, body: await withImage(card, me.id) }
  }
  if (action === 'link') return { code: 200, body: { url: cardLink(card), text: shareText('card', card.title, card.emoji), mode: linkMode() } }
  if (action === 'press') {
    const r = press(card, me, String(body.act ?? ''), Number(body.arg) || 0)
    if (r.changed) {
      save()
      refresh(card)
    }
    return { code: 200, body: { ...(await withImage(card, me.id)), toast: r.toast ?? null } }
  }
  if (action === 'mood') {
    if (card.kind !== 'mood') return err(400, 'kind')
    const text = String(body.text ?? '').trim()
    if (!text) return err(400, 'Напиши пару слов')
    setMood(card, me, String(body.emoji ?? ''), text)
    save()
    refresh(card)
    return { code: 200, body: await withImage(card, me.id) }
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
  return { code: 200, body: await withImage(card, me.id) }
}

// ---------- общие пространства ----------

export function spaceBrief(s: Space, uid: number) {
  return { id: s.id, title: s.title, emoji: s.emoji, theme: s.theme, kind: s.kind, own: s.ownerId === uid, members: s.members.length, cards: s.cards.filter((id) => db.cards[id]).length, updatedAt: s.updatedAt }
}

export const mySpaces = (uid: number) => spacesOf(uid).slice(0, 30).map((s) => spaceBrief(s, uid))

function spaceDetail(s: Space, uid: number) {
  const member = isMember(s, uid)
  return {
    ...spaceBrief(s, uid),
    member,
    ownerName: s.members.find((m) => m.id === s.ownerId)?.name ?? '',
    people: s.members.map((m) => ({ id: m.id, name: m.name })),
    // до вступления — только названия карточек, без содержимого
    list: s.cards
      .map((id) => db.cards[id])
      .filter((c): c is LiveCard => Boolean(c && !c.closed))
      .map((c) => (member ? cardBrief(c, uid) : { id: c.id, kind: c.kind, title: c.title, emoji: c.emoji, theme: c.theme, label: KIND_LABEL[c.kind] })),
    link: spaceLink(s),
    shareText: shareText('space', s.title, s.emoji),
    mode: linkMode(),
  }
}

export async function spacesApi(method: string, path: string, me: Member, body: Record<string, unknown>): Promise<Reply | null> {
  if (path === '/api/spaces' && method === 'GET') return { code: 200, body: { spaces: mySpaces(me.id) } }
  if (path === '/api/spaces' && method === 'POST') {
    const s = createSpace(me, body)
    if (typeof s === 'string') return err(400, s)
    return { code: 200, body: spaceDetail(s, me.id) }
  }
  const m = path.match(/^\/api\/spaces\/(\w+)$/)
  if (!m) return null
  const s = db.spaces[m[1]]
  if (!s) return err(404, 'not_found')
  if (method === 'GET') return { code: 200, body: spaceDetail(s, me.id) }
  const action = String(body.action ?? '')
  if (action === 'join') {
    const joined = joinSpace(s, me)
    if (joined) {
      save()
      for (const id of s.cards) if (db.cards[id]?.kind === 'streak') refresh(db.cards[id])
    }
    return { code: 200, body: { ...spaceDetail(s, me.id), joined } }
  }
  if (!isMember(s, me.id)) return err(403, 'Сначала вступи в пространство')
  if (action === 'leave') {
    if (s.ownerId === me.id) return err(400, 'Автор не может выйти — можно удалить')
    leaveSpace(s, me.id)
    save()
    return { code: 200, body: spaceDetail(s, me.id) }
  }
  if (action === 'attach') {
    const c = db.cards[String(body.cardId ?? '')]
    if (!c || c.ownerId !== me.id) return err(404, 'not_found')
    attachCard(s, c)
    save()
    refresh(c)
    return { code: 200, body: spaceDetail(s, me.id) }
  }
  if (s.ownerId !== me.id) return err(403, 'Менять может только автор')
  if (action === 'update') {
    const t = String(body.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)
    if (t) s.title = t
    if (typeof body.emoji === 'string' && body.emoji.trim()) s.emoji = body.emoji.trim().slice(0, 8)
    s.updatedAt = Date.now()
  } else if (action === 'delete') {
    for (const id of s.cards) if (db.cards[id]) db.cards[id].spaceId = undefined
    delete db.spaces[s.id]
    save()
    return { code: 200, body: { ok: true } }
  } else return err(400, 'action')
  save()
  return { code: 200, body: spaceDetail(s, me.id) }
}
