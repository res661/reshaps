/** Подключение канала к Рестайму и оплата звёзд за посты. Токены не логируем. */

import { state } from '../bot/core.ts'
import { tgSafe } from '../tg.ts'
import { channelsEnabled } from '../pulse/flag.ts'
import { etherHooks, fulfillTip, onBotAddedToChannel, onBotRemovedFromChannel, tipByPayload, rememberPick } from './logic.ts'
import { ether } from './store.ts'
import { saveTelegramToEther } from './media.ts'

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
  if (pre && (pre.invoice_payload.startsWith('ether_tip:') || pre.invoice_payload.startsWith('ether_react:') || pre.invoice_payload.startsWith('ether_burn:') || pre.invoice_payload.startsWith('ether_credit:'))) {
    const tip = tipByPayload(pre.invoice_payload)
    const ok = Boolean(tip && tip.status === 'created' && tip.userId === pre.from.id)
    if (!TEST()) await tgSafe('answerPreCheckoutQuery', { pre_checkout_query_id: pre.id, ok, error_message: ok ? undefined : 'Счёт уже недействителен' })
    return true
  }

  const msg = (u.message ?? u.edited_message) as { chat?: { type: string }; successful_payment?: { invoice_payload: string } } | undefined
  if (msg?.successful_payment && (msg.successful_payment.invoice_payload.startsWith('ether_tip:') || msg.successful_payment.invoice_payload.startsWith('ether_react:') || msg.successful_payment.invoice_payload.startsWith('ether_burn:') || msg.successful_payment.invoice_payload.startsWith('ether_credit:'))) {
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

  const channelPost = u.channel_post as
    | {
        message_id: number
        date: number
        chat?: { id: number; type: string; username?: string }
        text?: string
        caption?: string
        photo?: Array<{ file_id: string; width: number }>
      }
    | undefined
  if (channelPost?.chat?.type === 'channel') {
    const ch = ether.channels[String(channelPost.chat.id)]
    if (!ch) return false
    const text = (channelPost.text || channelPost.caption || '').trim()
    const fileId = largestPhoto(channelPost.photo)
    const photo = fileId ? await saveTelegramToEther(fileId, `ch_${ch.id}_${channelPost.message_id}`) : undefined
    if (!text && !photo) return true
    rememberPick({
      id: `cp:${ch.id}:${channelPost.message_id}`,
      channelId: ch.id,
      userId: ch.ownerId,
      messageId: channelPost.message_id,
      kind: photo ? 'photo' : 'text',
      text,
      photo,
      date: channelPost.date * 1000,
      source: 'channel_post',
      link: ch.username ? `https://t.me/${ch.username}/${channelPost.message_id}` : undefined,
    })
    return true
  }

  const priv = u.message as
    | {
        chat?: { type: string; id: number }
        from?: { id: number }
        message_id: number
        date: number
        text?: string
        caption?: string
        photo?: Array<{ file_id: string; width: number }>
        forward_origin?: { chat?: { id: number; type?: string; username?: string }; message_id?: number; date?: number }
        forward_from_chat?: { id: number; type?: string; username?: string }
        forward_from_message_id?: number
        forward_date?: number
        successful_payment?: unknown
      }
    | undefined
  if (priv?.chat?.type === 'private' && !priv.successful_payment && (priv.forward_origin || priv.forward_from_chat || priv.forward_date)) {
    const uid = priv.from?.id ?? priv.chat.id
    const fromChat = priv.forward_origin?.chat ?? priv.forward_from_chat
    const fromId = fromChat?.id
    const owned = Object.values(ether.channels).filter((c) => c.ownerId === uid)
    const ch = fromId ? owned.find((c) => c.id === fromId) : owned.length === 1 ? owned[0] : undefined
    if (!ch) return false
    const text = (priv.text || priv.caption || '').trim()
    const fileId = largestPhoto(priv.photo)
    const photo = fileId ? await saveTelegramToEther(fileId, `fwd_${uid}_${priv.message_id}`) : undefined
    if (!text && !photo) return true
    const mid = priv.forward_origin?.message_id ?? priv.forward_from_message_id
    rememberPick({
      id: `fwd:${uid}:${priv.message_id}`,
      channelId: ch.id,
      userId: uid,
      messageId: mid,
      kind: photo ? 'photo' : 'text',
      text,
      photo,
      date: (priv.forward_origin?.date ?? priv.forward_date ?? priv.date) * 1000,
      source: 'forward',
      link: ch.username && mid ? `https://t.me/${ch.username}/${mid}` : undefined,
    })
    if (!TEST() && uid) {
      const url = state.webappUrl
      await tgSafe('sendMessage', {
        chat_id: uid,
        text: 'Сохранил пост канала. Открой Рестайм → «От канала» и выбери его.',
        reply_markup: url ? { inline_keyboard: [[{ text: 'Открыть Рестайм', web_app: { url } }]] } : undefined,
      })
    }
    return true
  }

  return false
}

function largestPhoto(photos?: Array<{ file_id: string; width: number }>) {
  if (!photos?.length) return undefined
  return [...photos].sort((a, b) => b.width - a.width)[0]?.file_id
}
