/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Отправка и живое обновление карточек-картинок.
 * Обычные сообщения и лички (business) — загружаем JPEG; инлайн-сообщения — по ссылке /card/<hash>.jpg
 * (Telegram не даёт загружать новый файл в инлайн-сообщение) или по уже известному file_id.
 * Кэш: картинка и file_id по хэшу состояния — одинаковое состояние не рисуется и не грузится дважды.
 */
import { createHash } from 'node:crypto'
import { TgError, tg, tgSafe, tgUpload } from '../tg.ts'
import { state } from '../bot/core.ts'
import { avatarKey, avatarOf } from './avatars.ts'
import type { CardView, Person } from './render.ts'
import { canvasLib, renderCard } from './render.ts'

export type Where = { inlineMessageId?: string; connectionId?: string; chatId?: number; messageId?: number }

const jpegs = new Map<string, { buf: Buffer; at: number }>()
const fileIds = new Map<string, string>()
const MAX_JPEGS = 150

function people(v: CardView): Person[] {
  if (v.kind === 'meet') return [...v.yes, ...v.late, ...v.no]
  if (v.kind === 'chip') return [v.payer, ...v.paid]
  if (v.kind === 'review') return [v.owner, ...(v.author ? [v.author] : [])]
  return [v.owner]
}

/** Подтянуть аватарки (не дольше 4 с, чтобы не тормозить кнопку) */
async function withPhotos(v: CardView): Promise<CardView> {
  const list = people(v)
  const timeout = new Promise((r) => setTimeout(r, 4000))
  await Promise.race([Promise.all(list.map(async (p) => (p.photo = (await avatarOf(p.id)) ?? undefined))), timeout])
  return v
}

export function hashOf(v: CardView): string {
  const plain = JSON.stringify(v, (k, val) => (k === 'photo' ? undefined : val))
  const av = people(v).map((p) => `${p.id}:${avatarKey(p.id)}`).join(',')
  return createHash('sha1').update(`v1|${plain}|${av}`).digest('hex').slice(0, 20)
}

/** Нарисовать (или взять из кэша). null — рисовать нечем, нужен текст */
export async function prepare(v: CardView): Promise<{ hash: string; buf: Buffer } | null> {
  if (!(await canvasLib())) return null
  await withPhotos(v)
  const hash = hashOf(v)
  const hit = jpegs.get(hash)
  if (hit) return { hash, buf: hit.buf }
  const buf = await renderCard(v)
  if (!buf) return null
  jpegs.set(hash, { buf, at: Date.now() })
  while (jpegs.size > MAX_JPEGS) jpegs.delete(jpegs.keys().next().value as string)
  return { hash, buf }
}

/** Для http: отдать картинку по хэшу */
export function cardJpeg(hash: string): Buffer | null {
  return jpegs.get(hash)?.buf ?? null
}

export function cardUrl(hash: string): string {
  if (!state.webappUrl) return ''
  return `${state.webappUrl.replace(/\/$/, '')}/card/${hash}.jpg`
}

export async function photoAvailable(): Promise<boolean> {
  return !!(await canvasLib())
}

function rememberFileId(hash: string, msg: any) {
  const sizes: any[] = msg?.photo ?? []
  const best = sizes[sizes.length - 1]
  if (best?.file_id) fileIds.set(hash, best.file_id)
  while (fileIds.size > 500) fileIds.delete(fileIds.keys().next().value as string)
}

/** Отправить карточку картинкой в чат (или в личку от имени владельца). null — не вышло */
export async function sendPhotoCard(
  to: { chatId: number; connectionId?: string },
  v: CardView,
  caption: string,
  markup: unknown,
): Promise<any | null> {
  const img = await prepare(v)
  if (!img) return null
  const base = {
    business_connection_id: to.connectionId,
    chat_id: to.chatId,
    caption,
    parse_mode: 'HTML',
    reply_markup: markup,
  }
  try {
    const known = fileIds.get(img.hash)
    const msg: any = known
      ? await tg('sendPhoto', { ...base, photo: known })
      : await tgUpload('sendPhoto', base, { field: 'photo', data: img.buf, filename: 'reshaps.jpg', type: 'image/jpeg' })
    rememberFileId(img.hash, msg)
    return msg
  } catch (err) {
    console.warn('[cards] sendPhoto:', (err as Error).message)
    return null
  }
}

