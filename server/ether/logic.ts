/** Правила Рестайма: жизнь поста, реакции, звёзды, каналы, модерация. После expiresAt — удаляем навсегда. */

import { randomBytes } from 'node:crypto'
import type { Owner } from '../db.ts'
import { colorsFor } from '../swipe/logic.ts'
import { ether, save } from './store.ts'
import { blockedText } from './filter.ts'
import { friendsOf } from '../pulse/logic.ts'
import { validPhotoUrl, savePreviewUrlToEther } from './media.ts'
import { previewPosts } from '../swipe/preview.ts'
import type { EtherPick } from './types.ts'
import { pushNotice } from './notices.ts'
import { pulse } from '../pulse/store.ts'
import { photoMeta } from './photometa.ts'
import {
  LIFETIME_HOURS,
  MAX_COMMENT,
  MAX_COMMENTS,
  MAX_COMMENTS_PER_HOUR,
  MAX_FEED,
  MAX_POSTS_PER_HOUR,
  MAX_TEXT,
  REPORTS_TO_DELETE,
  REPORT_REASONS,
  FREE_REACTIONS,
  REACTION_LIFE,
  BURN_TIERS,
  STAR_REACTIONS,
  STARS_PER_HOUR,
  LAST_CHANCE_MS,
  HALL_MS,
  BURN_MS,
  BURN_GUARD_MS,
  REACTION_GOALS,
  type EtherChannel,
  type EtherComment,
  type EtherPost,
  type LifetimeHours,
  type ReportReasonId,
  PROMO,
  type PromoTier,
  MAX_PHOTOS,
  VIEW_CAP,
  POLL,
} from './types.ts'

export const etherHooks = {
  now: () => Date.now(),
  getChat: async (_id: number): Promise<{ id: number; title: string; username?: string } | null> => null,
  getChatMember: async (_chatId: number, _userId: number): Promise<{ status: string } | null> => null,
  previewPosts: undefined as undefined | ((username: string) => Promise<import('../swipe/preview.ts').PreviewPost[]>),
}

const now = () => etherHooks.now()

export function expiresOf(p: Pick<EtherPost, 'createdAt' | 'lifetimeHours' | 'extraHours'> & { burnMs?: number; reactMs?: Record<string, number> }) {
  return p.createdAt + (p.lifetimeHours + p.extraHours) * 3600_000 - (p.burnMs ?? 0) + reactionLifeMs(p)
}

/** Сколько жизни сейчас добавили/сняли реакции (сумма вкладов). */
export function reactionLifeMs(p: { reactMs?: Record<string, number> }) {
  return Object.values(p.reactMs ?? {}).reduce((n, v) => n + v, 0)
}

/** Первая положительная реакция человека дарит посту минуту (до потолка). Один раз навсегда: снятие не отнимает, повтор не добавляет. */
export function grantReactionLife(p: EtherPost, userId: number, at = now()) {
  const key = `u:${userId}`
  if (p.reactMs?.[key] !== undefined) return 0
  if (expiresOf(p) <= at) return 0
  const plus = reactionLifeMs(p)
  const d = Math.max(0, Math.min(REACTION_LIFE.positiveMs, REACTION_LIFE.maxPlusMs - plus))
  p.reactMs = { ...(p.reactMs ?? {}), [key]: d }
  p.expiresAt = expiresOf(p)
  return d
}

export const NEGATIVE_FREE = ['👎', '🤡', '💩']

/** Жёстко удаляет истёкшие посты. Вызывать на каждое чтение/запись. */
export function purgeExpired(at = now()) {
  tickExpireNotices(at)
  const before = ether.posts.length
  ether.posts = ether.posts.filter((p) => expiresOf(p) > at)
  if (ether.posts.length !== before) save()
}

export function hoursLeft(p: EtherPost, at = now()) {
  return Math.max(0, (expiresOf(p) - at) / 3600_000)
}

function newId(at: number) {
  return `e:${at.toString(36)}:${randomBytes(3).toString('hex')}`
}

function letterOf(name: string) {
  return name.trim()[0]?.toUpperCase() ?? '✦'
}

export function myChannels(ownerId: number): EtherChannel[] {
  return Object.values(ether.channels).filter((c) => c.ownerId === ownerId && c.botAdmin)
}

/** Фото поста: одно (photo) или альбом (photos), только наши файлы, без повторов, до MAX_PHOTOS. */
export function albumOf(photo?: unknown, photos?: unknown): string[] {
  const list = [...(Array.isArray(photos) ? photos : []), ...(photo ? [photo] : [])].map(String)
  const out: string[] = []
  for (const u of list) if (validPhotoUrl(u) && !out.includes(u)) out.push(u)
  return out.slice(0, MAX_PHOTOS)
}

/** Варианты опроса: 2–10, непустые, без повторов, до 100 символов. */
export function pollOf(raw: unknown): string[] {
  const list = (Array.isArray(raw) ? raw : (raw as { options?: unknown })?.options)
  if (!Array.isArray(list)) throw Object.assign(new Error('bad_poll'), { code: 400 })
  const out: string[] = []
  for (const x of list) {
    const s = String(x ?? '').trim().replace(/\s+/g, ' ').slice(0, POLL.maxLen)
    if (s && !out.some((o) => o.toLowerCase() === s.toLowerCase())) out.push(s)
  }
  if (out.length < POLL.minOptions || out.length > POLL.maxOptions) throw Object.assign(new Error('bad_poll'), { code: 400 })
  for (const s of out) if (blockedText(s)) throw Object.assign(new Error('blocked'), { code: 400 })
  return out
}

/** Голос в опросе: один раз, без смены (как обычный опрос Telegram без «отменить голос»). Анонимно. */
export function votePoll(me: Owner, postId: string, option: unknown, at = now()) {
  purgeExpired(at)
  const p = ether.posts.find((x) => x.id === postId)
  if (!p || expiresOf(p) <= at) throw Object.assign(new Error('not_found'), { code: 404 })
  if (!p.poll) throw Object.assign(new Error('no_poll'), { code: 400 })
  const i = Number(option)
  if (!Number.isInteger(i) || i < 0 || i >= p.poll.options.length) throw Object.assign(new Error('bad_option'), { code: 400 })
  if (String(me.id) in p.poll.votes) throw Object.assign(new Error('already_voted'), { code: 409 })
  p.poll.votes[String(me.id)] = i
  save()
  return p
}

