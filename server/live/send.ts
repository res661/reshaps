/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Доставка живых карточек: инлайн-результат / подготовленное сообщение и обновление всех копий
 * по inline_message_id. Картинка рисуется по состоянию и отдаётся по /card/<hash>.jpg
 * (Telegram не даёт загружать файл в инлайн-сообщение — только ссылку).
 */
import { createHash } from 'node:crypto'
import type { LiveCard } from '../db.ts'
import { db, save } from '../db.ts'
import { TgError, tg } from '../tg.ts'
import { state, appLink } from '../bot/core.ts'
import { avatarKey, avatarOf } from '../cards/avatars.ts'
import type { CardView, Person } from '../cards/render.ts'
import { canvasLib, peopleOf, renderCard } from '../cards/render.ts'
import { KIND_LABEL, head, markup, renderText, renderView, summary } from './model.ts'
import { esc } from '../tg.ts'
import { fmtLeft, streakState } from './streak.ts'

const jpegs = new Map<string, { buf: Buffer; at: number }>()
const MAX_JPEGS = 200

const base = () => state.webappUrl.replace(/\/$/, '')
export const links = () => ({ bot: state.botUsername, open: appLink })

function people(v: CardView): Person[] {
  // одна и та же аватарка может встречаться несколько раз — объект Person у каждого свой
  return peopleOf(v)
}

async function withPhotos(v: CardView) {
  const timeout = new Promise((r) => setTimeout(r, 3500))
  await Promise.race([Promise.all(people(v).map(async (p) => (p.photo = (await avatarOf(p.id)) ?? undefined))), timeout])
}

function hashOf(v: CardView) {
  const plain = JSON.stringify(v, (k, val) => (k === 'photo' ? undefined : val))
  const av = people(v).map((p) => `${p.id}:${avatarKey(p.id)}`).join(',')
  return createHash('sha1').update(`L1|${plain}|${av}`).digest('hex').slice(0, 20)
}

/** Нарисовать текущее состояние карточки. null — картинок нет (нет canvas или адреса туннеля) */
export async function image(card: LiveCard): Promise<{ hash: string; url: string; buf: Buffer } | null> {
  if (!state.webappUrl || !(await canvasLib())) return null
  const v = renderView(card)
  await withPhotos(v)
  const hash = hashOf(v)
  const url = `${base()}/card/${hash}.jpg`
  const hit = jpegs.get(hash)
  if (hit) return { hash, url, buf: hit.buf }
  const buf = await renderCard(v)
  if (!buf) return null
  jpegs.set(hash, { buf, at: Date.now() })
  while (jpegs.size > MAX_JPEGS) jpegs.delete(jpegs.keys().next().value as string)
  return { hash, url, buf }
}

export function cardJpeg(hash: string): Buffer | null {
  return jpegs.get(hash)?.buf ?? null
}

/** Подпись под картинкой: коротко, детали — на картинке */
export function caption(card: LiveCard): string {
  const L = [head(card)]
  const p = card.phase
  if (card.kind === 'quiz' && p === 'play') {
    const q = card.questions?.[card.qIndex ?? 0]
    if (q) L.push(`<b>Вопрос ${(card.qIndex ?? 0) + 1}/${card.questions!.length}:</b> ${esc(q.q)}`)
  } else if (card.kind === 'poll') L.push(`<b>${esc(card.question ?? '')}</b>`, p === 'end' ? '🏁 Итоги' : '🤫 Анонимно — жми на имя')
  else if (card.kind === 'spy')
    L.push(p === 'play' ? '🤫 Жми «Моя роль» — увидишь только ты' : p === 'vote' ? '🗳 Кто шпион? Голосуйте' : p === 'end' ? '🔓 Шпион раскрыт' : 'Жмите «Играю» · от 3 человек')
  else if (card.kind === 'list') L.push(`${summary(card)} · жми «Беру» или ✅`)
  else if (card.kind === 'test') L.push(`Кто знает ${esc(card.ownerName.split(' ')[0])} лучше всех? · ${summary(card)}`)
  else if (card.kind === 'mood') L.push('Жми своё настроение — увидят все')
  else if (card.kind === 'streak') {
    const st = streakState(card)
    L.push(
      st.milestone
        ? `🏆 <b>${st.milestone} дней подряд!</b>`
        : st.state === 'lit'
          ? `🔥 <b>${st.count}</b> · сегодня засчитан`
          : st.state === 'risk'
            ? `🔥 <b>${st.count}</b> · ⏳ до полуночи ${fmtLeft(st.leftMs)} — отметьтесь все`
            : '💨 Огонь погас — жми «Я тут» и начните заново',
    )
  }
  else L.push(esc(summary(card)))
  if (card.closed) L.push('🔒 Закрыто автором')
  return L.join('\n')
}

/** Полный текст для текстовых карточек (без картинок) — не длиннее 4096 */
function fullText(card: LiveCard) {
  const t = renderText(card)
  return t.length > 4000 ? `${t.slice(0, 3990)}…` : t
}

