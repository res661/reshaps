import { state } from '../bot/core.ts'
import { tgSafe, esc } from '../tg.ts'
import { saveTelegramFile } from './media.ts'
import { addForward, getChat } from './store.ts'
import { kindOf, markBotRemoved, refreshChat, rememberPost, testMode } from './logic.ts'
import type { ForwardedPost, RecentPost } from './types.ts'

type TgUser = { id: number; first_name?: string; username?: string }
type TgChat = { id: number; type: string; title?: string; username?: string }
type TgPhoto = Array<{ file_id: string; width: number; height: number }>

type TgMessage = {
  message_id: number
  date: number
  chat: TgChat
  text?: string
  caption?: string
  photo?: TgPhoto
  views?: number
  forward_origin?: {
    type: string
    chat?: TgChat
    message_id?: number
    date?: number
  }
  forward_from_chat?: TgChat
  forward_from_message_id?: number
  forward_date?: number
  is_automatic_forward?: boolean
  from?: TgUser
}

type TgUpdate = {
  message?: TgMessage
  channel_post?: TgMessage
  my_chat_member?: {
    chat: TgChat
    from: TgUser
    date: number
    old_chat_member?: { status: string }
    new_chat_member?: { status: string; can_invite_users?: boolean }
  }
}

function textOf(m: TgMessage): string {
  return String(m.text ?? m.caption ?? '').slice(0, 800)
}

function titleOf(text: string): string | undefined {
  const first = text.split('\n')[0]?.trim()
  if (first && first.length <= 80 && text.includes('\n')) return first
  return undefined
}

function largestPhoto(photo?: TgPhoto): string | undefined {
  if (!photo?.length) return undefined
  return [...photo].sort((a, b) => a.width * a.height - b.width * b.height).at(-1)?.file_id
}

async function toRecent(m: TgMessage): Promise<RecentPost> {
  const fileId = largestPhoto(m.photo)
  const kind = fileId ? 'photo' : 'text'
  const text = textOf(m)
  const photo = fileId ? await saveTelegramFile(fileId, `post_${m.chat.id}_${m.message_id}`) : undefined
  return {
    messageId: m.message_id,
    kind,
    title: titleOf(text),
    text,
    photo,
    fileId,
    views: m.views ?? 0,
    date: m.date,
  }
}

async function toForward(uid: number, m: TgMessage): Promise<ForwardedPost> {
  const origin = m.forward_origin
  const fromChat = origin?.chat ?? m.forward_from_chat
  const fromId = fromChat?.id
  const fromMsg = origin?.message_id ?? m.forward_from_message_id
  const fileId = largestPhoto(m.photo)
  const text = textOf(m)
  const photo = fileId ? await saveTelegramFile(fileId, `fwd_${uid}_${m.message_id}`) : undefined
  return {
    id: `f_${uid}_${m.message_id}`,
    fromChatId: fromId,
    fromMessageId: fromMsg,
    kind: fileId ? 'photo' : 'text',
    title: titleOf(text),
    text,
    photo,
    views: 0,
    date: origin?.date ?? m.forward_date ?? m.date,
  }
}

function isForward(m: TgMessage): boolean {
  return Boolean(m.forward_origin || m.forward_from_chat || m.forward_date)
}

function appUrl(): string | undefined {
  return state.webappUrl || undefined
}

async function notifyAdder(userId: number, title: string) {
  if (testMode()) return
  const url = appUrl()
  await tgSafe('sendMessage', {
    chat_id: userId,
    text: `Вижу «${esc(title)}». Открой приложение → <b>Свой канал/чат</b>, выбери 1–2 поста (или перешли их сюда) и опубликуй в свайпе.`,
    parse_mode: 'HTML',
    reply_markup: url
      ? { inline_keyboard: [[{ text: 'Открыть Reshaps', web_app: { url } }]] }
      : undefined,
  })
}

export async function handleSwipeUpdate(u: TgUpdate): Promise<boolean> {
  const mem = u.my_chat_member
  if (mem) {
    const kind = kindOf(mem.chat.type)
    if (!kind) return true
    const status = mem.new_chat_member?.status ?? ''
    if (status === 'administrator' || status === 'creator') {
      const chat = await refreshChat(mem.chat.id, mem.from?.id)
      if (chat && mem.from?.id) await notifyAdder(mem.from.id, chat.title)
    } else if (status === 'left' || status === 'kicked' || status === 'member' || status === 'restricted') {
      markBotRemoved(mem.chat.id)
    }
    return true
  }

  const post = u.channel_post
  if (post && post.chat.type === 'channel') {
    // не сохраняем историю канала — только свежий буфер после добавления бота
    if (!getChat(post.chat.id)) await refreshChat(post.chat.id)
    const recent = await toRecent(post)
    rememberPost(post.chat.id, recent)
    return true
  }

  const msg = u.message
  if (!msg || msg.chat.type !== 'private') return false
  if (!isForward(msg)) return false
  if (!msg.from && !msg.chat.id) return true
  const uid = msg.from?.id ?? msg.chat.id
  const fwd = await toForward(uid, msg)
  addForward(uid, fwd)
  const url = appUrl()
  const preview = (fwd.title || fwd.text || (fwd.kind === 'photo' ? 'фото' : 'пост')).slice(0, 80)
  await tgSafe('sendMessage', {
    chat_id: uid,
    text: `Сохранил пост «${esc(preview)}». Открой приложение → <b>Свой канал/чат</b> и отметь его в карточке.`,
    parse_mode: 'HTML',
    reply_markup: url
      ? { inline_keyboard: [[{ text: 'Выбрать в приложении', web_app: { url } }]] }
      : undefined,
  })
  return true
}
