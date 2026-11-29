/**
 * Огонёк в Telegram: приглашение по /start f_<код>, /flame, уведомления и компактный огонёк прямо в чате.
 * Формат в чате по убыванию: виджет (sendWidget, Bot API 10.4) → rich message с кнопками (10.3) → фото с inline-кнопками.
 * Все нажатия идут в ту же логику (logic.ts), что и Mini App. Токен не логируем.
 */
import { state } from '../bot/core.ts'
import { tg, tgSafe } from '../tg.ts'
import { FlameError, daysWord, flameHooks, myFlames, partnerOf, requireMember, spark, streakOf, support, nextMilestone, dayKey, visualOf, VISUAL_LABEL } from './logic.ts'
import { flameDb, saveFlame } from './store.ts'
import type { ChatWidget, Flame } from './types.ts'
import { widgetHtml, widgetState } from './widget.ts'
import { answerInline, articleResult, escHtml, photoResult, savePrepared } from '../share/inline.ts'

const TEST = () => process.env.RESHAPS_FLAME_TEST === '1' || process.env.RESHAPS_PULSE_TEST === '1' || process.env.RESHAPS_ETHER_TEST === '1'
/** В тестах в Telegram не ходим */
function tgx<T = unknown>(method: string, params: Record<string, unknown>) {
  return TEST() ? Promise.resolve(null as T | null) : tgSafe<T>(method, params)
}
const app = () => (state.webappUrl || '').replace(/\/+$/, '')
const openBtn = (text: string, q: string) => (app() ? { text, web_app: { url: `${app()}/?${q}` } } : null)

/** Если сервер Telegram не знает sendWidget/sendRichMessage — помним и час не пробуем */
const broken: Record<string, number> = {}
const isBroken = (k: string) => (broken[k] ?? 0) > Date.now()

export function installFlameHooks() {
  flameHooks.notify = (n) => {
    if (TEST()) return
    const b = openBtn('Открыть огонёк', `flameid=${n.flameId}`)
    void tgx('sendMessage', { chat_id: n.to, text: n.text, reply_markup: b ? { inline_keyboard: [[b]] } : undefined })
  }
  flameHooks.changed = (f) => scheduleSync(f.id)
}

// ---------- форматы сообщения ----------

function imgUrl(f: Flame) {
  return app() ? `${app()}/flame-img/${f.id}/${f.rev}.png` : ''
}

function summary(f: Flame, uid: number, at = Date.now()) {
  const day = f.days[dayKey(at, f.tz)] ?? {}
  const partner = partnerOf(f, uid)
  const streak = streakOf(f, at)
  const ms = nextMilestone(f.total)
  const bar = '▰'.repeat(Math.round(ms.progress * 8)) + '▱'.repeat(8 - Math.round(ms.progress * 8))
  const title = f.status === 'pending' ? 'Общий огонёк ждёт второго' : `Общий огонёк${partner ? ` · ты и ${partner.name}` : ''}`
  const days = f.status === 'pending' ? 'Отправь приглашение из Mini App.' : streak ? `${streak} ${daysWord(streak)} вместе подряд · всего ${f.total}` : `${VISUAL_LABEL[visualOf(f, at)]} · всего ${f.total} ${daysWord(f.total)}`
  const today = f.status === 'pending' ? '' : `Сегодня: ты ${day[String(uid)] ? '✓' : '— ещё нет'}${partner ? ` · ${partner.name} ${day[String(partner.id)] ? '✓' : '— ещё нет'}` : ''}`
  const prog = ms.next ? `До этапа ${ms.next}: ${bar}` : 'Все этапы открыты'
  return { title, days, today, prog }
}

function richMessage(f: Flame, uid: number) {
  const s = summary(f, uid)
  const blocks: unknown[] = []
  const img = imgUrl(f)
  if (img) blocks.push({ type: 'photo', photo: { type: 'photo', media: img } })
  blocks.push({ type: 'paragraph', text: { type: 'bold', text: s.title } })
  blocks.push({ type: 'paragraph', text: s.days })
  if (s.today) blocks.push({ type: 'paragraph', text: s.today })
  blocks.push({ type: 'paragraph', text: s.prog })
  if (f.status === 'active')
    blocks.push({ type: 'buttons', buttons: [{ text: 'Поддержать', callback_data: `fl:s:${f.id}`, style: 'primary' }, { text: 'Отправить искру', callback_data: `fl:k:${f.id}` }] })
  const open = openBtn('Открыть огонёк', `flameid=${f.id}`)
  if (open) blocks.push({ type: 'buttons', buttons: [open] })
  return { blocks }
}