/** Что видит зритель: до голоса — только варианты (автор видит результаты сразу); кто голосовал — никогда. */
export function pollView(p: EtherPost, viewerId: number) {
  if (!p.poll) return undefined
  const mine = p.poll.votes[String(viewerId)]
  const counts = p.poll.options.map(() => 0)
  for (const v of Object.values(p.poll.votes)) if (counts[v] != null) counts[v]++
  const total = counts.reduce((a, b) => a + b, 0)
  const showResults = mine != null || authorUserId(p) === viewerId
  return {
    options: p.poll.options.map((text, i) => ({ text, count: showResults ? counts[i]! : null })),
    total,
    mine: mine ?? null,
    results: showResults,
  }
}

/** Просмотр: каждый зритель считается один раз. */
export function markViewed(p: EtherPost, viewerId: number) {
  const seen = (p.viewedBy ??= [])
  if (seen.includes(viewerId)) return false
  if (seen.length < VIEW_CAP) seen.push(viewerId)
  p.views = (p.views ?? 0) + 1
  return true
}

export function activeChannelPost(channelId: number, at = now()): EtherPost | undefined {
  purgeExpired(at)
  return ether.posts.find((p) => p.author.kind === 'channel' && p.author.channelId === channelId && expiresOf(p) > at)
}

export function publishPost(
  me: Owner,
  body: { text: string; hours: number; anon?: boolean; channelId?: number; photo?: string; photos?: unknown; poll?: unknown },
  at = now(),
): EtherPost {
  purgeExpired(at)
  const text = String(body.text ?? '').trim().replace(/\s+/g, ' ').slice(0, MAX_TEXT)
  const album = albumOf(body.photo, body.photos)
  const photo = album[0]
  const photos = album.length > 1 ? album : undefined
  const pollOptions = body.anon && !body.channelId && body.poll != null ? pollOf(body.poll) : undefined
  if (text.length < 1 && !photo && !pollOptions) throw Object.assign(new Error('empty'), { code: 400 })
  if (text && blockedText(text)) throw Object.assign(new Error('blocked'), { code: 400 })
  const hours = Number(body.hours) as LifetimeHours
  if (!(LIFETIME_HOURS as readonly number[]).includes(hours)) throw Object.assign(new Error('bad_lifetime'), { code: 400 })

  if (body.channelId) {
    const ch = ether.channels[String(body.channelId)]
    if (!ch || ch.ownerId !== me.id || !ch.botAdmin) throw Object.assign(new Error('no_channel'), { code: 403 })
    if (activeChannelPost(ch.id, at)) throw Object.assign(new Error('channel_busy'), { code: 409 })
    const post: EtherPost = {
      id: newId(at),
      text,
      createdAt: at,
      lifetimeHours: hours,
      extraHours: 0,
      expiresAt: at + hours * 3600_000,
      author: { kind: 'channel', channelId: ch.id },
      likes: [],
      stars: 0,
      reports: [],
      comments: [],
      photo,
      photos,
      reactions: {},
      starReactions: {},
      burnMs: 0,
      burnedBy: [],
    }
    ether.posts.unshift(post)
    save()
    return post
  }

  const hourAgo = at - 3600_000
  const recent = ether.posts.filter(
    (p) => (p.author.kind === 'user' || p.author.kind === 'anon') && p.author.id === me.id && p.createdAt >= hourAgo,
  ).length
  if (recent >= MAX_POSTS_PER_HOUR) throw Object.assign(new Error('rate_limit'), { code: 429 })

  const post: EtherPost = {
    id: newId(at),
    text,
    createdAt: at,
    lifetimeHours: hours,
    extraHours: 0,
    expiresAt: at + hours * 3600_000,
    author: body.anon ? { kind: 'anon', id: me.id } : { kind: 'user', id: me.id },
    likes: [],
    stars: 0,
    reports: [],
    comments: [],
    photo,
    photos,
    ...(pollOptions ? { poll: { options: pollOptions, votes: {} } } : {}),
    reactions: {},
    starReactions: {},
    burnMs: 0,
    burnedBy: [],
  }
  ether.posts.unshift(post)
  save()
  return post
}

export function toggleLike(me: Owner, postId: string, at = now()) {
  purgeExpired(at)
  const p = ether.posts.find((x) => x.id === postId)
  if (!p) throw Object.assign(new Error('not_found'), { code: 404 })
  const i = p.likes.indexOf(me.id)
  if (i >= 0) p.likes.splice(i, 1)
  else p.likes.push(me.id)
  syncHeart(p)
  save()
  return p
}

function syncHeart(p: EtherPost) {
  p.reactions = p.reactions ?? {}
  p.reactions['❤️'] = [...p.likes]
}

export function isChannelPost(p: EtherPost) {
  return p.author.kind === 'channel'
}

export function toggleReaction(me: Owner, postId: string, emoji: string, at = now()) {
  purgeExpired(at)
  const p = ether.posts.find((x) => x.id === postId)
  if (!p) throw Object.assign(new Error('not_found'), { code: 404 })
  if (!(FREE_REACTIONS as readonly string[]).includes(emoji)) throw Object.assign(new Error('bad_reaction'), { code: 400 })
  p.reactions = p.reactions ?? {}
  const mine = Object.entries(p.reactions).find(([, ids]) => ids.includes(me.id))?.[0]
  for (const key of Object.keys(p.reactions)) {
    p.reactions[key] = p.reactions[key].filter((id) => id !== me.id)
    if (!p.reactions[key].length) delete p.reactions[key]
  }
  if (mine !== emoji) {
    p.reactions[emoji] = [...(p.reactions[emoji] ?? []), me.id]
  }
  if (mine !== emoji && !NEGATIVE_FREE.includes(emoji)) grantReactionLife(p, me.id, at)
  if (emoji === '❤️' || mine === '❤️') {
    p.likes = [...(p.reactions['❤️'] ?? [])]
  }
  maybeReactionNotice(p, at)
  save()
  return p
}

