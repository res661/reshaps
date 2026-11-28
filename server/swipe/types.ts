/** Данные «Свайпа каналов»: только метаданные чатов и выбранные автором посты. Чужие сообщения не храним. */

export const TOPICS = ['Еда', 'Путешествия', 'IT', 'Игры', 'Книги', 'Финансы', 'Другое'] as const
export type Topic = (typeof TOPICS)[number]

export type Reaction = { e: string; n: number }

export type FeaturedPost = {
  id: string
  kind: 'photo' | 'text'
  title?: string
  text: string
  photo?: string
  views: number
  date: number
  reactions: Reaction[]
  comments?: number
}

/** Временный буфер постов, которые бот уже видел (channel_post или пересылка) — для выбора, не публикуется сам по себе */
export type RecentPost = {
  messageId: number
  kind: 'photo' | 'text'
  title?: string
  text: string
  photo?: string
  fileId?: string
  views: number
  date: number
}

/** Пост, который пользователь переслал боту в личке */
export type ForwardedPost = {
  id: string
  fromChatId?: number
  fromMessageId?: number
  kind: 'photo' | 'text'
  title?: string
  text: string
  photo?: string
  views: number
  date: number
}

export type ChatKind = 'channel' | 'group'

export type Listing = {
  topic: Topic
  about: string
  rules?: string
  tags: string[]
  posts: FeaturedPost[]
  joinUrl: string
  publishedAt: number
  publishedBy: number
}

export type SwipeChat = {
  id: number
  kind: ChatKind
  title: string
  username?: string
  description?: string
  memberCount: number
  photo?: string
  colors: [string, string]
  /** бот сейчас админ */
  botAdmin: boolean
  botCanInvite: boolean
  addedAt: number
  /** кто добавил бота админом (если известно) */
  addedBy?: number
  inviteLink?: string
  recent: RecentPost[]
  listing?: Listing
}

export type SwipeData = {
  chats: Record<string, SwipeChat>
  /** пересланные боту посты, по user id */
  forwards: Record<string, ForwardedPost[]>
}

export const EMPTY: SwipeData = { chats: {}, forwards: {} }
