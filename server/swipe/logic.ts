import { tg, tgSafe } from '../tg.ts'
import { mediaUrl, saveTelegramFile } from './media.ts'
import { getChat, putChat, swipe } from './store.ts'
import { TOPICS, type ChatKind, type FeaturedPost, type Listing, type RecentPost, type SwipeChat, type Topic } from './types.ts'

export const testMode = () => process.env.RESHAPS_SWIPE_TEST === '1'

export function colorsFor(id: number): [string, string] {
  const palettes: Array<[string, string]> = [
    ['#6a8dff', '#3a4fd8'],
    ['#ffb347', '#e0662a'],
    ['#5ed1a5', '#1f8f74'],
    ['#b678ff', '#6b36d9'],
    ['#ff7a7a', '#d63b3b'],
    ['#4fc3f7', '#1e88e5'],
    ['#f6c768', '#d9952a'],
  ]
  return palettes[Math.abs(id) % palettes.length]
}

export function vibeFor(n: number): string {
  if (n < 50) return 'Узкий круг'
  if (n < 500) return 'Небольшое сообщество'
  if (n < 5000) return 'Живое сообщество'
  return 'Большое сообщество'
}

export function isTopic(v: unknown): v is Topic {
  return typeof v === 'string' && (TOPICS as readonly string[]).includes(v)
}

type TgChat = {
  id: number
  type: string
  title?: string
  username?: string
  description?: string
  invite_link?: string
  photo?: { big_file_id?: string; small_file_id?: string }
}

type TgMember = {
  status: string
  can_invite_users?: boolean
  can_promote_members?: boolean
}

export function kindOf(type: string): ChatKind | null {
  if (type === 'channel') return 'channel'
  if (type === 'group' || type === 'supergroup') return 'group'
  return null
}

export function isAdminStatus(status: string): boolean {
  return status === 'administrator' || status === 'creator'
}

async function fetchChat(chatId: number): Promise<TgChat | null> {
  if (testMode()) {
    const c = getChat(chatId)
    if (!c) return null
    return { id: c.id, type: c.kind, title: c.title, username: c.username, description: c.description, invite_link: c.inviteLink }
  }
  return tgSafe<TgChat>('getChat', { chat_id: chatId })
}

async function fetchCount(chatId: number): Promise<number> {
  if (testMode()) return getChat(chatId)?.memberCount ?? 0
  const n = await tgSafe<number>('getChatMemberCount', { chat_id: chatId })
  return typeof n === 'number' ? n : 0
}

async function fetchMember(chatId: number, userId: number): Promise<TgMember | null> {
  if (testMode()) {
    const c = getChat(chatId)
    if (!c) return null
    if (userId === 0) return { status: c.botAdmin ? 'administrator' : 'left', can_invite_users: c.botCanInvite }
    // в тесте считаем админом того, кто добавил, или любого с id > 0 если чат есть
    return { status: c.addedBy === userId || c.listing?.publishedBy === userId ? 'administrator' : 'member' }
  }
  return tgSafe<TgMember>('getChatMember', { chat_id: chatId, user_id: userId })
}

export async function userIsAdmin(chatId: number, userId: number): Promise<boolean> {
  const m = await fetchMember(chatId, userId)
  return Boolean(m && isAdminStatus(m.status))
}