export function startStarReaction(me: Owner, postId: string, emoji: string, at = now()) {
  purgeExpired(at)
  const p = ether.posts.find((x) => x.id === postId)
  if (!p) throw Object.assign(new Error('not_found'), { code: 404 })
  if (p.author.kind !== 'channel') throw Object.assign(new Error('stars_channel_only'), { code: 400 })
  const spec = STAR_REACTIONS.find((r) => r.emoji === emoji)
  if (!spec) throw Object.assign(new Error('bad_reaction'), { code: 400 })
  const payload = `ether_react:${postId}:${me.id}:${spec.stars}:${emoji}:${at.toString(36)}`.slice(0, 128)
  ether.tips.push({ payload, userId: me.id, postId, stars: spec.stars, status: 'created', at, kind: 'react', emoji: spec.emoji })
  save()
  return {
    payload,
    stars: spec.stars,
    emoji: spec.emoji,
    title: `Реакция ${spec.emoji}`,
    description: `${spec.stars}⭐ за реакцию на пост канала. Звёзды идут в Reshaps, вывода нет.`,
  }
}

export function addComment(me: Owner, postId: string, text: string, anon = false, at = now()): EtherComment {
  purgeExpired(at)
  const p = ether.posts.find((x) => x.id === postId)
  if (!p) throw Object.assign(new Error('not_found'), { code: 404 })
  const body = String(text ?? '').trim().replace(/\s+/g, ' ').slice(0, MAX_COMMENT)
  if (body.length < 1) throw Object.assign(new Error('empty'), { code: 400 })
  if (blockedText(body)) throw Object.assign(new Error('blocked'), { code: 400 })
  p.comments = p.comments ?? []
  if (p.comments.length >= MAX_COMMENTS) throw Object.assign(new Error('full'), { code: 429 })
  const hourAgo = at - 3600_000
  const recent = ether.posts.reduce((n, x) => n + (x.comments ?? []).filter((c) => c.authorId === me.id && c.at >= hourAgo).length, 0)
  if (recent >= MAX_COMMENTS_PER_HOUR) throw Object.assign(new Error('rate_limit'), { code: 429 })
  const comment: EtherComment = { id: newId(at).replace(/^e:/, 'c:'), authorId: me.id, text: body, at, anon: anon || undefined }
  p.comments.push(comment)
  const ownerId = authorUserId(p)
  if (ownerId && ownerId !== me.id) {
    pushNotice(ownerId, 'comment', 'Новый комментарий к вашему посту.', p.id, at)
  }
  save()
  return comment
}

function isReportReason(v: string): v is ReportReasonId {
  return REPORT_REASONS.some((r) => r.id === v)
}

export function reportPost(me: Owner, postId: string, reason: string, at = now()) {
  purgeExpired(at)
  const p = ether.posts.find((x) => x.id === postId)
  if (!p) throw Object.assign(new Error('not_found'), { code: 404 })
  if (!isReportReason(reason)) throw Object.assign(new Error('bad_reason'), { code: 400 })
  const mine =
    (p.author.kind !== 'channel' && p.author.id === me.id) ||
    (p.author.kind === 'channel' && ether.channels[String(p.author.channelId)]?.ownerId === me.id)
  if (mine) throw Object.assign(new Error('self'), { code: 400 })
  if (p.reports.includes(me.id)) {
    return { ok: true, hidden: true, removed: false, already: true }
  }
  p.reports.push(me.id)
  ether.reportLog = ether.reportLog ?? []
  ether.reportLog.push({ postId, reporterId: me.id, reason, ts: at })
  const removed = p.reports.length >= REPORTS_TO_DELETE
  if (removed) ether.posts = ether.posts.filter((x) => x.id !== postId)
  save()
  return { ok: true, hidden: true, removed }
}

function ownsPost(me: Owner, p: { author: EtherPostAuthorLike }) {
  return (
    (p.author.kind !== 'channel' && p.author.id === me.id) ||
    (p.author.kind === 'channel' && ether.channels[String(p.author.channelId)]?.ownerId === me.id)
  )
}
type EtherPostAuthorLike = { kind: string; id?: number; channelId?: number }

/** Отмена жалобы («Вернуть» в тосте). Если пост уже снят пятой жалобой — вернуть нельзя. */
export function unreportPost(me: Owner, postId: string) {
  const p = ether.posts.find((x) => x.id === postId)
  if (!p) throw Object.assign(new Error('gone'), { code: 409 })
  if (!p.reports.includes(me.id)) return { ok: true, restored: false }
  p.reports = p.reports.filter((id) => id !== me.id)
  const log = ether.reportLog ?? []
  for (let i = log.length - 1; i >= 0; i--) {
    if (log[i]!.postId === postId && log[i]!.reporterId === me.id) {
      log.splice(i, 1)
      break
    }
  }
  save()
  return { ok: true, restored: true }
}

/** Удалить свой пост («Отменить» после публикации). Чужие — 403. */
export function deletePost(me: Owner, postId: string) {
  const p = ether.posts.find((x) => x.id === postId)
  if (!p) throw Object.assign(new Error('not_found'), { code: 404 })
  if (!ownsPost(me, p as unknown as { author: EtherPostAuthorLike })) throw Object.assign(new Error('not_mine'), { code: 403 })
  ether.posts = ether.posts.filter((x) => x.id !== postId)
  save()
  return { ok: true }
}

export function startTip(me: Owner, postId: string, stars: number, at = now()) {
  purgeExpired(at)
  const p = ether.posts.find((x) => x.id === postId)
  if (!p) throw Object.assign(new Error('not_found'), { code: 404 })
  const n = Number(stars)
  if (!Number.isInteger(n) || n < 1 || n > 1000) throw Object.assign(new Error('bad_stars'), { code: 400 })
  const payload = `ether_tip:${postId}:${me.id}:${n}:${at.toString(36)}`.slice(0, 128)
  ether.tips.push({ payload, userId: me.id, postId, stars: n, status: 'created', at, kind: 'boost' })
  save()
  const extra = Math.floor(n / STARS_PER_HOUR)
  return {
    payload,
    stars: n,
    extraHours: extra,
    title: extra ? `Поддержать · +${extra} ч` : 'Продлить пост',
    description: extra
      ? `Пост проживёт ещё около ${extra} ч. Звёзды идут в Reshaps, вывода нет.`
      : `Звёзды поддерживают Рестайм и идут в Reshaps. Вывода нет. ${STARS_PER_HOUR}⭐ = +1 ч жизни.`,
  }
}

