/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Отладка «видит ли собеседник кнопки». .тестк в личке (только владелец) шлёт варианты
 * от имени владельца и пишет в лог, что вернул Telegram. Нажатия/переходы тоже пишутся в лог
 * (только «владелец / не владелец», без id и текста).
 */
import { db } from '../db.ts'
import { tgSafe } from '../tg.ts'
import { state } from './core.ts'

const n = (m: any) => (m?.inline_keyboard ?? []).reduce((a: number, r: any[]) => a + r.length, 0)

const testers = new Set<number>()

export async function runTestK(owner: { id: number }, connectionId: string, chatId: number) {
  testers.add(owner.id)
  const conn = await tgSafe<any>('getBusinessConnection', { business_connection_id: connectionId })
  console.log(`[testk] connection enabled=${conn?.is_enabled} owner_match=${conn?.user?.id === owner.id} can_reply=${conn?.rights?.can_reply ?? conn?.can_reply}`)
  const start = (v: string) => `https://t.me/${state.botUsername}?start=tk_${v}`
  const variants: Array<[string, string, any]> = [
    ['A', 'Тест A: одна кнопка-ссылка', { inline_keyboard: [[{ text: 'A · ссылка', url: start('A') }]] }],
    ['B', 'Тест B: одна callback-кнопка', { inline_keyboard: [[{ text: 'B · нажми', callback_data: 'tk:B' }]] }],
    ['C', 'Тест C: ссылка + callback', { inline_keyboard: [[{ text: 'C · ссылка', url: start('C') }, { text: 'C · нажми', callback_data: 'tk:C' }]] }],
    ['D', 'Тест D: без кнопок, только ссылка в тексте', null],
    ['E', 'Тест E: кнопка добавлена правкой через 2 с', null],
  ]
  for (const [v, title, markup] of variants) {
    const text = `🧪 ${title}${v === 'D' ? `\n<a href="${start('D')}">D · ссылка в тексте</a>` : ''}\nВидишь кнопку? Нажми её 🙏`
    const sent = await tgSafe<any>('sendMessage', {
      business_connection_id: connectionId,
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...(markup ? { reply_markup: markup } : {}),
    })
    console.log(`[testk] ${v} sent=${sent ? 'ok' : 'failed'} buttons_sent=${n(markup)} returned=${n(sent?.reply_markup)} via_bot=${sent?.via_bot ? 'yes' : 'no'} sender_business_bot=${sent?.sender_business_bot ? 'yes' : 'no'} from_owner=${sent?.from?.id === owner.id}`)
    if (v === 'E' && sent) {
      await new Promise((r) => setTimeout(r, 2000))
      const mk = { inline_keyboard: [[{ text: 'E · ссылка', url: start('E') }, { text: 'E · нажми', callback_data: 'tk:E' }]] }
      const ed = await tgSafe<any>('editMessageReplyMarkup', { business_connection_id: connectionId, chat_id: chatId, message_id: sent.message_id, reply_markup: mk })
      console.log(`[testk] E edit=${ed ? 'ok' : 'failed'} returned=${n(ed?.reply_markup)}`)
    }
  }
}

/** Инлайн «@reshapsbot тестк» — тот же тест через инлайн-путь */
export function testKInline() {
  const start = `https://t.me/${state.botUsername}?start=tk_I`
  return [
    {
      type: 'article' as const,
      id: `tk_${Date.now().toString(36)}`,
      title: '🧪 Тест кнопок (инлайн)',
      description: 'Ссылка + callback',
      input_message_content: { message_text: '🧪 Тест I: инлайн через @бота, ссылка + callback\nВидишь кнопки? Нажми 🙏', link_preview_options: { is_disabled: true } },
      reply_markup: { inline_keyboard: [[{ text: 'I · ссылка', url: start }, { text: 'I · нажми', callback_data: 'tk:I' }]] },
    },
  ]
}

function who(userId: number) {
  return testers.has(userId) || Object.values(db.connections ?? {}).includes(userId) ? 'owner' : 'other'
}

export function onTestKTap(cq: any, v: string) {
  console.log(`[testk] TAP variant=${v} by=${who(cq.from.id)} inline=${cq.inline_message_id ? 'yes' : 'no'} business=${cq.message?.business_connection_id ? 'yes' : 'no'}`)
  return `Кнопка ${v} видна и работает ✅`
}

export function onTestKStart(userId: number, v: string) {
  console.log(`[testk] LINK variant=${v} by=${who(userId)}`)
  return `Ссылка ${v} работает ✅ Спасибо!`
}

export function testKMark(userId: number) {
  testers.add(userId)
}
