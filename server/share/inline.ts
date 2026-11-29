/**
 * Отправка «via @бот»: подготовленные инлайн-сообщения (savePreparedInlineMessage → WebApp.shareMessage)
 * и ответы на инлайн-запросы. Такое сообщение приходит с кнопкой и картинкой и открывается даже у человека не из контактов
 * (обычная ссылка от незнакомца в Telegram не кликается).
 */
import { canvasLib } from '../cards/render.ts'
import { tg } from '../tg.ts'

const TEST = () => process.env.RESHAPS_FLAME_TEST === '1' || process.env.RESHAPS_PULSE_TEST === '1' || process.env.RESHAPS_ETHER_TEST === '1'

export type InlineButton = { text: string; url: string }

/** Инлайн-фото Telegram принимает только в JPEG */
export async function toJpeg(png: Buffer | null, quality = 88): Promise<Buffer | null> {
  if (!png) return null
  const lib = await canvasLib()
  if (!lib) return null
  try {
    const img = await lib.loadImage(png)
    const cv = lib.createCanvas(img.width, img.height)
    const c = cv.getContext('2d')
    c.fillStyle = '#111'
    c.fillRect(0, 0, img.width, img.height)
    c.drawImage(img, 0, 0)
    return (await cv.encode('jpeg', quality)) as Buffer
  } catch {
    return null
  }
}

export function photoResult(id: string, photoUrl: string, size: { w: number; h: number }, caption: string, button: InlineButton, title = '') {
  return {
    type: 'photo',
    id: id.slice(0, 64),
    photo_url: photoUrl,
    thumbnail_url: photoUrl,
    photo_width: size.w,
    photo_height: size.h,
    title: title || undefined,
    caption,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[button]] },
  }
}

export function articleResult(id: string, title: string, text: string, button: InlineButton, description = '') {
  return {
    type: 'article',
    id: id.slice(0, 64),
    title,
    description: description || undefined,
    input_message_content: { message_text: text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } },
    reply_markup: { inline_keyboard: [[button]] },
  }
}

/** id подготовленного сообщения для WebApp.shareMessage или null (старый клиент/ошибка — фронт уйдёт в инлайн-режим) */
export async function savePrepared(userId: number, result: Record<string, unknown>): Promise<string | null> {
  if (TEST()) return null
  try {
    const r = await tg<{ id: string }>('savePreparedInlineMessage', {
      user_id: userId,
      result,
      allow_user_chats: true,
      allow_bot_chats: false,
      allow_group_chats: true,
      allow_channel_chats: false,
    })
    return r?.id ?? null
  } catch (e) {
    console.warn('[share] prepare:', (e as Error).message)
    return null
  }
}

export async function answerInline(queryId: string, results: unknown[]) {
  if (TEST()) return
  try {
    await tg('answerInlineQuery', { inline_query_id: queryId, results, cache_time: 0, is_personal: true })
  } catch (e) {
    console.warn('[share] inline:', (e as Error).message)
  }
}

export const escHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