/** «Тебя спас @name · +1 ч» — для автора, когда его пост продлил другой человек. */
export function saverNotice(userId: number, hours: number) {
  const u = pulse.users[String(userId)]
  const who = u?.username ? `@${u.username}` : u?.name || 'кто-то'
  return `Тебя спас ${who} · +${hours} ч`
}

export function fulfillTip(payload: string, at = now()) {
  const tip = ether.tips.find((t) => t.payload === payload)
  if (!tip) throw new Error('payment_not_found')
  if (tip.status === 'paid') return ether.posts.find((p) => p.id === tip.postId)
  purgeExpired(at)
  const p = ether.posts.find((x) => x.id === tip.postId)
  tip.status = 'paid'
  if (tip.kind === 'promoall') {
    const hours = tip.hours ?? PROMO.profile[0].hours
    for (const x of ether.posts) if (authorUserId(x) === tip.userId && expiresOf(x) > at) applyPromo(x, hours, at)
    save()
    return p
  }
  if (tip.kind === 'promo') {
    if (p) applyPromo(p, tip.hours ?? PROMO.post[0].hours, at)
    save()
    return p
  }
  if (tip.kind === 'credit') {
    const hours = Math.floor(tip.stars / STARS_PER_HOUR)
    ether.credits = ether.credits ?? {}
    ether.credits[String(tip.userId)] = (ether.credits[String(tip.userId)] ?? 0) + hours
    save()
    return p
  }
  if (p) {
    p.stars += tip.stars
    if (tip.kind === 'react' && tip.emoji) {
      p.starReactions = p.starReactions ?? {}
      const list = p.starReactions[tip.emoji] ?? []
      if (!list.includes(tip.userId)) list.push(tip.userId)
      p.starReactions[tip.emoji] = list
      grantReactionLife(p, tip.userId, at)
      maybeReactionNotice(p, at)
    } else if (tip.kind === 'burn') {
      const gate = burnGate(p, tip.userId, at)
      if (gate === 'ok') {
        const minutes = tip.minutes ?? BURN_MS / 60_000
        p.burnMs = (p.burnMs ?? 0) + minutes * 60_000
        p.burnedBy = [...(p.burnedBy ?? []), tip.userId]
        p.expiresAt = expiresOf(p)
        pushEvent('burn', p.id, at, { minutes, by: tip.userId })
        const ownerId = authorUserId(p)
        if (ownerId && ownerId !== tip.userId) {
          pushNotice(ownerId, 'burn', `Сожгли ${minutes} мин вашего анонимного поста.`, p.id, at)
        }
      }
    } else {
      const extra = Math.floor(tip.stars / STARS_PER_HOUR)
      if (extra) {
        p.extraHours += extra
        p.expiresAt = expiresOf(p)
        considerHall(p, at)
        pushEvent('extend', p.id, at, { hours: extra, by: tip.userId })
        const ownerId = authorUserId(p)
        if (ownerId && ownerId !== tip.userId) {
          pushNotice(ownerId, 'extend', saverNotice(tip.userId, extra), p.id, at)
        }
      } else {
        p.expiresAt = expiresOf(p)
      }
    }
    save()
  } else {
    save()
  }
  return p
}

export function tipByPayload(payload: string) {
  return ether.tips.find((t) => t.payload === payload)
}

export async function connectChannel(me: Owner, chatId: number, at = now()) {
  const chat = await etherHooks.getChat(chatId)
  if (!chat) throw Object.assign(new Error('chat_not_found'), { code: 404 })
  const member = await etherHooks.getChatMember(chatId, me.id)
  const status = member?.status ?? ''
  if (status !== 'administrator' && status !== 'creator') {
    throw Object.assign(new Error('not_admin'), { code: 403 })
  }
  const botMem = await etherHooks.getChatMember(chatId, 0) // optional; bot admin is set via my_chat_member
  void botMem
  const prev = ether.channels[String(chatId)]
  const ch: EtherChannel = {
    id: chatId,
    title: chat.title,
    username: chat.username,
    ownerId: me.id,
    connectedAt: prev?.connectedAt ?? at,
    botAdmin: prev?.botAdmin ?? true,
  }
  ether.channels[String(chatId)] = ch
  save()
  return ch
}

export async function onBotAddedToChannel(
  chat: { id: number; title?: string; username?: string; type?: string },
  addedBy: number,
  at = now(),
) {
  if (chat.type && chat.type !== 'channel') return null
  const info = (await etherHooks.getChat(chat.id)) ?? { id: chat.id, title: chat.title || 'Канал', username: chat.username }
  const member = await etherHooks.getChatMember(chat.id, addedBy)
  const status = member?.status ?? 'administrator'
  if (status !== 'administrator' && status !== 'creator') return null
  const ch: EtherChannel = {
    id: chat.id,
    title: info.title,
    username: info.username,
    ownerId: addedBy,
    connectedAt: at,
    botAdmin: true,
  }
  ether.channels[String(chat.id)] = ch
  save()
  return ch
}

export function onBotRemovedFromChannel(chatId: number) {
  const ch = ether.channels[String(chatId)]
  if (!ch) return
  ch.botAdmin = false
  save()
}

function authorView(p: EtherPost, viewerId: number, people: Record<number, { name: string; username?: string; photoUrl?: string; colors: [string, string] }>) {
  const mine =
    (p.author.kind !== 'channel' && p.author.id === viewerId) ||
    (p.author.kind === 'channel' && ether.channels[String(p.author.channelId)]?.ownerId === viewerId)
  if (p.author.kind === 'channel') {
    const ch = ether.channels[String(p.author.channelId)]
    const title = ch?.title ?? 'Канал'
    return {
      kind: 'channel' as const,
      title,
      username: ch?.username,
      photoUrl: `/avatar/c/${p.author.channelId}`,
      letter: letterOf(title),
      colors: colorsFor(p.author.channelId),
      link: ch?.username ? `https://t.me/${ch.username}` : undefined,
      channelId: p.author.channelId,
      mine,
    }
  }
  if (p.author.kind === 'anon') {
    return { kind: 'anon' as const, title: 'Аноним', letter: '✦', colors: ['#5e5ce6', '#0a84ff'] as [string, string], mine }
  }
  const u = people[p.author.id]
  const name = u?.name ?? 'Человек'
  return {
    kind: 'user' as const,
    title: name,
    username: u?.username,
    photoUrl: u?.photoUrl || `/avatar/u/${p.author.id}`,
    letter: letterOf(name),
    colors: u?.colors ?? colorsFor(p.author.id),
    mine,
  }
}

