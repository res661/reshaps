/** Апдейты бота: приглашение inv_, живая геолокация, оплата щита Stars. Токены не логируем. */

import { state } from '../bot/core.ts'
import { getOwner } from '../db.ts'
import { tg, tgSafe } from '../tg.ts'
import { acceptInvite, ensureUser, fulfillShield, notifyHooks, setLocOptIn, updateLocation } from './logic.ts'
import { pulse } from './store.ts'

const TEST = () => process.env.RESHAPS_PULSE_TEST === '1'

export function installPulseNotify() {
  notifyHooks.send = async (userId, text, webApp) => {
    if (TEST()) return
    const url = state.webappUrl
    await tgSafe('sendMessage', {
      chat_id: userId,
      text,
      reply_markup: webApp && url ? { inline_keyboard: [[{ text: 'Открыть Пульс', web_app: { url } }]] } : undefined,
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
  const pre = u.pre_checkout_query as { id: string; from: { id: number }; invoice_payload: string } | undefined
  if (pre) {
    const pay = pulse.payments.find((p) => p.payload === pre.invoice_payload)
    const ok = Boolean(pay && pay.status === 'created' && pay.userId === pre.from.id)
    if (!TEST()) await tgSafe('answerPreCheckoutQuery', { pre_checkout_query_id: pre.id, ok, error_message: ok ? undefined : 'Счёт уже недействителен' })
    return true
  }

  const msg = (u.message ?? u.edited_message) as
    | {
        chat?: { id: number; type: string }
        from?: { id: number; first_name?: string; last_name?: string; username?: string }
        text?: string
        location?: { latitude: number; longitude: number; horizontal_accuracy?: number; heading?: number; live_period?: number }
        successful_payment?: { invoice_payload: string; telegram_payment_charge_id?: string; currency?: string; total_amount?: number }
      }
    | undefined
  if (!msg || msg.chat?.type !== 'private') return false

  if (msg.successful_payment) {
    try {
      await fulfillShield(msg.successful_payment.invoice_payload)
    } catch (e) {
      console.warn('[pulse] payment', (e as Error).message)
    }
    return true
  }

  if (msg.location) {
    const owner = ownerFromMsg(msg.from)
    if (!owner) return true
    ensureUser(owner)
    setLocOptIn(owner.id, true)
    updateLocation(owner.id, {
      lat: msg.location.latitude,
      lon: msg.location.longitude,
      acc: msg.location.horizontal_accuracy,
      live: Boolean(msg.location.live_period),
      source: 'live',
    })
    if (u.message && !u.edited_message && !TEST()) {
      await tgSafe('sendMessage', {
        chat_id: msg.chat.id,
        text: msg.location.live_period
          ? '📡 Живая геолокация включена для радара Пульса. В любой момент можно выключить «режим призрака» в приложении — точка сразу сотрётся. Историю мы не храним.'
          : '📍 Точка принята. Для фона пришли живую геолокацию (локация → трансляция). Режим призрака выключает радар.',
      })
    }
    return true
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
        const okText = r.ok
          ? `✨ Теперь вы с ${r.friend?.name ?? 'другом'} в круге Пульса.`
          : 'Не получилось принять приглашение. Попроси новую ссылку.'
        await tgSafe('sendMessage', {
          chat_id: msg.chat.id,
          text: okText,
          reply_markup: url ? { inline_keyboard: [[{ text: 'Открыть Пульс', web_app: { url } }]] } : undefined,
        })
      }
      return true
    }
  }

  return false
}
