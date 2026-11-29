import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Owner } from '../db.ts'
import { state } from '../bot/core.ts'
import { pulse } from '../pulse/store.ts'
import { ensureUser } from '../pulse/logic.ts'
import { notifyHooks } from '../pulse/logic.ts'
import { friendsEnabled, hallEnabled, storiesEnabled } from '../pulse/flag.ts'
import { BURN_STARS, BURN_TIERS, FREE_REACTIONS, LIFETIME_HOURS, REPORT_REASONS, STAR_REACTIONS, STARS_PER_HOUR, TIP_AMOUNTS } from './types.ts'
import {
  addComment,
  channelState,
  connectChannel,
  feed,
  publishPost,
  reportPost, unreportPost, deletePost,
  startStarReaction,
  startTip,
  storyRow,
  hallOfFame,
  toggleLike,
  toggleReaction,
  startBurn,
  startCredit,
  applyCredit,
  recentEvents,
  followChannel,
  unfollowChannel,
  profileView,
  creditOf,
  publishFromSource,
  listChannelPicks,
  viewPost,
  startPromo,
  votePoll,
  startProfilePromo,
  expiresOf,
  etherHooks,
} from './logic.ts'
import { baseUrl, decodePostId, shareLinks } from './share.ts'
import { preparePostShare } from './inline.ts'
import { warmPhotoMeta } from './photometa.ts'
import { adminAction, adminState, isAdmin } from './admin.ts'
import { noticesFor, unreadCount, markNoticesRead } from './notices.ts'
import { readRaw, saveEtherPhoto } from './media.ts'
import { ether } from './store.ts'