function hotScore(p: EtherPost, at: number) {
  const ageH = Math.max(0, (at - p.createdAt) / 3600_000)
  const likes = p.likes.length + (p.reactions?.['❤️']?.length ?? 0)
  return (likes + p.extraHours * 5 + 1) / Math.pow(ageH + 2, 1.2)
}

export type FeedSort = 'hot' | 'new' | 'final'

export function feed(viewer: Owner, sort: FeedSort, people: Record<number, { name: string; username?: string; photoUrl?: string; colors: [string, string] }>, at = now()) {
  purgeExpired(at)
  const live = ether.posts.filter((p) => expiresOf(p) > at && !p.reports.includes(viewer.id))
  const ordered =
    sort === 'new'
      ? [...live].sort((a, b) => b.createdAt - a.createdAt)
      : sort === 'final'
        ? [...live].sort((a, b) => expiresOf(a) - expiresOf(b) || b.createdAt - a.createdAt)
        : [...live].sort((a, b) => hotScore(b, at) - hotScore(a, at))
  const page = withPromo(ordered, sort, at).slice(0, MAX_FEED)
  let changed = false
  for (const p of page) if (markViewed(p, viewer.id)) changed = true
  if (changed) save()
  return page.map((p) => viewPost(p, viewer.id, people, at))
}

/** Бусты: в «Ленте» и «Топе» забущенные посты закреплены сверху (между собой — в обычном порядке). «Сгорают» не трогаем. */
export function withPromo(list: EtherPost[], sort: FeedSort, at = now()) {
  if (sort === 'final') return list
  const up = list.filter((p) => promoLeft(p, at) > 0)
  if (!up.length) return list
  return [...up, ...list.filter((p) => promoLeft(p, at) <= 0)]
}

export function promoLeft(p: Pick<EtherPost, 'promoUntil'>, at = now()) {
  return Math.max(0, (p.promoUntil ?? 0) - at)
}

function promoTier(list: readonly PromoTier[], hours: unknown) {
  return list.find((t) => t.hours === Number(hours)) ?? list[0]!
}

/** Буст одного своего поста. */
export function startPromo(me: Owner, postId: string, hours: unknown, at = now()) {
  purgeExpired(at)
  const p = ether.posts.find((x) => x.id === postId)
  if (!p || expiresOf(p) <= at) throw Object.assign(new Error('not_found'), { code: 404 })
  if (authorUserId(p) !== me.id) throw Object.assign(new Error('not_author'), { code: 403 })
  const tier = promoTier(PROMO.post, hours)
  const payload = `ether_promo:${postId}:${me.id}:${tier.stars}:${tier.hours}:${at.toString(36)}`.slice(0, 128)
  ether.tips.push({ payload, userId: me.id, postId, stars: tier.stars, status: 'created', at, kind: 'promo', hours: tier.hours })
  save()
  return { payload, stars: tier.stars, hours: tier.hours, title: `Буст на ${tier.hours} ч`, description: `Пост закреплён выше в «Ленте» и «Топе» на ${tier.hours} ч. Звёзды идут в Reshaps.` }
}

/** Буст профиля: все твои живые посты (и те, что выйдут за это время, не трогаем). */
export function startProfilePromo(me: Owner, hours: unknown, at = now()) {
  purgeExpired(at)
  const live = ether.posts.filter((p) => authorUserId(p) === me.id && expiresOf(p) > at)
  if (!live.length) throw Object.assign(new Error('no_posts'), { code: 409 })
  const tier = promoTier(PROMO.profile, hours)
  const payload = `ether_promoall:${me.id}:${tier.stars}:${tier.hours}:${at.toString(36)}`.slice(0, 128)
  ether.tips.push({ payload, userId: me.id, postId: '', stars: tier.stars, status: 'created', at, kind: 'promoall', hours: tier.hours })
  save()
  return { payload, stars: tier.stars, hours: tier.hours, posts: live.length, title: `Буст профиля на ${tier.hours} ч`, description: `Все твои живые посты (${live.length}) — выше в «Ленте» и «Топе» на ${tier.hours} ч.` }
}

function applyPromo(p: EtherPost, hours: number, at: number) {
  p.promoUntil = Math.max(p.promoUntil ?? 0, at) + hours * 3600_000
}

export function viewPost(
  p: EtherPost,
  viewerId: number,
  people: Record<number, { name: string; username?: string; photoUrl?: string; colors: [string, string] }>,
  at = now(),
) {
  const left = Math.max(0, expiresOf(p) - at)
  const life = (p.lifetimeHours + p.extraHours) * 3600_000
  return {
    id: p.id,
    text: p.text,
    createdAt: p.createdAt,
    expiresAt: expiresOf(p),
    reactLifeMs: reactionLifeMs(p),
    lifeGiven: p.reactMs?.[`u:${viewerId}`] !== undefined,
    lifetimeHours: p.lifetimeHours,
    extraHours: p.extraHours,
    leftMs: left,
    /** 0..1, ближе к 0 — пост угасает */
    life: life > 0 ? left / life : 0,
    likes: p.likes.length,
    liked: p.likes.includes(viewerId),
    stars: p.stars,
    reported: p.reports.includes(viewerId),
    photo: p.photo,
    photoMeta: photoMeta(p.photo),
    album: p.photos && p.photos.length > 1 ? p.photos.map((src) => ({ src, meta: photoMeta(src) })) : undefined,
    views: p.views ?? 0,
    poll: pollView(p, viewerId),
    author: authorView(p, viewerId, people),
    likedBy: likedByFriends(p, viewerId, people),
    comments: commentViews(p, people),
    commentCount: (p.comments ?? []).length,
    reactionMode: 'free' as const,
    reactions: reactionView(p, viewerId),
    paidReactions: p.author.kind === 'channel' ? paidReactionView(p, viewerId) : undefined,
    lastBoost: lastBoost(p, people),
    burnMs: p.burnMs ?? 0,
    saves: savesOf(p),
    promoLeftMs: promoLeft(p, at),
    burns: (p.burnedBy ?? []).length,
    canBurn: burnGate(p, viewerId, at) === 'ok',
    burned: (p.burnedBy ?? []).includes(viewerId),
    burnReason: burnGate(p, viewerId, at),
  }
}

