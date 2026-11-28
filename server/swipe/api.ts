import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Owner } from '../db.ts'
import { state } from '../bot/core.ts'
import { deck, fmtTime, publishListing, refreshChat, unpublish, userIsAdmin } from './logic.ts'
import { materializePreview, previewById, previewPosts, type PreviewPost } from './preview.ts'
import { forwardsOf, getChat, swipe } from './store.ts'
import { TOPICS, type FeaturedPost, type ForwardedPost, type RecentPost } from './types.ts'

function send(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

function asFeatured(p: RecentPost | ForwardedPost): FeaturedPost {
  const id = 'messageId' in p ? `t:${p.messageId}` : p.id
  return {
    id,
    kind: p.kind,
    title: p.title,
    text: p.text,
    photo: p.photo,
    views: p.views,
    date: p.date,
    reactions: [],
  }
}

function postView(p: RecentPost | ForwardedPost | FeaturedPost | PreviewPost) {
  const id = 'id' in p ? p.id : `t:${(p as RecentPost).messageId}`
  const photo = 'photo' in p && p.photo ? p.photo : 'photoUrl' in p ? p.photoUrl : undefined
  return {
    id,
    kind: p.kind,
    title: p.title,
    text: p.text,
    photo,
    views: p.views,
    time: fmtTime(p.date),
    date: p.date,
    reactions: 'reactions' in p ? p.reactions : [],
    link: 'link' in p ? p.link : undefined,
  }
}

async function mine(owner: Owner) {
  const chats = []
  for (const c of Object.values(swipe.chats)) {
    if (!c.botAdmin) continue
    if (!(await userIsAdmin(c.id, owner.id))) continue
    chats.push({
      id: String(c.id),
      kind: c.kind,
      title: c.title,
      username: c.username,
      avatar: c.photo,
      avatarLetter: c.title.trim()[0] ?? '•',
      colors: c.colors,
      members: c.memberCount,
      about: c.description ?? '',
      botCanInvite: c.botCanInvite,
      hasUsername: Boolean(c.username),
      published: Boolean(c.listing),
      topic: c.listing?.topic,
      joinUrl: c.listing?.joinUrl,
      posts: (c.recent ?? []).map(postView),
      listingPosts: (c.listing?.posts ?? []).map(postView),
      preview: [] as ReturnType<typeof postView>[],
    })
    if (c.kind === 'channel' && c.username) {
      const prev = await previewPosts(c.username)
      chats[chats.length - 1].preview = prev.map(postView)
    }
  }
  const bot = state.botUsername || 'reshapsbot'
  return {
    bot,
    topics: TOPICS,
    chats,
    forwards: forwardsOf(owner.id).map(postView),
    addChannel: `https://t.me/${bot}?startchannel&admin=post_messages+invite_users`,
    addGroup: `https://t.me/${bot}?startgroup&admin=invite_users`,
  }
}

async function findPost(owner: Owner, chatId: number, id: string): Promise<FeaturedPost | undefined> {
  const c = getChat(chatId)
  if (id.startsWith('t:') && c) {
    const mid = Number(id.slice(2))
    const p = c.recent.find((x) => x.messageId === mid)
    return p ? asFeatured(p) : c.listing?.posts.find((x) => x.id === id)
  }
  if (id.startsWith('s:')) {
    const m = id.match(/^s:([A-Za-z0-9_]{4,32}):(\d+)$/)
    if (!m || !c?.username || m[1].toLowerCase() !== c.username.toLowerCase()) return undefined
    let p = previewById(id)
    if (!p) {
      await previewPosts(m[1])
      p = previewById(id)
    }
    return p ? materializePreview(p) : undefined
  }
  const f = forwardsOf(owner.id).find((x) => x.id === id)
  if (f) return asFeatured(f)
  return c?.listing?.posts.find((x) => x.id === id)
}

export async function swipeApi(req: IncomingMessage, res: ServerResponse, path: string, owner: Owner, body: Record<string, unknown>) {
  if (req.method === 'GET' && path === '/api/swipe/deck') {
    const topic = String(new URL(req.url ?? '/', 'http://localhost').searchParams.get('topic') ?? '')
    return send(res, 200, deck(topic || undefined))
  }

  if (req.method === 'GET' && path === '/api/swipe/mine') {
    return send(res, 200, await mine(owner))
  }

  if (req.method === 'POST' && path === '/api/swipe/refresh') {
    // заново проверить чаты, где бот админ (на случай если getChatMember ещё не успел)
    for (const c of Object.values(swipe.chats)) {
      if (c.botAdmin) await refreshChat(c.id)
    }
    return send(res, 200, await mine(owner))
  }

  const one = path.match(/^\/api\/swipe\/chat\/(-?\d+)$/)
  if (one) {
    const id = Number(one[1])
    const c = getChat(id) ?? (await refreshChat(id))
    if (!c) return send(res, 404, { error: 'not_found' })
    const admin = await userIsAdmin(id, owner.id)
    if (!admin) return send(res, 403, { error: 'not_admin' })
    if (req.method === 'GET') {
      return send(res, 200, {
        chat: {
          id: String(c.id),
          kind: c.kind,
          title: c.title,
          username: c.username,
          avatar: c.photo,
          colors: c.colors,
          members: c.memberCount,
          about: c.description ?? '',
          botCanInvite: c.botCanInvite,
          published: Boolean(c.listing),
          topic: c.listing?.topic,
          rules: c.listing?.rules,
          tags: c.listing?.tags ?? [],
          joinUrl: c.listing?.joinUrl,
        },
        posts: c.recent.map(postView),
        forwards: forwardsOf(owner.id).map(postView),
        preview: c.kind === 'channel' && c.username ? (await previewPosts(c.username)).map(postView) : [],
        listing: c.listing ? { ...c.listing, posts: c.listing.posts.map(postView) } : null,
        topics: TOPICS,
      })
    }
    if (req.method === 'POST') {
      const action = String(body.action ?? 'publish')
      if (action === 'unpublish') {
        unpublish(id, owner.id)
        return send(res, 200, await mine(owner))
      }
      const ids = Array.isArray(body.posts) ? body.posts.map(String) : []
      const posts = (await Promise.all(ids.map((pid) => findPost(owner, id, pid)))).filter((p): p is FeaturedPost => Boolean(p))
      try {
        await publishListing(id, owner.id, {
          topic: String(body.topic ?? ''),
          about: body.about != null ? String(body.about) : undefined,
          rules: body.rules != null ? String(body.rules) : undefined,
          tags: body.tags,
          posts,
        })
        return send(res, 200, await mine(owner))
      } catch (err) {
        const code = (err as { code?: number }).code ?? 500
        return send(res, code, { error: (err as Error).message })
      }
    }
  }

  return send(res, 404, { error: 'not_found' })
}
