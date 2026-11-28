/** Правила Рестайма: жизнь поста, реакции, звёзды, каналы, модерация. После expiresAt — удаляем навсегда. */

import { randomBytes } from 'node:crypto'
import type { Owner } from '../db.ts'
import { colorsFor } from '../swipe/logic.ts'
import { ether, save } from './store.ts'
import { blockedText } from './filter.ts'
import { friendsOf } from '../pulse/logic.ts'
import { validPhotoUrl } from './media.ts'
import {
  LIFETIME_HOURS,
  MAX_COMMENT,
  MAX_COMMENTS,
  MAX_COMMENTS_PER_HOUR,
  MAX_FEED,
  MAX_POSTS_PER_HOUR,
  MAX_TEXT,
  REPORTS_TO_DELETE,
  FREE_REACTIONS,
  STAR_REACTIONS,
  STARS_PER_HOUR,
  LAST_CHANCE_MS,
  HALL_MS,
  type EtherChannel,
  type EtherComment,
  type EtherPost,
  type LifetimeHours,
} from './types.ts'

export const etherHooks = {
  now: () => Date.now(),
  getChat: async (_id: number): Promise<{ id: number; title: string; username?: string } | null> => null,
  getChatMember: async (_chatId: number, _userId: number): Promise<{ status: string } | null> => null,
}

const now = () => etherHooks.now()

export function expiresOf(p: Pick<EtherPost, 'createdAt' | 'lifetimeHours' | 'extraHours'>) {
  return p.createdAt + (p.lifetimeHours + p.extraHours) * 3600_000
}

/** Жёстко удаляет истёкшие посты. Вызывать на каждое чтение/запись. */
export function purgeExpired(at = now()) {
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

export function activeChannelPost(channelId: number, at = now()): EtherPost | undefined {
  purgeExpired(at)
  return ether.posts.find((p) => p.author.kind === 'channel' && p.author.channelId === channelId && expiresOf(p) > at)
}

export function publishPost(
  me: Owner,
  body: { text: string; hours: number; anon?: boolean; channelId?: number; photo?: string },
  at = now(),
): EtherPost {
  purgeExpired(at)
  const text = String(body.text ?? '').trim().replace(/\s+/g, ' ').slice(0, MAX_TEXT)
  const photo = body.photo && validPhotoUrl(body.photo) ? body.photo : undefined
  if (text.length < 1 && !photo) throw Object.assign(new Error('empty'), { code: 400 })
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
      reactions: {},
      starReactions: {},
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
    reactions: {},
    starReactions: {},
  }
  ether.posts.unshift(post)
  save()
  return post
}

export function toggleLike(me: Owner, postId: string, at = now()) {
  purgeExpired(at)
  const p = ether.posts.find((x) => x.id === postId)
  if (!p) throw Object.assign(new Error('not_found'), { code: 404 })
  if (p.author.kind === 'channel') throw Object.assign(new Error('no_free_react'), { code: 403 })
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
  if (p.author.kind === 'channel') throw Object.assign(new Error('no_free_react'), { code: 403 })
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
  if (emoji === '❤️' || mine === '❤️') {
    p.likes = [...(p.reactions['❤️'] ?? [])]
  }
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
  save()
  return comment
}

export function reportPost(me: Owner, postId: string, at = now()) {
  purgeExpired(at)
  const p = ether.posts.find((x) => x.id === postId)
  if (!p) throw Object.assign(new Error('not_found'), { code: 404 })
  const mine =
    (p.author.kind !== 'channel' && p.author.id === me.id) ||
    (p.author.kind === 'channel' && ether.channels[String(p.author.channelId)]?.ownerId === me.id)
  if (mine) throw Object.assign(new Error('self'), { code: 400 })
  if (!p.reports.includes(me.id)) p.reports.push(me.id)
  if (p.reports.length >= REPORTS_TO_DELETE) {
    ether.posts = ether.posts.filter((x) => x.id !== postId)
  }
  save()
  return { ok: true, removed: p.reports.length >= REPORTS_TO_DELETE }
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

export function fulfillTip(payload: string, at = now()) {
  const tip = ether.tips.find((t) => t.payload === payload)
  if (!tip) throw new Error('payment_not_found')
  if (tip.status === 'paid') return ether.posts.find((p) => p.id === tip.postId)
  purgeExpired(at)
  const p = ether.posts.find((x) => x.id === tip.postId)
  tip.status = 'paid'
  if (p) {
    p.stars += tip.stars
    if (tip.kind === 'react' && tip.emoji) {
      p.starReactions = p.starReactions ?? {}
      const list = p.starReactions[tip.emoji] ?? []
      if (!list.includes(tip.userId)) list.push(tip.userId)
      p.starReactions[tip.emoji] = list
    } else {
      const extra = Math.floor(tip.stars / STARS_PER_HOUR)
      if (extra) {
        p.extraHours += extra
        p.expiresAt = expiresOf(p)
        considerHall(p, at)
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
  return (p.likes.length + p.stars * 2 + 1) / Math.pow(ageH + 2, 1.2)
}

export type FeedSort = 'hot' | 'new'

export function feed(viewer: Owner, sort: FeedSort, people: Record<number, { name: string; username?: string; photoUrl?: string; colors: [string, string] }>, at = now()) {
  purgeExpired(at)
  const live = ether.posts.filter((p) => expiresOf(p) > at)
  const ordered = sort === 'new' ? [...live].sort((a, b) => b.createdAt - a.createdAt) : [...live].sort((a, b) => hotScore(b, at) - hotScore(a, at))
  return ordered.slice(0, MAX_FEED).map((p) => viewPost(p, viewer.id, people, at))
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
    author: authorView(p, viewerId, people),
    likedBy: likedByFriends(p, viewerId, people),
    comments: commentViews(p, people),
    commentCount: (p.comments ?? []).length,
    reactionMode: p.author.kind === 'channel' ? 'stars' : 'free',
    reactions: reactionView(p, viewerId),
    lastBoost: lastBoost(p, people),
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

function reactionView(p: EtherPost, viewerId: number) {
  if (p.author.kind === 'channel') {
    return STAR_REACTIONS.map((r) => {
      const ids = p.starReactions?.[r.emoji] ?? []
      return { emoji: r.emoji, count: ids.length, mine: ids.includes(viewerId), paid: true, stars: r.stars }
    })
  }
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
      return left > 0 && left <= LAST_CHANCE_MS
    })
    .sort((a, b) => expiresOf(a) - expiresOf(b))
    .map((p) => viewPost(p, viewer.id, people, at))
}

export function lastBoost(
  p: EtherPost,
  people: Record<number, { name: string; username?: string; photoUrl?: string; colors: [string, string] }>,
) {
  const tips = ether.tips
    .filter((t) => t.postId === p.id && t.status === 'paid' && t.kind !== 'react')
    .sort((a, b) => b.at - a.at)
  const tip = tips[0]
  if (!tip) return undefined
  const hours = Math.floor(tip.stars / STARS_PER_HOUR)
  if (!hours) return undefined
  return { name: people[tip.userId]?.name ?? 'Кто-то', hours, at: tip.at, userId: tip.userId }
}