function personView(id: number, people: Record<number, { name: string; username?: string; photoUrl?: string; colors: [string, string] }>, anon = false) {
  if (anon) return { id, name: 'Аноним', letter: '✦', colors: ['#5e5ce6', '#0a84ff'] as [string, string] }
  const u = people[id]
  const name = u?.name ?? 'Человек'
  return {
    id,
    name,
    username: u?.username,
    photoUrl: u?.photoUrl || `/avatar/u/${id}`,
    letter: letterOf(name),
    colors: u?.colors ?? colorsFor(id),
  }
}

/** Реакции за звёзды — отдельный ряд у постов каналов (бесплатные тоже есть). */
function paidReactionView(p: EtherPost, viewerId: number) {
  return STAR_REACTIONS.map((r) => {
    const ids = p.starReactions?.[r.emoji] ?? []
    return { emoji: r.emoji, count: ids.length, mine: ids.includes(viewerId), paid: true, stars: r.stars }
  })
}

function reactionView(p: EtherPost, viewerId: number) {
  const rec = p.reactions ?? {}
  const heart = rec['❤️'] ?? p.likes
  return FREE_REACTIONS.map((emoji) => {
    const ids = emoji === '❤️' ? heart : (rec[emoji] ?? [])
    return { emoji, count: ids.length, mine: ids.includes(viewerId), paid: false, stars: 0 }
  })
}

function likedByFriends(

  p: EtherPost,
  viewerId: number,
  people: Record<number, { name: string; username?: string; photoUrl?: string; colors: [string, string] }>,
) {
  const set = new Set(friendsOf(viewerId))
  return p.likes.filter((id) => set.has(id)).slice(0, 5).map((id) => personView(id, people))
}

function commentViews(
  p: EtherPost,
  people: Record<number, { name: string; username?: string; photoUrl?: string; colors: [string, string] }>,
) {
  return (p.comments ?? []).slice(-30).map((c) => ({
    id: c.id,
    text: c.text,
    at: c.at,
    author: personView(c.authorId, people, Boolean(c.anon)),
  }))
}

/** Горизонтальный ряд каналов с живыми постами. */
export function storyRow(
  _viewer: Owner,
  at = now(),
) {
  purgeExpired(at)
  const seen = new Set<number>()
  const out: Array<{
    id: number
    title: string
    username?: string
    photoUrl: string
    letter: string
    colors: [string, string]
    link?: string
    badge: 'live' | 'post'
    postedAt: number
  }> = []
  for (const p of ether.posts) {
    if (p.author.kind !== 'channel') continue
    if (p.reports.includes(_viewer.id)) continue
    const ch = ether.channels[String(p.author.channelId)]
    if (!ch || seen.has(ch.id)) continue
    seen.add(ch.id)
    const fresh = at - p.createdAt < 15 * 60_000
    out.push({
      id: ch.id,
      title: ch.title,
      username: ch.username,
      photoUrl: `/avatar/c/${ch.id}`,
      letter: letterOf(ch.title),
      colors: colorsFor(ch.id),
      link: ch.username ? `https://t.me/${ch.username}` : undefined,
      badge: fresh ? 'live' : 'post',
      postedAt: p.createdAt,
    })
  }
  return out.slice(0, 16)
}

export function channelState(me: Owner, at = now()) {
  purgeExpired(at)
  return myChannels(me.id).map((ch) => {
    const active = activeChannelPost(ch.id, at)
    return {
      id: ch.id,
      title: ch.title,
      username: ch.username,
      photoUrl: `/avatar/c/${ch.id}`,
      letter: letterOf(ch.title),
      colors: colorsFor(ch.id),
      link: ch.username ? `https://t.me/${ch.username}` : undefined,
      active: active
        ? { id: active.id, expiresAt: expiresOf(active), leftMs: Math.max(0, expiresOf(active) - at) }
        : null,
    }
  })
}

function hallDay(ts: number) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Warsaw',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ts))
}

/** Самый продлённый пост дня остаётся в зале славы 24 часа. */
export function considerHall(p: EtherPost, at = now()) {
  if (p.extraHours <= 0) return ether.hall
  const day = hallDay(at)
  const cur = ether.hall
  if (cur && cur.until > at && cur.day === day && cur.post.id !== p.id && cur.extraHours > p.extraHours) return cur
  ether.hall = {
    post: structuredClone(p),
    extraHours: p.extraHours,
    crownedAt: at,
    until: at + HALL_MS,
    day,
  }
  save()
  return ether.hall
}

export function hallOfFame(
  viewer: Owner,
  people: Record<number, { name: string; username?: string; photoUrl?: string; colors: [string, string] }>,
  at = now(),
) {
  const h = ether.hall
  if (!h || h.until <= at) {
    if (h && h.until <= at) {
      ether.hall = null
      save()
    }
    return null
  }
  const live = ether.posts.find((x) => x.id === h.post.id)
  const src = live && live.extraHours >= h.extraHours ? live : h.post
  if (live && live.extraHours > h.extraHours) {
    h.post = structuredClone(live)
    h.extraHours = live.extraHours
  }
  if (src.reports.includes(viewer.id)) return null
  const view = viewPost(src, viewer.id, people, at)
  return { ...view, inHall: true as const, hallUntil: h.until, hallHours: h.extraHours }
}

export function lastChance(
  viewer: Owner,
  people: Record<number, { name: string; username?: string; photoUrl?: string; colors: [string, string] }>,
  at = now(),
) {
  purgeExpired(at)
  return ether.posts
    .filter((p) => {
      const left = expiresOf(p) - at
      return left > 0 && left <= LAST_CHANCE_MS && !p.reports.includes(viewer.id)
    })
    .sort((a, b) => expiresOf(a) - expiresOf(b))
    .map((p) => viewPost(p, viewer.id, people, at))
}

/** Сколько раз пост спасали звёздами (продления). */
export function savesOf(p: EtherPost) {
  return ether.tips.filter((t) => t.postId === p.id && t.status === 'paid' && (t.kind ?? 'boost') === 'boost').length
}