function keyboard(f: Flame) {
  const rows: unknown[][] = []
  if (f.status === 'active') rows.push([{ text: 'Поддержать', callback_data: `fl:s:${f.id}` }, { text: 'Отправить искру', callback_data: `fl:k:${f.id}` }])
  const open = openBtn('Открыть огонёк', `flameid=${f.id}`)
  if (open) rows.push([open])
  return { inline_keyboard: rows }
}

function caption(f: Flame, uid: number) {
  const s = summary(f, uid)
  return [`<b>${esc(s.title)}</b>`, esc(s.days), esc(s.today), esc(s.prog)].filter(Boolean).join('\n')
}
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

type Kind = ChatWidget['kind'] | 'text'

/** Отправить огонёк в личку участника. Возвращает использованный формат. */
export async function sendFlameChat(uid: number, flameId?: string): Promise<Kind | null> {
  const f = flameId ? requireMember(flameId, uid) : (myFlames(uid).find((x) => x.status === 'active') ?? myFlames(uid)[0])
  if (!f) {
    if (TEST()) return 'text'
    const b = openBtn('Создать огонёк', 'flame=new')
    await tgx('sendMessage', { chat_id: uid, text: 'Общий огонёк — одна живая штука на двоих. Создай его в Reshaps и отправь приглашение.', reply_markup: b ? { inline_keyboard: [[b]] } : undefined })
    return 'text'
  }
  if (TEST()) return 'widget'
  const forced = process.env.RESHAPS_FLAME_CHAT
  const order: Array<ChatWidget['kind']> = forced === 'rich' ? ['rich', 'photo'] : forced === 'photo' ? ['photo'] : ['widget', 'rich', 'photo']
  for (const kind of order) {
    if (isBroken(kind)) continue
    try {
      const msg = await sendAs(kind, f, uid)
      if (msg?.message_id) {
        f.widgets[String(uid)] = { chat: uid, mid: msg.message_id, kind, at: Date.now() }
        saveFlame()
        console.log(`[flame] chat format: ${kind}`)
        return kind
      }
    } catch (e) {
      const m = (e as Error).message
      console.warn(`[flame] ${kind} failed:`, m)
      // чат недоступен (бот заблокирован и т.п.) — другие форматы не помогут
      if (/: 403 |chat not found|bot was blocked|user is deactivated/i.test(m)) return null
      // формат не поддержан / отклонён — пробуем следующий, этот час не трогаем.
      // INPUT_MEDIA_WIDGET_NOT_ALLOWED — политика Telegram (с 13.11.2026 обычным ботам виджеты в проде закрыты): проверяем раз в 12 ч
      broken[kind] = Date.now() + (/WIDGET_NOT_ALLOWED/.test(m) ? 12 * 3600_000 : 3600_000)
    }
  }
  const msg = await tgSafe<{ message_id: number }>('sendMessage', { chat_id: uid, text: caption(f, uid), parse_mode: 'HTML', reply_markup: keyboard(f) })
  return msg ? 'text' : null
}

async function sendAs(kind: ChatWidget['kind'], f: Flame, uid: number) {
  if (kind === 'widget')
    return tg<{ message_id: number }>('sendWidget', { chat_id: uid, html: widgetHtml(), chat_data: JSON.stringify(widgetState(f, uid)), allow_queries: true })
  if (kind === 'rich') return tg<{ message_id: number }>('sendRichMessage', { chat_id: uid, rich_message: richMessage(f, uid) })
  if (!imgUrl(f)) throw new Error('no public url for photo')
  return tg<{ message_id: number }>('sendPhoto', { chat_id: uid, photo: imgUrl(f), caption: caption(f, uid), parse_mode: 'HTML', reply_markup: keyboard(f) })
}

async function editAs(w: ChatWidget, f: Flame, uid: number) {
  if (w.kind === 'widget') return tg('editMessageWidgetData', { chat_id: w.chat, message_id: w.mid, chat_data: JSON.stringify(widgetState(f, uid)) })
  if (w.kind === 'rich') return tg('editMessageText', { chat_id: w.chat, message_id: w.mid, rich_message: richMessage(f, uid) })
  return tg('editMessageMedia', { chat_id: w.chat, message_id: w.mid, media: { type: 'photo', media: imgUrl(f), caption: caption(f, uid), parse_mode: 'HTML' }, reply_markup: keyboard(f) })
}