export async function refreshChat(chatId: number, addedBy?: number): Promise<SwipeChat | null> {
  const info = await fetchChat(chatId)
  if (!info) return getChat(chatId) ?? null
  const kind = kindOf(info.type)
  if (!kind) return null
  const prev = getChat(chatId)
  const count = (await fetchCount(chatId)) || prev?.memberCount || 0
  const bot = await fetchMember(chatId, testMode() ? 0 : (await botId()))
  const photoId = info.photo?.big_file_id ?? info.photo?.small_file_id
  let photo = prev?.photo
  if (photoId && !testMode()) {
    const saved = await saveTelegramFile(photoId, `avatar_${chatId}`)
    if (saved) photo = saved
  }
  const chat: SwipeChat = {
    id: chatId,
    kind,
    title: info.title || prev?.title || 'Чат',
    username: info.username || undefined,
    description: info.description || prev?.description,
    memberCount: count,
    photo,
    colors: prev?.colors ?? colorsFor(chatId),
    botAdmin: Boolean(bot && isAdminStatus(bot.status)),
    botCanInvite: Boolean(bot && (bot.status === 'creator' || bot.can_invite_users)),
    addedAt: prev?.addedAt ?? Date.now(),
    addedBy: addedBy ?? prev?.addedBy,
    inviteLink: info.invite_link || prev?.inviteLink,
    recent: prev?.recent ?? [],
    listing: prev?.listing,
  }
  putChat(chat)
  return chat
}

let cachedBotId = 0
async function botId(): Promise<number> {
  if (cachedBotId) return cachedBotId
  if (testMode()) return 0
  const me = await tgSafe<{ id: number }>('getMe')
  cachedBotId = me?.id ?? 0
  return cachedBotId
}

export function markBotRemoved(chatId: number) {
  const c = getChat(chatId)
  if (!c) return
  c.botAdmin = false
  c.botCanInvite = false
  delete c.listing
  putChat(c)
}

export function rememberPost(chatId: number, post: RecentPost) {
  const c = getChat(chatId)
  if (!c || !c.botAdmin) return
  // только посты после добавления бота
  if (post.date * 1000 < c.addedAt - 5000) return
  c.recent = [post, ...c.recent.filter((p) => p.messageId !== post.messageId)].slice(0, 30)
  putChat(c)
}

export async function ensureJoinUrl(chat: SwipeChat): Promise<string> {
  if (chat.username) return `https://t.me/${chat.username}`
  if (chat.inviteLink) return chat.inviteLink
  if (testMode()) return ''
  if (!chat.botCanInvite) return ''
  try {
    const link = await tg<{ invite_link: string }>('createChatInviteLink', {
      chat_id: chat.id,
      name: 'Reshaps',
    })
    chat.inviteLink = link.invite_link
    putChat(chat)
    return chat.inviteLink
  } catch (err) {
    console.warn('[swipe] invite', (err as Error).message)
    return ''
  }
}

export async function publishListing(
  chatId: number,
  userId: number,
  body: { topic: string; about?: string; rules?: string; tags?: unknown; posts: FeaturedPost[] },
): Promise<SwipeChat> {
  const chat = (await refreshChat(chatId)) ?? getChat(chatId)
  if (!chat || !chat.botAdmin) throw Object.assign(new Error('bot_not_admin'), { code: 403 })
  if (!(await userIsAdmin(chatId, userId))) throw Object.assign(new Error('not_admin'), { code: 403 })
  if (!isTopic(body.topic)) throw Object.assign(new Error('bad_topic'), { code: 400 })
  const posts = body.posts.slice(0, 2)
  if (chat.kind === 'channel' && posts.length < 1) throw Object.assign(new Error('need_posts'), { code: 400 })
  const joinUrl = await ensureJoinUrl(chat)
  if (!joinUrl) throw Object.assign(new Error('no_join_link'), { code: 400 })
  const tags = Array.isArray(body.tags) ? body.tags.filter((t): t is string => typeof t === 'string').slice(0, 6) : []
  const listing: Listing = {
    topic: body.topic,
    about: String(body.about ?? chat.description ?? '').slice(0, 400),
    rules: body.rules ? String(body.rules).slice(0, 400) : undefined,
    tags,
    posts,
    joinUrl,
    publishedAt: Date.now(),
    publishedBy: userId,
  }
  chat.listing = listing
  putChat(chat)
  return chat
}

export function unpublish(chatId: number, userId: number): boolean {
  const c = getChat(chatId)
  if (!c?.listing) return false
  if (c.listing.publishedBy !== userId && c.addedBy !== userId) return false
  delete c.listing
  putChat(c)
  return true
}