export function lastBoost(
  p: EtherPost,
  people: Record<number, { name: string; username?: string; photoUrl?: string; colors: [string, string] }>,
) {
  const tips = ether.tips
    .filter((t) => t.postId === p.id && t.status === 'paid' && (t.kind ?? 'boost') === 'boost')
    .sort((a, b) => b.at - a.at)
  const tip = tips[0]
  if (!tip) return undefined
  const hours = Math.floor(tip.stars / STARS_PER_HOUR)
  if (!hours) return undefined
  return { name: people[tip.userId]?.name ?? 'Кто-то', hours, at: tip.at, userId: tip.userId }
}

export function authorUserId(p: EtherPost): number | null {
  if (p.author.kind === 'channel') return ether.channels[String(p.author.channelId)]?.ownerId ?? null
  return p.author.id
}

export function burnGate(p: EtherPost, userId: number, at = now()): 'ok' | 'not_anon' | 'already' | 'too_soon' | 'too_late' {
  if (p.author.kind !== 'anon') return 'not_anon'
  if ((p.burnedBy ?? []).includes(userId)) return 'already'
  if (at - p.createdAt < BURN_GUARD_MS) return 'too_soon'
  const left = expiresOf(p) - at
  if (left < BURN_GUARD_MS) return 'too_late'
  return 'ok'
}

export function burnTier(minutes: unknown) {
  const m = Number(minutes)
  return BURN_TIERS.find((t) => t.minutes === m) ?? BURN_TIERS[0]
}

export function startBurn(me: Owner, postId: string, at = now(), minutes: unknown = BURN_TIERS[0].minutes) {
  purgeExpired(at)
  const p = ether.posts.find((x) => x.id === postId)
  if (!p) throw Object.assign(new Error('not_found'), { code: 404 })
  const gate = burnGate(p, me.id, at)
  if (gate !== 'ok') {
    const code = gate === 'already' ? 409 : 403
    throw Object.assign(new Error(gate), { code })
  }
  const tier = burnTier(minutes)
  const payload = `ether_burn:${postId}:${me.id}:${tier.stars}:${tier.minutes}:${at.toString(36)}`.slice(0, 128)
  ether.tips.push({ payload, userId: me.id, postId, stars: tier.stars, status: 'created', at, kind: 'burn', minutes: tier.minutes })
  save()
  return {
    payload,
    stars: tier.stars,
    minutes: tier.minutes,
    title: `Сжечь ${tier.minutes} мин`,
    description: `${tier.stars}⭐ снимают ${tier.minutes} минут жизни анонимного поста. Один раз с человека. Звёзды идут в Reshaps, вывода нет.`,
  }
}

export function startCredit(me: Owner, stars: number, at = now()) {
  const n = Number(stars)
  if (!Number.isInteger(n) || n < 1 || n > 1000) throw Object.assign(new Error('bad_stars'), { code: 400 })
  const hours = Math.floor(n / STARS_PER_HOUR)
  if (!hours) throw Object.assign(new Error('bad_stars'), { code: 400 })
  const payload = `ether_credit:${me.id}:${n}:${at.toString(36)}`.slice(0, 128)
  ether.tips.push({ payload, userId: me.id, postId: '', stars: n, status: 'created', at, kind: 'credit' })
  save()
  return {
    payload,
    stars: n,
    hours,
    title: `Буст · +${hours} ч`,
    description: `Зачислим ${hours} ч продления на твой профиль. Потом можно применить к любому своему живому посту. Звёзды идут в Reshaps, вывода нет.`,
  }
}

export function creditOf(userId: number) {
  return ether.credits?.[String(userId)] ?? 0
}

export function applyCredit(me: Owner, postId: string, hours: number, at = now()) {
  purgeExpired(at)
  const n = Number(hours)
  if (!Number.isInteger(n) || n < 1) throw Object.assign(new Error('bad_hours'), { code: 400 })
  const have = creditOf(me.id)
  if (have < n) throw Object.assign(new Error('no_credit'), { code: 400 })
  const p = ether.posts.find((x) => x.id === postId)
  if (!p) throw Object.assign(new Error('not_found'), { code: 404 })
  const ownerId = authorUserId(p)
  if (ownerId !== me.id) throw Object.assign(new Error('not_yours'), { code: 403 })
  ether.credits[String(me.id)] = have - n
  p.extraHours += n
  p.expiresAt = expiresOf(p)
  considerHall(p, at)
  pushEvent('extend', p.id, at, { hours: n, by: me.id })
  save()
  return { hours: n, credits: creditOf(me.id), expiresAt: p.expiresAt }
}

export function pushEvent(kind: 'extend' | 'burn', postId: string, at = now(), extra: { hours?: number; minutes?: number; by?: number } = {}) {
  ether.events = [...(ether.events ?? []), { id: `ev:${at.toString(36)}:${postId.slice(-4)}`, postId, kind, at, ...extra }].filter((e) => at - e.at < 120_000)
}

export function recentEvents(at = now()) {
  ether.events = (ether.events ?? []).filter((e) => at - e.at < 120_000)
  return ether.events
}

export function followChannel(me: Owner, channelId: number, at = now()) {
  const ch = ether.channels[String(channelId)]
  if (!ch) throw Object.assign(new Error('not_found'), { code: 404 })
  ether.follows = ether.follows ?? {}
  const key = String(me.id)
  const list = new Set(ether.follows[key] ?? [])
  list.add(channelId)
  ether.follows[key] = [...list]
  void at
  save()
  return channelState(me, at).find((c) => c.id === channelId) ?? { id: ch.id, title: ch.title, username: ch.username }
}

export function unfollowChannel(me: Owner, channelId: number) {
  ether.follows = ether.follows ?? {}
  const key = String(me.id)
  ether.follows[key] = (ether.follows[key] ?? []).filter((id) => id !== channelId)
  save()
}

export function followedChannels(me: Owner, at = now()) {
  void at
  const ids = ether.follows?.[String(me.id)] ?? []
  return ids.map((id) => {
    const ch = ether.channels[String(id)]
    if (!ch) return null
    return {
      id: ch.id,
      title: ch.title,
      username: ch.username,
      photoUrl: `/avatar/c/${ch.id}`,
      letter: letterOf(ch.title),
      colors: colorsFor(ch.id),
      link: ch.username ? `https://t.me/${ch.username}` : undefined,
    }
  }).filter(Boolean)
}