/** Правки одного сообщения идут по очереди, иначе Telegram отменяет предыдущую («canceled by new edit message request») */
const editChain = new Map<string, Promise<void>>()
function safeEdit(w: ChatWidget, f: Flame, uid: number): Promise<void> {
  if (TEST()) return Promise.resolve()
  const key = `${w.chat}:${w.mid}`
  const next = (editChain.get(key) ?? Promise.resolve()).then(() => doEdit(w, f, uid))
  editChain.set(key, next)
  void next.finally(() => editChain.get(key) === next && editChain.delete(key))
  return next
}

async function doEdit(w: ChatWidget, f: Flame, uid: number) {
  try {
    await editAs(w, f, uid)
  } catch (e) {
    const m = (e as Error).message
    if (/not modified|canceled by new edit/i.test(m)) return
    console.warn('[flame] edit', m)
    // устаревшее/удалённое сообщение больше не обновляем
    if (/not found|can't be edited|message to edit/i.test(m) && f.widgets[String(uid)]?.mid === w.mid) {
      delete f.widgets[String(uid)]
      saveFlame()
    }
  }
}

const timers = new Map<string, ReturnType<typeof setTimeout>>()
function scheduleSync(id: string) {
  if (TEST()) return
  clearTimeout(timers.get(id))
  timers.set(id, setTimeout(() => {
    timers.delete(id)
    const f = flameDb.flames[id]
    if (!f) return
    for (const [uid, w] of Object.entries(f.widgets)) void safeEdit(w, f, Number(uid))
  }, 700))
}

// ---------- приглашение via @бот ----------

export function inviteUrl(code: string) {
  return `https://t.me/${state.botUsername || 'reshapsbot'}?start=f_${code}`
}