/** Обновить картинку на месте. true — получилось (или уже такая же) */
export async function editPhotoCard(where: Where, v: CardView, caption: string, markup: unknown): Promise<boolean> {
  const img = await prepare(v)
  if (!img) return false
  const target = where.inlineMessageId
    ? { inline_message_id: where.inlineMessageId }
    : { business_connection_id: where.connectionId, chat_id: where.chatId, message_id: where.messageId }
  const known = fileIds.get(img.hash)
  const media = (src: string) => ({ type: 'photo', media: src, caption, parse_mode: 'HTML' })
  try {
    if (known) await tg('editMessageMedia', { ...target, media: media(known), reply_markup: markup })
    else if (where.inlineMessageId) {
      const url = cardUrl(img.hash)
      if (!url) return false
      await tg('editMessageMedia', { ...target, media: media(url), reply_markup: markup })
    } else {
      const msg: any = await tgUpload(
        'editMessageMedia',
        { ...target, media: media('attach://card'), reply_markup: markup },
        { field: 'card', data: img.buf, filename: 'reshaps.jpg', type: 'image/jpeg' },
      )
      if (msg && typeof msg === 'object') rememberFileId(img.hash, msg)
    }
  } catch (err) {
    if (!(err instanceof TgError && /not modified/i.test(err.message))) {
      console.warn('[cards] editMessageMedia:', (err as Error).message)
      return false
    }
  }
  // Telegram может снять клавиатуру при замене картинки (так было у инлайн-карточек в личке) —
  // поэтому после каждой правки отдельно досылаем полную клавиатуру
  await resendMarkup(target, markup, where.inlineMessageId ? 'inline' : where.connectionId ? 'business' : 'chat')
  return true
}

export async function resendMarkup(target: Record<string, unknown>, markup: any, kind: string) {
  if (!countButtons(markup)) return
  try {
    await tg('editMessageReplyMarkup', { ...target, reply_markup: markup })
    console.log(`[cards] ${kind} edit: markup re-sent ok buttons=${countButtons(markup)}`)
  } catch (err) {
    if (err instanceof TgError && /not modified/i.test(err.message)) console.log(`[cards] ${kind} edit: markup kept buttons=${countButtons(markup)}`)
    else console.warn(`[cards] ${kind} edit: markup re-send failed:`, (err as Error).message)
  }
}

/** Склеиваем частые нажатия: одна правка на карточку раз в ~0.7 с */
const timers = new Map<string, ReturnType<typeof setTimeout>>()
export function debounce(key: string, fn: () => Promise<unknown>, ms = 700) {
  const t = timers.get(key)
  if (t) clearTimeout(t)
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key)
      fn().catch((err) => console.warn('[cards] edit:', (err as Error).message))
    }, ms),
  )
}

const countButtons = (m: any): number => (m?.inline_keyboard ?? []).reduce((a: number, r: any[]) => a + r.length, 0)

/** Проверяем, что кнопки дошли; если нет — досылаем через editMessageReplyMarkup (до 2 попыток) и пишем в лог */
export async function ensureButtons(kind: string, target: Record<string, unknown>, sent: any, markup: any) {
  const want = countButtons(markup)
  const got = countButtons(sent?.reply_markup)
  console.log(`[business] ${kind} card buttons sent=${want} returned=${got}`)
  if (!want || got) return
  for (let i = 0; i < 2; i++) {
    await new Promise((r) => setTimeout(r, 600 * (i + 1)))
    const ok = await tgSafe('editMessageReplyMarkup', { ...target, reply_markup: markup })
    console.log(`[business] ${kind} markup re-sent #${i + 1}: ${ok ? 'ok' : 'failed'}`)
    if (ok) return
  }
}


/** Превью-картинка над текстом: так инлайн-карточка остаётся текстовым сообщением, и кнопки видят все */
export function previewOptions(hash: string) {
  return { url: cardUrl(hash), prefer_large_media: true, show_above_text: true }
}

/** Отправить карточку текстом с большой картинкой-превью сверху (для личек: кнопки видят обе стороны) */
export async function sendPreviewCard(to: { chatId: number; connectionId?: string }, v: CardView, text: string, markup: any): Promise<any | null> {
  if (!state.webappUrl) return null
  const img = await prepare(v)
  if (!img) return null
  try {
    return await tg('sendMessage', { business_connection_id: to.connectionId, chat_id: to.chatId, text, parse_mode: 'HTML', link_preview_options: previewOptions(img.hash), reply_markup: markup })
  } catch (err) {
    console.warn('[cards] send preview:', (err as Error).message)
    return null
  }
}

/** Правка карточки «текст + картинка-превью»: текст, новая картинка и полная клавиатура одним вызовом */
export async function editPreviewCard(where: Where | string, v: CardView, text: string, markup: any): Promise<boolean> {
  const w: Where = typeof where === 'string' ? { inlineMessageId: where } : where
  const img = await prepare(v)
  const target = w.inlineMessageId ? { inline_message_id: w.inlineMessageId } : { business_connection_id: w.connectionId, chat_id: w.chatId, message_id: w.messageId }
  const params: Record<string, unknown> = { ...target, text, parse_mode: 'HTML', reply_markup: markup }
  params.link_preview_options = img && state.webappUrl ? previewOptions(img.hash) : { is_disabled: true }
  const kind = w.inlineMessageId ? 'inline' : 'business'
  try {
    await tg('editMessageText', params)
    console.log(`[cards] ${kind} preview edit ok buttons=${countButtons(markup)}`)
  } catch (err) {
    if (!(err instanceof TgError && /not modified/i.test(err.message))) {
      console.warn(`[cards] ${kind} preview edit:`, (err as Error).message)
      return false
    }
  }
  return true
}
