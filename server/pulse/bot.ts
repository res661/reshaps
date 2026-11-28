/** Апдейты бота: приглашение inv_, инлайн-карточка, стабилизатор Stars. Токены не логируем. */

import { state } from '../bot/core.ts'
import { getOwner } from '../db.ts'
import { tg, tgSafe } from '../tg.ts'
import { acceptInvite, ensureUser, fulfillShield, inviteLink, notifyHooks } from './logic.ts'
import { pulse } from './store.ts'

const TEST = () => process.env.RESHAPS_PULSE_TEST === '1' || process.env.RESHAPS_ETHER_TEST === '1'

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function installPulseNotify() {
  notifyHooks.send = async (userId, text, webApp) => {
    if (TEST()) return
    const url = state.webappUrl
    await tgSafe('sendMessage', {
      chat_id: userId,
      text,
      reply_markup: webApp && url ? { inline_keyboard: [[{ text: 'Открыть Reshaps', web_app: { url } }]] } : undefined,
    })
  }
  notifyHooks.invoice = async (userId, payload, title, description, stars) => {
    if (TEST()) return 'https://t.me/$test-invoice'
    const url = await tg<string>('createInvoiceLink', {
      title,
      description,
      payload,
      currency: 'XTR',
      prices: [{ label: title, amount: stars }],
    })
    void userId
    return url
  }
}

function ownerFromMsg(from: { id: number; first_name?: string; last_name?: string; username?: string } | undefined) {
  if (!from) return null
  const name = [from.first_name, from.last_name].filter(Boolean).join(' ')
  return getOwner(from.id, name || 'Друг', from.username)
}

export async function handlePulseUpdate(u: Record<string, unknown>): Promise<boolean> {
  const inline = u.inline_query as { id: string; from?: { id: number; first_name?: string; last_name?: string; username?: string }; query?: string } | undefined
  if (inline) {
    const owner = ownerFromMsg(inline.from)
    if (owner) {
      ensureUser(owner)
      const bot = state.botUsername || 'reshapsbot'
      const link = inviteLink(owner.id, bot, false)
      const name = owner.name || 'Друг'
      if (!TEST()) {
        await tgSafe('answerInlineQuery', {
          inline_query_id: inline.id,
          cache_time: 30,
          is_personal: true,
          results: [
            {
              type: 'article',
              id: 'invite',
              title: 'Пригласить в орбиту',
              description: `${name} зовёт в Reshaps — Рестайм`,
              input_message_content: {
                message_text: `✦ ${name} зовёт тебя в Reshaps.\nКороткие посты в Рестайме — они появляются и исчезают.\n\n${link}`,
              },
              reply_markup: { inline_keyboard: [[{ text: 'Открыть приглашение', url: link }]] },
            },
          ],
        })
      }
    } else if (!TEST()) {
      await tgSafe('answerInlineQuery', { inline_query_id: inline.id, results: [], cache_time: 0 })
    }
    return true
  }

  const pre = u.pre_checkout_query as { id: string; from: { id: number }; invoice_payload: string } | undefined
  if (pre) {
    const payload = pre.invoice_payload
    if (payload.startsWith('orbit_stab:') || payload.startsWith('pulse_shield:')) {
      const pay = pulse.payments.find((p) => p.payload === payload)
      const ok = Boolean(pay && pay.status === 'created' && pay.userId === pre.from.id)
      if (!TEST()) await tgSafe('answerPreCheckoutQuery', { pre_checkout_query_id: pre.id, ok, error_message: ok ? undefined : 'Счёт уже недействителен' })
      return true
    }
    return false
  }

  const msg = (u.message ?? u.edited_message) as
    | {
        chat?: { id: number; type: string }
        from?: { id: number; first_name?: string; last_name?: string; username?: string }
        text?: string
        successful_payment?: { invoice_payload: string }
      }
    | undefined
  if (!msg || msg.chat?.type !== 'private') return false

  if (msg.successful_payment) {
    const payload = msg.successful_payment.invoice_payload
    if (payload.startsWith('orbit_stab:') || payload.startsWith('pulse_shield:')) {
      try {
        await fulfillShield(payload)
      } catch (e) {
        console.warn('[pulse] payment', (e as Error).message)
      }
      return true
    }
    return false
  }

  const text = String(msg.text ?? '')
  const start = text.match(/^\/start(?:@\w+)?(?:\s+(.+))?$/i)
  if (start) {
    const owner = ownerFromMsg(msg.from)
    if (!owner) return false
    ensureUser(owner)
    const payload = (start[1] ?? '').trim()
    if (payload.startsWith('inv_')) {
      const r = acceptInvite(owner, payload)
      if (!TEST()) {
        const url = state.webappUrl
        const who = r.friend?.name ?? 'другом'
        const okText = r.ok
          ? `✦ Теперь вы с <b>${esc(who)}</b> друзья в Reshaps.\n\nОткрой приложение, чтобы запустить миссии дня и открыть Рестайм — короткие посты, которые появляются и исчезают.`
          : 'Не получилось принять приглашение. Попроси друга прислать новую ссылку.'
        await tgSafe('sendMessage', {
          chat_id: msg.chat.id,
          text: okText,
          parse_mode: 'HTML',
          reply_markup: url ? { inline_keyboard: [[{ text: 'Открыть Reshaps', web_app: { url } }]] } : undefined,
        })
      }
      return true
    }
  }

  return false
}