/** Карточка приглашения: картинка огонька + текст + кнопка. Одна и та же для shareMessage и инлайн-режима. */
export function flameInviteResult(f: Flame) {
  const inviter = f.members[0]?.name ?? 'Друг'
  const button = { text: 'Зажечь огонёк ✦', url: inviteUrl(f.code) }
  const caption = `<b>${escHtml(inviter)} зовёт тебя разжечь общий огонёк</b>\nОдна живая искра на двоих — она растёт, когда вы оба заглядываете к ней.`
  const base = app()
  if (!/^https:\/\//.test(base)) return articleResult(`f_${f.code}`, 'Общий огонёк', caption, button, `${inviter} зовёт разжечь его вдвоём`)
  return photoResult(`f_${f.code}`, `${base}/flame-img/${f.id}/${f.rev}.jpg`, { w: 1000, h: 640 }, caption, button, 'Общий огонёк')
}

export async function prepareFlameInvite(uid: number, f: Flame) {
  return { prepared: await savePrepared(uid, flameInviteResult(f)), query: `f_${f.code}` }
}

// ---------- нажатия из чата ----------

const ERR: Record<string, string> = {
  forbidden: 'Это не твой огонёк',
  not_found: 'Огонёк не найден',
  not_active: 'Огонёк ещё ждёт второго',
}

/** Общая обработка действия из виджета или кнопки. Возвращает текст ответа и признак «совместного прикосновения». */
export function chatAction(action: string, id: string, uid: number): { f: Flame | null; text: string; burst: boolean } {
  try {
    const f = requireMember(id, uid)
    if (action === 's') {
      const r = support(id, uid)
      return { f, burst: false, text: r.already ? 'Сегодня ты уже поддержал(а) огонёк' : r.joint ? (r.milestone ? `Вы оба здесь — открыт этап ${r.milestone}!` : 'Вы оба поддержали — огонёк вырос') : `Готово. ${partnerOf(f, uid)?.name ?? 'Второй'} ещё не поддерживал(а) сегодня` }
    }
    if (action === 'k') {
      const r = spark(id, uid)
      return { f, burst: r.burst, text: r.limited ? 'Не так быстро' : r.burst ? 'Совместное прикосновение!' : 'Искра в огне ✦' }
    }
    return { f, burst: false, text: '' }
  } catch (e) {
    if (e instanceof FlameError) return { f: flameDb.flames[id] && flameDb.flames[id]!.members.some((m) => m.id === uid) ? flameDb.flames[id]! : null, burst: false, text: ERR[e.message] ?? 'Не получилось' }
    throw e
  }
}

type WidgetQuery = { id: string; from: { id: number }; chat?: { id: number }; message_id?: number; data?: string }
type CallbackQuery = { id: string; from: { id: number }; data?: string; message?: { message_id: number; chat: { id: number }; photo?: unknown; rich_message?: unknown } }
type Msg = { chat?: { type: string; id: number }; from?: { id: number; first_name?: string }; text?: string }

export async function handleFlameUpdate(u: Record<string, unknown>): Promise<boolean> {
  const wq = u.widget_query as WidgetQuery | undefined
  if (wq) {
    const m = String(wq.data ?? '').match(/^([rsk]):(\w{4,16})$/)
    if (!m) {
      await tgx('answerWidgetQuery', { widget_query_id: wq.id, data: JSON.stringify({ m: 'Неизвестное действие' }) })
      return true
    }
    const uid = wq.from.id
    const { f, text, burst } = chatAction(m[1]!, m[2]!, uid)
    const st = f ? widgetState(f, uid) : null
    await tgx('answerWidgetQuery', { widget_query_id: wq.id, data: JSON.stringify({ m: text, st, b: burst ? 1 : 0 }) })
    if (f && wq.chat && wq.message_id) {
      const cur = f.widgets[String(uid)]
      const w: ChatWidget = { chat: wq.chat.id, mid: wq.message_id, kind: 'widget', at: Date.now() }
      if (!cur || cur.mid <= w.mid) {
        if (!cur || cur.mid !== w.mid || cur.kind !== 'widget') {
          f.widgets[String(uid)] = w
          saveFlame()
        }
      } else if (m[1] !== 'r') void safeEdit(w, f, uid) // старое сообщение: обновим и его
    }
    return true
  }

  const iq = u.inline_query as { id: string; query?: string } | undefined
  const fq = iq ? String(iq.query ?? '').trim().match(/^f_(\w{4,16})$/) : null
  if (iq && fq) {
    const id = flameDb.codes[fq[1]!]
    const f = id ? flameDb.flames[id] : undefined
    await answerInline(iq.id, f && f.status === 'pending' ? [flameInviteResult(f)] : [])
    return true
  }

  const cq = u.callback_query as CallbackQuery | undefined
  if (cq?.data?.startsWith('fl:')) {
    const m = cq.data.match(/^fl:([rsk]):(\w{4,16})$/)
    const uid = cq.from.id
    const r = m ? chatAction(m[1]!, m[2]!, uid) : { f: null, text: 'Кнопка устарела', burst: false }
    await tgx('answerCallbackQuery', { callback_query_id: cq.id, text: r.text || undefined })
    if (r.f && cq.message) {
      const kind: ChatWidget['kind'] = cq.message.rich_message ? 'rich' : cq.message.photo ? 'photo' : 'rich'
      const w: ChatWidget = { chat: cq.message.chat.id, mid: cq.message.message_id, kind, at: Date.now() }
      const cur = r.f.widgets[String(uid)]
      if (!cur || cur.mid <= w.mid) {
        r.f.widgets[String(uid)] = w
        saveFlame()
      }
      if (cq.message.photo || cq.message.rich_message) void safeEdit(w, r.f, uid)
      else void tgx('editMessageText', { chat_id: w.chat, message_id: w.mid, text: caption(r.f, uid), parse_mode: 'HTML', reply_markup: keyboard(r.f) })
    }
    return true
  }

  const msg = u.message as Msg | undefined
  if (msg?.chat?.type !== 'private' || !msg.text) return false
  const text = msg.text.trim()
  const uid = msg.from?.id ?? msg.chat.id
  const start = text.match(/^\/start\s+f_(\w{4,16})$/)
  if (start) {
    const code = start[1]!
    const id = flameDb.codes[code]
    const f = id ? flameDb.flames[id] : undefined
    if (TEST()) return true
    if (!f) {
      await tgx('sendMessage', { chat_id: uid, text: 'Это приглашение уже не действует. Попроси новую ссылку.' })
      return true
    }
    const inviter = f.members[0]?.name ?? 'Друг'
    const full = f.members.length >= 2 && !f.members.some((x) => x.id === uid)
    const b = openBtn(full ? 'Открыть Reshaps' : 'Открыть приглашение', full ? 'flame=list' : `flame=${code}`)
    await tgx('sendMessage', {
      chat_id: uid,
      text: full ? 'У этого огонька уже двое участников. Можно создать свой.' : `${inviter} зовёт тебя разжечь общий огонёк — одну живую штуку на двоих. Он растёт, когда вы оба заглядываете к нему.`,
      reply_markup: b ? { inline_keyboard: [[b]] } : undefined,
    })
    return true
  }
  if (/^\/flame(@\w+)?$/.test(text)) {
    await sendFlameChat(uid)
    return true
  }
  return false
}