function send(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

function people() {
  const out: Record<number, { name: string; username?: string; photoUrl?: string; colors: [string, string] }> = {}
  for (const u of Object.values(pulse.users)) {
    out[u.id] = { name: u.name, username: u.username, photoUrl: u.photoUrl || `/avatar/u/${u.id}`, colors: u.colors }
  }
  return out
}

function parseSort(v: unknown): 'hot' | 'new' | 'final' {
  if (v === 'hot' || v === 'top') return 'hot'
  if (v === 'final') return 'final'
  return 'new'
}

function pack(owner: Owner, sort: 'hot' | 'new' | 'final' = 'new') {
  const me = ensureUser(owner)
  return {
    sort,
    lifetimes: [...LIFETIME_HOURS],
    tipAmounts: [...TIP_AMOUNTS],
    starsPerHour: STARS_PER_HOUR,
    bot: state.botUsername || 'reshapsbot',
    addChannel: `https://t.me/${state.botUsername || 'reshapsbot'}?startchannel&admin=post_messages+edit_messages`,
    posts: feed(owner, sort, people()),
    channels: channelState(owner),
    stories: storiesEnabled() ? storyRow(owner) : [],
    lastChance: [],
    hall: hallEnabled() ? hallOfFame(owner, people()) : null,
    friends: friendsEnabled(),
    reportReasons: REPORT_REASONS.map((r) => ({ id: r.id, label: r.label })),
    freeReactions: [...FREE_REACTIONS],
    starReactions: STAR_REACTIONS.map((r) => ({ emoji: r.emoji, stars: r.stars })),
    burnStars: BURN_STARS,
    burnTiers: BURN_TIERS.map((t) => ({ ...t })),
    events: recentEvents(),
    notices: noticesFor(owner.id),
    unreadNotices: unreadCount(owner.id),
    credits: creditOf(me.id),
    follows: ether.follows?.[String(me.id)] ?? [],
    me: { id: me.id, name: me.name, letter: me.name.trim()[0]?.toUpperCase() ?? '•', colors: me.colors, photoUrl: me.photoUrl || `/avatar/u/${me.id}` },
  }
}

export async function etherApi(req: IncomingMessage, res: ServerResponse, path: string, owner: Owner, body: Record<string, unknown>, url: URL) {
  try {
    ensureUser(owner)
    if (req.method === 'GET' && path === '/api/ether') {
      const sort = parseSort(url.searchParams.get('sort'))
      return send(res, 200, pack(owner, sort))
    }
    if (req.method === 'POST' && path === '/api/ether/post') {
      const channelId = body.channelId != null ? Number(body.channelId) : undefined
      let posted: string | undefined
      if (channelId && body.sourceId) {
        const made = (await publishFromSource(owner, { hours: Number(body.hours), channelId, sourceId: String(body.sourceId) })) as { id?: string } | undefined
        posted = made?.id
      } else if (channelId) {
        return send(res, 400, { error: 'need_source' })
      } else {
        posted = publishPost(owner, { text: String(body.text ?? ''), hours: Number(body.hours), anon: true, photo: body.photo != null ? String(body.photo) : undefined, photos: body.photos, poll: body.poll }).id
      }
      const sort = parseSort(body.sort)
      return send(res, 200, { ...pack(owner, sort), posted })
    }
    if (req.method === 'POST' && path === '/api/ether/delete') {
      deletePost(owner, String(body.id ?? ''))
      return send(res, 200, pack(owner, parseSort(body.sort)))
    }
    if (req.method === 'POST' && path === '/api/ether/unreport') {
      const r = unreportPost(owner, String(body.id ?? ''))
      return send(res, 200, { ...pack(owner, parseSort(body.sort)), unreport: r })
    }
    if (req.method === 'POST' && path === '/api/ether/like') {
      const id = String(body.id ?? '')
      toggleLike(owner, id)
      const sort = parseSort(body.sort)
      return send(res, 200, pack(owner, sort))
    }
    if (req.method === 'POST' && path === '/api/ether/react') {
      const id = String(body.id ?? '')
      const emoji = String(body.emoji ?? '')
      const paid = Boolean(body.paid)
      if (paid) {
        const r = startStarReaction(owner, id, emoji)
        const urlInv = await notifyHooks.invoice(owner.id, r.payload, r.title, r.description, r.stars)
        return send(res, 200, { url: urlInv, ...r })
      }
      toggleReaction(owner, id, emoji)
      const sort = parseSort(body.sort)
      return send(res, 200, pack(owner, sort))
    }
    if (req.method === 'POST' && path === '/api/ether/report') {
      const r = reportPost(owner, String(body.id ?? ''), String(body.reason ?? ''))
      const sort = parseSort(body.sort)
      return send(res, 200, { ...pack(owner, sort), report: r })
    }
    if (req.method === 'POST' && path === '/api/ether/tip') {
      const r = startTip(owner, String(body.id ?? ''), Number(body.stars))
      const urlInv = await notifyHooks.invoice(owner.id, r.payload, r.title, r.description, r.stars)
      return send(res, 200, { url: urlInv, ...r })
    }
    if (req.method === 'POST' && path === '/api/ether/comment') {
      addComment(owner, String(body.id ?? ''), String(body.text ?? ''), Boolean(body.anon))
      const sort = parseSort(body.sort)
      return send(res, 200, pack(owner, sort))
    }
    if (req.method === 'POST' && path === '/api/ether/photo') {
      const buf = await readRaw(req)
      const url = saveEtherPhoto(buf)
      const meta = await warmPhotoMeta(url)
      return send(res, 200, { url, meta })
    }
    if (req.method === 'POST' && path === '/api/ether/channel') {
      const chatId = Number(body.chatId)
      if (!Number.isFinite(chatId)) return send(res, 400, { error: 'bad_chat' })
      await connectChannel(owner, chatId)
      return send(res, 200, pack(owner))
    }
    if (req.method === 'POST' && path === '/api/ether/burn') {
      const r = startBurn(owner, String(body.id ?? ''), undefined, body.minutes)
      const urlInv = await notifyHooks.invoice(owner.id, r.payload, r.title, r.description, r.stars)
      return send(res, 200, { url: urlInv, ...r })
    }
    // тестовая панель: каждый маршрут проверяет RESHAPS_ADMIN_IDS на сервере
    if (path === '/api/ether/admin' && req.method === 'GET') return send(res, 200, adminState(owner))
    if (path === '/api/ether/admin' && req.method === 'POST') return send(res, 200, await adminAction(owner, body))
    if (req.method === 'POST' && path === '/api/ether/vote') {
      votePoll(owner, String(body.id ?? ''), body.option)
      return send(res, 200, pack(owner, parseSort(body.sort)))
    }
    if (req.method === 'POST' && path === '/api/ether/promo') {
      const r = startPromo(owner, String(body.id ?? ''), body.hours)
      const urlInv = await notifyHooks.invoice(owner.id, r.payload, r.title, r.description, r.stars)
      return send(res, 200, { url: urlInv, ...r })
    }
    if (req.method === 'POST' && path === '/api/ether/promo/profile') {
      const r = startProfilePromo(owner, body.hours)
      const urlInv = await notifyHooks.invoice(owner.id, r.payload, r.title, r.description, r.stars)
      return send(res, 200, { url: urlInv, ...r })
    }
    if (req.method === 'POST' && path === '/api/ether/credit') {
      const r = startCredit(owner, Number(body.stars))
      const urlInv = await notifyHooks.invoice(owner.id, r.payload, r.title, r.description, r.stars)
      return send(res, 200, { url: urlInv, ...r })
    }
    if (req.method === 'POST' && path === '/api/ether/credit/apply') {
      applyCredit(owner, String(body.id ?? ''), Number(body.hours))
      const sort = parseSort(body.sort)
      return send(res, 200, { ...pack(owner, sort), profile: profileView(owner, people()) })
    }
    if (req.method === 'GET' && path === '/api/ether/one') {
      const id = decodePostId(String(url.searchParams.get('id') ?? ''))
      const p = ether.posts.find((x) => x.id === id)
      if (!p || expiresOf(p) <= etherHooks.now() || p.reports.includes(owner.id)) return send(res, 200, { post: null, gone: true })
      return send(res, 200, { post: viewPost(p, owner.id, people()), gone: false })
    }
    if (req.method === 'POST' && path === '/api/ether/prepare') {
      // «Отправить в чат» / «Попросить спасти» сообщением via @бот (карточка + кнопка), а не голой ссылкой
      const id = String(body.id ?? '')
      if (!ether.posts.some((x) => x.id === id)) return send(res, 404, { error: 'not_found' })
      const mode = body.mode === 'invite' ? 'invite' : body.mode === 'teaser' ? 'teaser' : 'chat'
      return send(res, 200, await preparePostShare(owner.id, id, baseUrl(req), mode))
    }
    if (req.method === 'POST' && path === '/api/ether/share') {
      const id = String(body.id ?? '')
      const p = ether.posts.find((x) => x.id === id)
      if (!p) return send(res, 404, { error: 'not_found' })
      const mine = p.author.kind === 'channel' ? false : p.author.id === owner.id
      return send(res, 200, { ...shareLinks(id, baseUrl(req)), mine })
    }
    if (req.method === 'GET' && path === '/api/ether/profile') {
      return send(res, 200, { ...profileView(owner, people()), addChannel: pack(owner).addChannel, bot: pack(owner).bot, admin: isAdmin(owner.id) })
    }
    if (req.method === 'GET' && path === '/api/ether/channel-posts') {
      const channelId = Number(url.searchParams.get('channelId'))
      if (!Number.isFinite(channelId)) return send(res, 400, { error: 'bad_channel' })
      const posts = await listChannelPicks(owner, channelId)
      return send(res, 200, { posts })
    }
    if (req.method === 'POST' && path === '/api/ether/notices/read') {
      markNoticesRead(owner.id)
      return send(res, 200, pack(owner))
    }
    if (req.method === 'POST' && path === '/api/ether/follow') {
      followChannel(owner, Number(body.channelId))
      return send(res, 200, pack(owner))
    }
    if (req.method === 'POST' && path === '/api/ether/unfollow') {
      unfollowChannel(owner, Number(body.channelId))
      return send(res, 200, pack(owner))
    }
    return send(res, 404, { error: 'not_found' })
  } catch (err) {
    const code = (err as { code?: number }).code
    if (code === 400 || code === 403 || code === 404 || code === 409 || code === 429) {
      return send(res, code, { error: (err as Error).message })
    }
    throw err
  }
}