export function tickExpireNotices(at = now()) {
  for (const p of ether.posts) {
    const left = expiresOf(p) - at
    if (left <= 0 || left > LAST_CHANCE_MS || p.expireNotified) continue
    const ownerId = authorUserId(p)
    if (!ownerId) continue
    p.expireNotified = true
    pushNotice(ownerId, 'expire', 'Ваш пост скоро исчезнет — осталось меньше 10 минут.', p.id, at)
  }
}

function maybeReactionNotice(p: EtherPost, at = now()) {
  const ownerId = authorUserId(p)
  if (!ownerId) return
  const free = Object.values(p.reactions ?? {}).reduce((n, ids) => n + ids.length, 0)
  const paid = Object.values(p.starReactions ?? {}).reduce((n, ids) => n + ids.length, 0)
  const total = free + paid
  let crossed: number | undefined
  for (const g of REACTION_GOALS) {
    if (total >= g && (p.reactionGoal ?? 0) < g) crossed = g
  }
  if (!crossed) return
  p.reactionGoal = crossed
  pushNotice(ownerId, 'reactions', `Ваш пост набрал ${crossed} реакций.`, p.id, at)
}

export function purchasesOf(userId: number) {
  return (ether.tips ?? [])
    .filter((t) => t.userId === userId && t.status === 'paid')
    .sort((a, b) => b.at - a.at)
    .slice(0, 50)
    .map((t) => ({
      id: t.payload,
      kind: t.kind ?? 'boost',
      stars: t.stars,
      postId: t.postId || undefined,
      at: t.at,
      hours: t.kind === 'burn' ? undefined : t.kind === 'promo' || t.kind === 'promoall' ? t.hours : Math.floor(t.stars / STARS_PER_HOUR) || undefined,
      minutes: t.kind === 'burn' ? (t.minutes ?? 30) : undefined,
    }))
}

export function myLivePosts(
  me: Owner,
  people: Record<number, { name: string; username?: string; photoUrl?: string; colors: [string, string] }>,
  at = now(),
) {
  purgeExpired(at)
  return ether.posts
    .filter((p) => authorUserId(p) === me.id && expiresOf(p) > at)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((p) => viewPost(p, me.id, people, at))
}

export function profileView(
  me: Owner,
  people: Record<number, { name: string; username?: string; photoUrl?: string; colors: [string, string] }>,
  at = now(),
) {
  const posts = myLivePosts(me, people, at)
  const mineTips = (ether.tips ?? []).filter((t) => t.userId === me.id && t.status === 'paid')
  return {
    me: { id: me.id, name: me.name, letter: (me.name || '•').trim()[0]?.toUpperCase() ?? '•', colors: people[me.id]?.colors ?? ['#5e5ce6', '#0a84ff'] as [string, string], photoUrl: people[me.id]?.photoUrl || `/avatar/u/${me.id}` },
    posts,
    liveCount: posts.length,
    credits: creditOf(me.id),
    channels: channelState(me, at),
    follows: followedChannels(me, at),
    purchases: purchasesOf(me.id),
    spentStars: mineTips.reduce((n, t) => n + t.stars, 0),
    promo: PROMO,
    /** буст профиля активен, пока подняты все живые посты */
    profilePromoLeftMs: posts.length ? Math.min(...posts.map((x) => x.promoLeftMs)) : 0,
  }
}

export type ChannelPickView = {
  id: string
  text: string
  photo?: string
  photoUrl?: string
  date: number
  link?: string
  source: 'preview' | 'forward' | 'channel_post'
}

export function rememberPick(pick: EtherPick) {
  ether.picks = ether.picks ?? {}
  const key = String(pick.userId)
  const list = (ether.picks[key] ?? []).filter((p) => p.id !== pick.id)
  list.unshift(pick)
  ether.picks[key] = list.slice(0, 40)
  save()
  return pick
}

export async function listChannelPicks(me: Owner, channelId: number): Promise<ChannelPickView[]> {
  const ch = ether.channels[String(channelId)]
  if (!ch || ch.ownerId !== me.id) throw Object.assign(new Error('no_channel'), { code: 403 })
  const out: ChannelPickView[] = []
  const seen = new Set<string>()
  if (ch.username) {
    const prev = await (etherHooks.previewPosts ?? previewPosts)(ch.username)
    for (const p of prev) {
      seen.add(`m:${p.messageId}`)
      out.push({
        id: p.id,
        text: p.text,
        photoUrl: p.photoUrl,
        date: p.date * 1000,
        link: p.link,
        source: 'preview',
      })
    }
  }
  for (const p of ether.picks?.[String(me.id)] ?? []) {
    if (p.channelId !== channelId) continue
    const key = p.messageId ? `m:${p.messageId}` : p.id
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      id: p.id,
      text: p.text,
      photo: p.photo,
      date: p.date,
      link: p.link,
      source: p.source,
    })
  }
  return out
}

export async function resolvePick(me: Owner, channelId: number, sourceId: string): Promise<{ text: string; photo?: string }> {
  const ch = ether.channels[String(channelId)]
  if (!ch || ch.ownerId !== me.id) throw Object.assign(new Error('no_channel'), { code: 403 })
  const inbox = (ether.picks?.[String(me.id)] ?? []).find((p) => p.id === sourceId && p.channelId === channelId)
  if (inbox) {
    const photo = inbox.photo && validPhotoUrl(inbox.photo) ? inbox.photo : undefined
    if (!inbox.text && !photo) throw Object.assign(new Error('empty'), { code: 400 })
    return { text: inbox.text, photo }
  }
  const found = (await listChannelPicks(me, channelId)).find((p) => p.id === sourceId)
  if (!found) throw Object.assign(new Error('not_found'), { code: 404 })
  const photo = found.photo && validPhotoUrl(found.photo) ? found.photo : found.photoUrl ? await savePreviewUrlToEther(found.photoUrl) : undefined
  if (!found.text && !photo) throw Object.assign(new Error('empty'), { code: 400 })
  return { text: found.text, photo }
}

export async function publishFromSource(
  me: Owner,
  body: { hours: number; channelId: number; sourceId: string },
  at = now(),
) {
  const picked = await resolvePick(me, body.channelId, body.sourceId)
  return publishPost(me, { text: picked.text, photo: picked.photo, hours: body.hours, channelId: body.channelId }, at)
}

