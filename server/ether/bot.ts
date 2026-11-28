/** Подключение канала к Рестайму и оплата звёзд за посты. Токены не логируем. */

import { state } from '../bot/core.ts'
import { tgSafe } from '../tg.ts'
import { channelsEnabled } from '../pulse/flag.ts'
import { etherHooks, fulfillTip, onBotAddedToChannel, onBotRemovedFromChannel, tipByPayload } from './logic.ts'

const TEST = () => process.env.RESHAPS_PULSE_TEST === '1' || process.env.RESHAPS_ETHER_TEST === '1'

export function installEtherHooks() {
  etherHooks.getChat = async (id) => {
    if (TEST()) return null
    const chat = await tgSafe<{ id: number; title?: string; username?: string }>('getChat', { chat_id: id })
    if (!chat) return null
    return { id: chat.id, title: chat.title || 'Канал', username: chat.username }
  }
  etherHooks.getChatMember = async (chatId, userId) => {
    if (TEST()) return { status: 'administrator' }
    const mem = await tgSafe<{ status: string }>('getChatMember', { chat_id: chatId, user_id: userId })
    return mem ? { status: mem.status } : null
  }
}

export async function handleEtherUpdate(u: Record<string, unknown>): Promise<boolean> {
  const pre = u.pre_checkout_query as { id: string; from: { id: number }; invoice_payload: string } | undefined
  if (pre && (pre.invoice_payload.startsWith('ether_tip:') || pre.invoice_payload.startsWith('ether_react:'))) {
    const tip = tipByPayload(pre.invoice_payload)
    const ok = Boolean(tip && tip.status === 'created' && tip.userId === pre.from.id)
    if (!TEST()) await tgSafe('answerPreCheckoutQuery', { pre_checkout_query_id: pre.id, ok, error_message: ok ? undefined : 'Счёт уже недействителен' })
    return true
  }

  const msg = (u.message ?? u.edited_message) as { chat?: { type: string }; successful_payment?: { invoice_payload: string } } | undefined
  if (msg?.successful_payment && (msg.successful_payment.invoice_payload.startsWith('ether_tip:') || msg.successful_payment.invoice_payload.startsWith('ether_react:'))) {
    try {
      fulfillTip(msg.successful_payment.invoice_payload)
    } catch (e) {
      console.warn('[ether] payment', (e as Error).message)
    }
    return true
  }

  const mem = u.my_chat_member as
    | {
        chat?: { id: number; type: string; title?: string; username?: string }
        from?: { id: number }
        new_chat_member?: { status: string }
      }
    | undefined
  if (mem?.chat) {
    if (mem.chat.type !== 'channel') return false
    const status = mem.new_chat_member?.status ?? ''
    if (status === 'administrator' || status === 'creator') {
      const ch = mem.from?.id ? await onBotAddedToChannel(mem.chat, mem.from.id) : null
      if (ch && !TEST() && mem.from?.id) {
        const url = state.webappUrl
        await tgSafe('sendMessage', {
          chat_id: mem.from.id,
          text: `✦ Канал «${ch.title}» подключён к Рестайму. Можно опубликовать один живой пост — он исчезнет, когда кончится выбранное время.`,
          reply_markup: url ? { inline_keyboard: [[{ text: 'Открыть Рестайм', web_app: { url } }]] } : undefined,
        })
      }
    } else if (status === 'left' || status === 'kicked' || status === 'member' || status === 'restricted') {
      onBotRemovedFromChannel(mem.chat.id)
    }
    // если свайп включён, swipe-обработчик тоже может отреагировать — это другой продукт
    void channelsEnabled
    return true
  }

  return false
}
