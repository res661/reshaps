import { describe, test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { inflateSync, deflateSync } from 'node:zlib'

process.env.RESHAPS_FLAME_TEST = '1'
process.env.RESHAPS_FLAME_NOSAVE = '1'

const L = await import('./flame/logic.ts')
const { resetFlame, flameDb } = await import('./flame/store.ts')
const { widgetHtml, widgetState } = await import('./flame/widget.ts')
const { chatAction, handleFlameUpdate, flameInviteResult } = await import('./flame/bot.ts')
const { state } = await import('./bot/core.ts')
const { photoResult, articleResult } = await import('./share/inline.ts')

const A = 101
const B = 202
const C = 303
// 2026-03-10 12:00 UTC
let clock = Date.UTC(2026, 2, 10, 12, 0, 0)
const DAY = 24 * 3600_000
const notices: Array<{ to: number; text: string }> = []
L.flameHooks.now = () => clock
L.flameHooks.notify = (n) => { notices.push(n) }

function pair() {
  const f = L.createFlame(A, 'Аня', 'UTC')
  L.joinFlame(f.code, B, 'Борис')
  return f
}

describe('Общий огонёк', () => {
  beforeEach(() => {
    resetFlame()
    notices.length = 0
    clock = Date.UTC(2026, 2, 10, 12, 0, 0)
  })

  test('создание: ссылка, повторное «Создать» отдаёт тот же огонёк', () => {
    const f = L.createFlame(A, 'Аня', 'Europe/Warsaw')
    assert.equal(f.status, 'pending')
    assert.equal(f.members.length, 1)
    assert.equal(L.createFlame(A, 'Аня').id, f.id)
    assert.equal(flameDb.codes[f.code], f.id)
    assert.equal(f.history[0]!.kind, 'born')
    assert.equal(f.tz, 'Europe/Warsaw')
    assert.equal(L.createFlame(C, 'X', 'Bad/Zone').tz, 'UTC')
  })

  test('вход: ровно двое, себя не пускаем, третьего отклоняем, повтор — без ошибки', () => {
    const f = L.createFlame(A, 'Аня')
    assert.equal(L.inviteInfo(f.code, A).state, 'self')
    assert.throws(() => L.joinFlame(f.code, A, 'Аня'), /self_join/)
    assert.equal(L.inviteInfo(f.code, B).state, 'open')
    L.joinFlame(f.code, B, 'Борис')
    assert.equal(f.status, 'active')
    assert.equal(f.members.length, 2)
    assert.equal(L.joinFlame(f.code, B, 'Борис').id, f.id)
    assert.equal(L.inviteInfo(f.code, C).state, 'full')
    assert.throws(() => L.joinFlame(f.code, C, 'Третий'), /full/)
    assert.equal(f.members.length, 2)
    assert.throws(() => L.joinFlame('nope', C, 'X'), /invite_gone/)
    assert.equal(notices.filter((n) => n.to === A).length, 1)
  })

  test('чужой не может действовать с огоньком; до входа второго поддержка недоступна', () => {
    const f = L.createFlame(A, 'Аня')
    assert.throws(() => L.support(f.id, A), /not_active/)
    L.joinFlame(f.code, B, 'Борис')
    assert.throws(() => L.support(f.id, C), /forbidden/)
    assert.throws(() => L.spark(f.id, C), /forbidden/)
    assert.throws(() => L.setMood(f.id, C, 'calm'), /forbidden/)
    assert.throws(() => L.setMood(f.id, A, 'angry'), /bad_mood/)
  })

  test('поддержка — одна в день на человека; второй раз ничего не меняет', () => {
    const f = pair()
    const r1 = L.support(f.id, A)
    assert.equal(r1.already, false)
    assert.equal(r1.joint, false)
    const energy = f.energy
    const r2 = L.support(f.id, A)
    assert.equal(r2.already, true)
    assert.equal(f.energy, energy)
    const v = L.flameView(f, A)
    assert.equal(v.me.supported, true)
    assert.equal(v.partner!.supported, false, 'нельзя показывать, что второй уже поддержал')
    assert.equal(f.jointDays, 0)
    assert.equal(notices.filter((n) => n.to === B && /поддержал/.test(n.text)).length, 1)
  })

  test('оба поддержали → энергия, серия +1, событие в истории, первый этап', () => {
    const f = pair()
    L.support(f.id, A)
    const r = L.support(f.id, B)
    assert.equal(r.joint, true)
    assert.equal(r.milestone, 1)
    assert.equal(f.jointDays, 1)
    assert.equal(f.total, 1)
    assert.ok(f.history.some((e) => e.kind === 'joint'))
    assert.ok(f.history.some((e) => e.kind === 'first_joint'))
    assert.equal(L.flameView(f, B).streak, 1)
    assert.equal(L.visualOf(f), 'special', 'этап дня делает пламя особым')
    clock += DAY
    L.support(f.id, A)
    L.support(f.id, B)
    assert.equal(f.jointDays, 2)
  })

  test('пропущенный день → ослаб (не удалён), событие один раз; затем серия с 1', () => {
    const f = pair()
    for (let i = 0; i < 3; i++) {
      L.support(f.id, A)
      L.support(f.id, B)
      clock += DAY
    }
    assert.equal(f.jointDays, 3)
    assert.equal(L.streakOf(f), 3, 'вчера был совместный день — серия жива')
    clock += DAY // целый день пропущен
    assert.equal(L.isWeak(f), true)
    const v = L.flameView(f, A)
    assert.equal(v.visual, 'weak')
    assert.equal(v.streak, 0)
    L.flameView(f, B)
    assert.equal(f.history.filter((e) => e.kind === 'weak').length, 1)
    assert.ok(flameDb.flames[f.id], 'огонёк не удаляется')
    L.support(f.id, A)
    const r = L.support(f.id, B)
    assert.equal(r.revived, true)
    assert.equal(f.jointDays, 1)
    assert.equal(f.total, 4)
    assert.equal(L.isWeak(f), false)
  })

  test('день считается по поясу огонька на сервере', () => {
    const f = L.createFlame(A, 'Аня', 'Asia/Tokyo')
    L.joinFlame(f.code, B, 'Борис')
    clock = Date.UTC(2026, 2, 10, 14, 30) // 23:30 в Токио
    L.support(f.id, A)
    clock = Date.UTC(2026, 2, 10, 15, 30) // 00:30 следующего дня в Токио
    const r = L.support(f.id, B)
    assert.equal(r.joint, false, 'разные дни огонька — не совместный день')
    assert.equal(L.dayKey(clock, 'Asia/Tokyo'), '2026-03-11')
    assert.ok(L.dayEndsAt(clock, 'Asia/Tokyo') > clock)
  })

  test('совместное прикосновение: оба нажали в окне 10 c → вспышка, вне окна — нет', () => {
    const f = pair()
    assert.equal(L.spark(f.id, A).burst, false)
    clock += 4000
    assert.equal(L.spark(f.id, B).burst, true)
    assert.ok(f.history.some((e) => e.kind === 'touch'))
    assert.equal(L.visualOf(f), 'special')
    clock += 5000
    assert.equal(L.spark(f.id, A).burst, false, 'кулдаун вспышки')
    clock += 60_000
    L.spark(f.id, A)
    clock += 11_000
    assert.equal(L.spark(f.id, B).burst, false, 'вне окна')
  })

  test('искры: ограничение частоты, история сворачивается в одно событие', () => {
    const f = pair()
    L.spark(f.id, A)
    assert.equal(L.spark(f.id, A).limited, true, 'слишком быстро')
    clock += 1000
    L.spark(f.id, A)
    const sparks = f.history.filter((e) => e.kind === 'spark')
    assert.equal(sparks.length, 1)
    assert.equal(sparks[0]!.count, 2)
    assert.equal(notices.filter((n) => n.to === B && /искру/.test(n.text)).length, 1, 'уведомление об искрах не спамит')
  })

  test('идемпотентность: тот же ключ не засчитывается дважды', () => {
    const f = pair()
    clock += 1
    L.spark(f.id, A, 'k1')
    clock += 2000
    L.spark(f.id, A, 'k1')
    assert.equal(f.sparks[String(A)]!.length, 1)
    const r1 = L.support(f.id, A, 's1')
    const r2 = L.support(f.id, A, 's1')
    assert.equal(r1.already, false)
    assert.equal(r2.already, true)
    const w1 = L.warmth(f.id, A, 'w1')
    const w2 = L.warmth(f.id, A, 'w1')
    assert.equal(w1.sent, true)
    assert.equal(w2.sent, true)
    assert.equal(f.history.filter((e) => e.kind === 'warmth').length, 1)
    clock += 1000
    assert.equal(L.warmth(f.id, A).sent, false, 'тепло — не чаще раза в 10 минут')
  })

  test('этапы 1/3/7/14/30/50/100 открываются по совместным дням и меняют огонёк', () => {
    const f = pair()
    const tiers: number[] = []
    for (let i = 0; i < 100; i++) {
      L.support(f.id, A)
      L.support(f.id, B)
      tiers.push(L.tierOf(f))
      clock += DAY
    }
    assert.deepEqual(f.milestones, [1, 3, 7, 14, 30, 50, 100])
    assert.equal(tiers[0], 1)
    assert.equal(tiers[2], 2)
    assert.equal(tiers[6], 3)
    assert.equal(tiers[99], 7)
    assert.equal(L.nextMilestone(f.total).next, null)
    assert.ok(f.level > 1)
    assert.equal(L.visualOf(f), 'big')
    assert.ok(f.history.length <= 200)
    assert.ok(f.history.some((e) => e.kind === 'born'), 'рождение не вытесняется из истории')
  })

  test('уведомления уважают выключатель', () => {
    const f = pair()
    L.setNotify(f.id, B, false)
    L.support(f.id, A)
    assert.equal(notices.filter((n) => n.to === B).length, 0)
  })

  test('настроение меняет только анимацию, не прогресс', () => {
    const f = pair()
    const e = f.energy
    L.setMood(f.id, A, 'playful')
    assert.equal(f.mood, 'playful')
    assert.equal(f.energy, e)
    assert.equal(f.jointDays, 0)
  })

  test('виджет в чате: состояние ≤1024 байт, HTML ≤32К и ≤4096 после zlib', () => {
    const f = pair()
    L.support(f.id, A)
    const st = JSON.stringify(widgetState(f, A, clock))
    assert.ok(Buffer.byteLength(st) <= 1024)
    const html = widgetHtml()
    assert.ok(Buffer.byteLength(html) <= 32768)
    const z = deflateSync(Buffer.from(html), { level: 9 })
    assert.ok(z.length < 3900, `compressed ${z.length}`)
    assert.equal(inflateSync(z).toString(), html)
    assert.ok(!/🔥/.test(html), 'огонёк — свой SVG, не эмодзи')
    const s = JSON.parse(st)
    assert.deepEqual(s.a.slice(1), [1])
    assert.deepEqual(s.b.slice(1), [0])
  })

  test('виджет и кнопки идут в ту же логику: двойное нажатие, чужой, устаревшее', async () => {
    const f = pair()
    const r1 = chatAction('s', f.id, A)
    assert.match(r1.text, /ещё не поддерживал/)
    const r2 = chatAction('s', f.id, A)
    assert.match(r2.text, /уже/)
    assert.equal(Object.keys(f.days[L.dayKey(clock, 'UTC')]!).length, 1)
    assert.equal(chatAction('s', f.id, C).text, 'Это не твой огонёк')
    assert.equal(chatAction('s', 'zzzzzz', A).text, 'Огонёк не найден')
    // апдейты: widget_query и callback_query забираются модулем огонька
    assert.equal(await handleFlameUpdate({ widget_query: { id: '1', from: { id: B }, data: `s:${f.id}`, chat: { id: B }, message_id: 7 } }), true)
    assert.equal(f.jointDays, 1)
    assert.equal(f.widgets[String(B)]!.mid, 7)
    assert.equal(await handleFlameUpdate({ callback_query: { id: '2', from: { id: A }, data: 'other' } }), false, 'чужие кнопки не трогаем')
    assert.equal(await handleFlameUpdate({ message: { chat: { type: 'private', id: A }, text: '/start p_abc' } }), false, 'чужие /start не трогаем')
  })

  test('приглашение уходит via @бот: картинка JPEG + кнопка на t.me/<бот>?start=f_<код>', async () => {
    state.botUsername = 'reshapsbot'
    state.webappUrl = 'https://example.trycloudflare.com/'
    const f = L.createFlame(A, 'Аня')
    const r = flameInviteResult(f) as ReturnType<typeof photoResult>
    assert.equal(r.type, 'photo')
    assert.match(r.photo_url, /^https:\/\/example\.trycloudflare\.com\/flame-img\/\w+\/\d+\.jpg$/)
    assert.equal(r.thumbnail_url, r.photo_url)
    assert.match(r.caption, /Аня зовёт тебя разжечь общий огонёк/)
    const btn = r.reply_markup.inline_keyboard[0]![0]!
    assert.equal(btn.url, `https://t.me/reshapsbot?start=f_${f.code}`)
    assert.match(btn.text, /Зажечь огонёк/)
    state.webappUrl = ''
    const a = flameInviteResult(f) as ReturnType<typeof articleResult>
    assert.equal(a.type, 'article', 'без публичного https — текст с кнопкой')
    assert.equal(a.reply_markup.inline_keyboard[0]![0]!.url, btn.url)
    // инлайн-режим: @reshapsbot f_<код> забирает модуль огонька, прочие запросы — нет
    assert.equal(await handleFlameUpdate({ inline_query: { id: 'q1', from: { id: B }, query: `f_${f.code}` } }), true)
    assert.equal(await handleFlameUpdate({ inline_query: { id: 'q2', from: { id: B }, query: '' } }), false)
  })
})