let seq = 0
/** Инлайн-результат с карточкой: картинка, если можно, иначе текст */
export async function inlineResult(card: LiveCard): Promise<any> {
  const id = `${card.id}.${(seq++ % 1000).toString(36)}${Date.now().toString(36).slice(-3)}`
  const reply_markup = markup(card, links())
  const thumb = state.webappUrl ? `${base()}/thumb/${card.kind}.png` : undefined
  const img = card.media !== 'text' ? await image(card) : null
  if (img) {
    if (!card.media) {
      card.media = 'photo'
      save()
    }
    return {
      type: 'photo',
      id,
      photo_url: img.url,
      thumbnail_url: img.url,
      title: card.title,
      description: `${KIND_LABEL[card.kind]} · ${summary(card)}`,
      caption: caption(card),
      parse_mode: 'HTML',
      reply_markup,
    }
  }
  if (!card.media) {
    card.media = 'text'
    save()
  }
  return {
    type: 'article',
    id,
    title: `${card.emoji} ${card.title}`,
    description: `${KIND_LABEL[card.kind]} · ${summary(card)}`,
    ...(thumb ? { thumbnail_url: thumb, thumbnail_width: 160, thumbnail_height: 160 } : {}),
    input_message_content: { message_text: fullText(card), parse_mode: 'HTML', link_preview_options: { is_disabled: true } },
    reply_markup,
  }
}

/** Подготовленное сообщение для Telegram.WebApp.shareMessage */
export async function prepareMessage(card: LiveCard, userId: number): Promise<string | null> {
  const result = await inlineResult(card)
  try {
    const r: any = await tg('savePreparedInlineMessage', {
      user_id: userId,
      result,
      allow_user_chats: true,
      allow_bot_chats: false,
      allow_group_chats: true,
      allow_channel_chats: false,
    })
    return r?.id ?? null
  } catch (err) {
    console.warn('[live] prepare:', (err as Error).message)
    return null
  }
}

export function remember(card: LiveCard, inlineId?: string) {
  if (!inlineId || card.inline.includes(inlineId)) return false
  card.inline.push(inlineId)
  if (card.inline.length > 50) card.inline.splice(0, card.inline.length - 50)
  save()
  return true
}

const countButtons = (m: any): number => (m?.inline_keyboard ?? []).reduce((a: number, r: any[]) => a + r.length, 0)
const gone = (err: unknown) => err instanceof TgError && /MESSAGE_ID_INVALID|message to edit not found|message can't be edited/i.test(err.message)
const same = (err: unknown) => err instanceof TgError && /not modified/i.test(err.message)

async function editOne(card: LiveCard, inlineId: string, img: { url: string } | null) {
  const target = { inline_message_id: inlineId }
  const reply_markup = markup(card, links())
  try {
    if (card.media === 'photo' && img) {
      try {
        await tg('editMessageMedia', { ...target, media: { type: 'photo', media: img.url, caption: caption(card), parse_mode: 'HTML' }, reply_markup })
      } catch (err) {
        if (same(err) || gone(err)) throw err
        // картинку Telegram не забрал — хотя бы подпись и кнопки
        console.warn('[live] media:', (err as Error).message)
        await tg('editMessageCaption', { ...target, caption: caption(card), parse_mode: 'HTML', reply_markup })
      }
    } else if (card.media === 'photo') await tg('editMessageCaption', { ...target, caption: caption(card), parse_mode: 'HTML', reply_markup })
    else await tg('editMessageText', { ...target, text: fullText(card), parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup })
  } catch (err) {
    if (gone(err)) {
      card.inline = card.inline.filter((x) => x !== inlineId)
      save()
      return
    }
    if (!same(err)) console.warn('[live] edit:', (err as Error).message)
  }
  // всегда досылаем полную клавиатуру: замена фото в инлайн-сообщении иногда её снимает
  if (card.media === 'photo' && countButtons(reply_markup))
    await tg('editMessageReplyMarkup', { ...target, reply_markup }).catch((err) => {
      if (!same(err) && !gone(err)) console.warn('[live] markup:', (err as Error).message)
    })
}

/** Обновить все копии карточки (склеиваем частые нажатия) */
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const running = new Map<string, Promise<void>>()
export function refresh(card: LiveCard, ms = 600) {
  const t = timers.get(card.id)
  if (t) clearTimeout(t)
  timers.set(
    card.id,
    setTimeout(() => {
      timers.delete(card.id)
      const prev = running.get(card.id) ?? Promise.resolve()
      const next = prev.then(() => refreshNow(card)).catch((err) => console.warn('[live] refresh:', (err as Error).message))
      running.set(card.id, next)
    }, ms),
  )
}

export async function refreshNow(card: LiveCard) {
  const fresh = db.cards[card.id]
  if (!fresh || !fresh.inline.length) return
  const img = fresh.media === 'photo' ? await image(fresh) : null
  for (const id of fresh.inline.slice()) await editOne(fresh, id, img)
}

/** Только для тестов */
export async function _flush() {
  for (const [id, t] of timers) {
    clearTimeout(t)
    timers.delete(id)
    const c = db.cards[id]
    if (c) await refreshNow(c)
  }
  await Promise.all(running.values())
}
