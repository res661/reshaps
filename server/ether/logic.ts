/** Правила Эфира: жизнь поста, лайки, звёзды, каналы, модерация. После expiresAt — удаляем навсегда. */

import { randomBytes } from 'node:crypto'
import type { Owner } from '../db.ts'
import { colorsFor } from '../swipe/logic.ts'
import { ether, save } from './store.ts'
import { blockedText } from './filter.ts'
import {
  LIFETIME_HOURS,
  MAX_FEED,
  MAX_POSTS_PER_HOUR,
  MAX_TEXT,
  REPORTS_TO_DELETE,
  STARS_PER_HOUR,
  type EtherChannel,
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
  body: { text: string; hours: number; anon?: boolean; channelId?: number },
  at = now(),
): EtherPost {
  purgeExpired(at)
  const text = String(body.text ?? '').trim().replace(/\s+/g, ' ').slice(0, MAX_TEXT)
  if (text.length < 1) throw Object.assign(new Error('empty'), { code: 400 })
  if (blockedText(text)) throw Object.assign(new Error('blocked'), { code: 400 })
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
  save()
  return p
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
  ether.tips.push({ payload, userId: me.id, postId, stars: n, status: 'created', at })
  save()
  const extra = Math.floor(n / STARS_PER_HOUR)
  return {
    payload,
    stars: n,
    extraHours: extra,
    title: extra ? `Поддержать · +${extra} ч` : 'Поддержать Эфир',
    description: extra
      ? `Пост проживёт ещё около ${extra} ч. Звёзды идут в Reshaps, вывода нет.`
      : `Звёзды поддерживают Эфир и идут в Reshaps. Вывода нет. ${STARS_PER_HOUR}⭐ = +1 ч жизни.`,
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
    const extra = Math.floor(tip.stars / STARS_PER_HOUR)
    if (extra) p.extraHours += extra
    p.expiresAt = expiresOf(p)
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
      letter: letterOf(title),
      colors: colorsFor(p.author.channelId),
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
    photoUrl: u?.photoUrl,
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
    author: authorView(p, viewerId, people),
  }
}

export function channelState(me: Owner, at = now()) {
  purgeExpired(at)
  return myChannels(me.id).map((ch) => {
    const active = activeChannelPost(ch.id, at)
    return {
      id: ch.id,
      title: ch.title,
      username: ch.username,
      letter: letterOf(ch.title),
      colors: colorsFor(ch.id),
      active: active
        ? { id: active.id, expiresAt: expiresOf(active), leftMs: Math.max(0, expiresOf(active) - at) }
        : null,
    }
  })
}