export type DeckItem = {
  id: string
  kind: ChatKind
  title: string
  username?: string
  avatar?: string
  avatarLetter: string
  colors: [string, string]
  members: number
  topic: string
  about: string
  rules?: string
  tags: string[]
  vibe?: string
  posts: Array<FeaturedPost & { time: string }>
  joinUrl: string
  joinLabel: 'Подписаться' | 'Вступить'
  demo?: boolean
}

export function letterOf(title: string): string {
  const t = title.trim()
  const ch = [...t][0] ?? '?'
  return /[\p{L}\p{N}]/u.test(ch) ? ch.toUpperCase() : '•'
}

export function fmtTime(ts: number): string {
  const d = new Date(ts * (ts < 1e12 ? 1000 : 1))
  const now = new Date()
  const hh = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  const same = d.toDateString() === now.toDateString()
  return same ? hh : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
}

function toItem(c: SwipeChat): DeckItem | null {
  const L = c.listing
  if (!L || !c.botAdmin) return null
  return {
    id: String(c.id),
    kind: c.kind,
    title: c.title,
    username: c.username,
    avatar: c.photo,
    avatarLetter: letterOf(c.title),
    colors: c.colors,
    members: c.memberCount,
    topic: L.topic,
    about: L.about || c.description || '',
    rules: L.rules,
    tags: L.tags,
    vibe: c.kind === 'group' ? vibeFor(c.memberCount) : undefined,
    posts: L.posts.map((p) => ({ ...p, time: fmtTime(p.date), photo: p.photo ? (p.photo.startsWith('/') ? p.photo : mediaUrl(p.photo)) : undefined })),
    joinUrl: L.joinUrl,
    joinLabel: c.kind === 'channel' ? 'Подписаться' : 'Вступить',
  }
}

/** Демо-карточки только если живая колода пуста. Помечены demo: true. */
export function demoDeck(): DeckItem[] {
  return [
    {
      id: 'demo-espresso',
      kind: 'channel',
      title: 'Утренний эспрессо',
      username: undefined,
      avatarLetter: '☕',
      colors: ['#ffb347', '#e0662a'],
      members: 48300,
      topic: 'Еда',
      about: 'Пример карточки канала. Живые каналы появятся, когда авторы их опубликуют.',
      tags: [],
      posts: [
        {
          id: 'd1',
          kind: 'text',
          title: 'Это демо',
          text: 'Настоящие каналы появятся в колоде, как только их добавят через @reshapsbot.',
          views: 0,
          date: Math.floor(Date.now() / 1000),
          time: 'сейчас',
          reactions: [],
        },
      ],
      joinUrl: '',
      joinLabel: 'Подписаться',
      demo: true,
    },
    {
      id: 'demo-club',
      kind: 'group',
      title: 'Клуб настолок',
      avatarLetter: '🎲',
      colors: ['#5ed1a5', '#1f8f74'],
      members: 128,
      topic: 'Игры',
      about: 'Пример карточки чата: участники, атмосфера и правила. Это не настоящая группа.',
      rules: 'Без спойлеров к новым партиям. Ищем игроков на выходные.',
      tags: ['настолки', 'офлайн'],
      vibe: 'Небольшое сообщество',
      posts: [],
      joinUrl: '',
      joinLabel: 'Вступить',
      demo: true,
    },
  ]
}

export function deck(topic?: string): { items: DeckItem[]; demo: boolean } {
  const items = Object.values(swipe.chats)
    .map(toItem)
    .filter((x): x is DeckItem => Boolean(x))
    .filter((x) => !topic || topic === 'Все' || x.topic === topic)
    .sort((a, b) => (getChat(b.id)?.listing?.publishedAt ?? 0) - (getChat(a.id)?.listing?.publishedAt ?? 0))
  if (items.length) return { items, demo: false }
  const fallback = demoDeck().filter((x) => !topic || topic === 'Все' || x.topic === topic)
  return { items: fallback, demo: true }
}
