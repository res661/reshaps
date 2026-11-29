/**
 * Отправка сообщением «via @бот» (картинка + кнопка), а не голой ссылкой от имени пользователя:
 * 1) WebApp.shareMessage(prepared) — окно выбора чата (Bot API 8.0);
 * 2) иначе инлайн-режим: switchInlineQuery('<query>') — та же карточка;
 * 3) вне Telegram — t.me/share/url со ссылкой.
 */
import { getTelegram, isTelegramEnv } from './telegram.ts'

export type ViaBot = { prepared: string | null; query: string; link: string; text: string }
export type ViaBotResult = 'sent' | 'cancel' | 'inline' | 'link'

export async function shareViaBot(r: ViaBot): Promise<ViaBotResult> {
  const tg = getTelegram()
  if (tg && isTelegramEnv()) {
    if (r.prepared && tg.shareMessage && (tg.isVersionAtLeast?.('8.0') ?? false)) {
      const sent = await new Promise<boolean | null>((resolve) => {
        try {
          tg.shareMessage!(r.prepared!, (ok) => resolve(Boolean(ok)))
        } catch {
          resolve(null)
        }
      })
      if (sent !== null) return sent ? 'sent' : 'cancel'
    }
    if (tg.switchInlineQuery && r.query) {
      try {
        tg.switchInlineQuery(r.query, ['users', 'groups'])
        return 'inline'
      } catch {
        /* старый клиент */
      }
    }
  }
  const url = `https://t.me/share/url?url=${encodeURIComponent(r.link)}&text=${encodeURIComponent(r.text)}`
  if (tg?.openTelegramLink && isTelegramEnv()) tg.openTelegramLink(url)
  else window.open(url, '_blank')
  return 'link'
}
