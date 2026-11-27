/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Если у собеседника тоже подключён Reshaps как бизнес-бот, Telegram прячет у него кнопки
 * наших сообщений. Тогда вместо кнопок дописываем в текст ссылки t.me/<бот>?start=… —
 * они работают всегда. Ссылка cb_<data> выполняет то же действие, что и кнопка.
 */
import { db } from '../db.ts'
import { esc, setOutgoingHook } from '../tg.ts'
import { state } from './core.ts'

export function recipientHasReshaps(chatId: unknown): boolean {
  const id = Number(chatId)
  return id > 0 && Object.values(db.connections).includes(id)
}

export function startLink(param: string) {
  return `https://t.me/${state.botUsername}?start=${param}`
}

/** callback_data → параметр /start (до 64 символов, только A-Z a-z 0-9 _ -) */
export function encodeCb(data: string): string | null {
  const p = `cb_${Buffer.from(data).toString('base64url')}`
  return p.length <= 64 ? p : null
}

export function decodeCb(param: string): string | null {
  try {
    const s = Buffer.from(param, 'base64url').toString('utf8')
    return /^[a-z]{1,3}:[\w:.-]{1,60}$/i.test(s) ? s : null
  } catch {
    return null
  }
}

/** Кнопки → строки ссылок */
export function markupToLinks(markup: any): { html: string; n: number } {
  let n = 0
  const lines = (markup?.inline_keyboard ?? [])
    .map((row: any[]) =>
      row
        .map((b) => {
          const href = b.url ?? (b.callback_data ? (encodeCb(b.callback_data) ? startLink(encodeCb(b.callback_data)!) : null) : null)
          if (!href) return ''
          n++
          return `<a href="${esc(href)}">${esc(b.text)}</a>`
        })
        .filter(Boolean)
        .join('  ·  '),
    )
    .filter(Boolean)
  return { html: lines.join('\n'), n }
}

const METHODS = new Set(['sendMessage', 'editMessageText', 'editMessageReplyMarkup'])

export function fallbackHook(method: string, params: Record<string, any>): Record<string, any> {
  if (!METHODS.has(method) || !params.business_connection_id || !recipientHasReshaps(params.chat_id)) return params
  const mk = params.reply_markup
  if (!mk?.inline_keyboard?.flat().length) return params
  if (method === 'editMessageReplyMarkup') return { ...params, reply_markup: { inline_keyboard: [] } }
  const { html, n } = markupToLinks(mk)
  const text = params.parse_mode === 'HTML' ? String(params.text ?? '') : esc(String(params.text ?? ''))
  console.log(`[fallback] ${method}: у собеседника тоже Reshaps → ссылки вместо кнопок links=${n}`)
  const out: Record<string, any> = { ...params, text: html ? `${text}\n\n${html}` : text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } }
  if (method === 'sendMessage') delete out.reply_markup
  else out.reply_markup = { inline_keyboard: [] }
  return out
}

export function installFallback() {
  setOutgoingHook(fallbackHook)
}
