/**
 * Тестовая панель для админов. Доступ — только Telegram id из RESHAPS_ADMIN_IDS (через запятую),
 * проверяется на сервере по подписанному initData. Не задано — панели нет ни у кого.
 * Тестовые данные помечены: авторы с id ≥ TEST_ID_BASE и канал TEST_CHANNEL_ID — «Очистить» удаляет только их.
 */
import type { Owner } from '../db.ts'
import { canvasLib } from '../cards/render.ts'
import { ether, save } from './store.ts'
import { NEGATIVE_FREE, authorUserId, etherHooks, expiresOf, fulfillTip, publishPost, pushEvent, saverNotice, startTip } from './logic.ts'
import { pushNotice, flushDm } from './notices.ts'
import { saveEtherPhoto } from './media.ts'
import { warmPhotoMeta } from './photometa.ts'
import { FREE_REACTIONS, type EtherNotice, type EtherPost } from './types.ts'

export const TEST_ID_BASE = 900_000_000
export const TEST_CHANNEL_ID = -1009999999999

/** Флаги, которые можно переключать на лету (до перезапуска сервера). */
export const ADMIN_FLAGS = {
  RESHAPS_HALL: 'Зал славы',
  RESHAPS_STORIES: 'Live-сторис',
  RESHAPS_CHANNELS: 'Свайп каналов',
  RESHAPS_FRIENDS: 'Друзья',
} as const
type FlagKey = keyof typeof ADMIN_FLAGS

export function adminIds(): number[] {
  return String(process.env.RESHAPS_ADMIN_IDS ?? '')
    .split(/[\s,;]+/)
    .map((x) => Number(x))
    .filter((n) => Number.isInteger(n) && n > 0)
}

export function isAdmin(userId: number) {
  return adminIds().includes(userId)
}

function deny(): never {
  throw Object.assign(new Error('not_admin'), { code: 403 })
}

function post(id: unknown): EtherPost {
  const p = ether.posts.find((x) => x.id === String(id ?? ''))
  if (!p) throw Object.assign(new Error('not_found'), { code: 404 })
  return p
}

function shiftPost(p: EtherPost, ms: number) {
  p.createdAt += ms
  p.expiresAt = expiresOf(p)
}

let fake = 0
function fakeId() {
  fake = (fake + 1) % 1_000_000
  return TEST_ID_BASE + 500_000 + Math.floor(Math.random() * 400_000) + fake
}

export function isTestPost(p: EtherPost) {
  if (p.author.kind === 'channel') return p.author.channelId === TEST_CHANNEL_ID
  return p.author.id >= TEST_ID_BASE
}

async function testPhoto(seed: number, w: number, h: number) {
  const lib = await canvasLib()
  if (!lib) return undefined
  const cv = lib.createCanvas(w, h)
  const c = cv.getContext('2d')
  const hues = [[210, 260], [20, 340], [160, 200], [280, 320]][seed % 4]!
  const g = c.createLinearGradient(0, 0, w, h)
  g.addColorStop(0, `hsl(${hues[0]} 80% 62%)`)
  g.addColorStop(1, `hsl(${hues[1]} 75% 48%)`)
  c.fillStyle = g
  c.fillRect(0, 0, w, h)
  c.fillStyle = 'rgba(255,255,255,0.22)'
  for (let i = 0; i < 6; i++) {
    c.beginPath()
    c.arc(((seed * 37 + i * 173) % w), ((seed * 53 + i * 97) % h), 40 + ((i * 61) % 120), 0, Math.PI * 2)
    c.fill()
  }
  const url = saveEtherPhoto(cv.toBuffer('image/jpeg', 86))
  await warmPhotoMeta(url)
  return url
}

const SEED_TEXT = [
  'Тестовый пост: проверяем, как живёт и исчезает лента.',
  'Если ты это видишь — время идёт. Продли или сожги.',
  'Короткая мысль, которой завтра здесь не будет.',
]

export function adminState(me: Owner) {
  if (!isAdmin(me.id)) deny()
  const at = etherHooks.now()
  return {
    flags: Object.entries(ADMIN_FLAGS).map(([key, label]) => ({ key, label, on: process.env[key] === '1' })),
    notices: ['extend', 'saver', 'burn', 'reactions', 'comment', 'expire'],
    testPosts: ether.posts.filter(isTestPost).length,
    posts: ether.posts
      .filter((p) => expiresOf(p) > at)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 30)
      .map((p) => ({ id: p.id, text: (p.text || (p.photo ? 'Фото' : p.poll ? 'Опрос' : '')).slice(0, 60), kind: p.author.kind, leftMs: expiresOf(p) - at, burns: (p.burnedBy ?? []).length, test: isTestPost(p), mine: authorUserId(p) === me.id })),
  }
}

/** Все действия панели. Каждое — только для админа. */
export async function adminAction(me: Owner, body: Record<string, unknown>) {
  if (!isAdmin(me.id)) deny()
  const at = etherHooks.now()
  const action = String(body.action ?? '')
  switch (action) {
    case 'shift': {
      // минуты > 0 — перемотать вперёд (жизни меньше), < 0 — назад (жизни больше)
      const min = Math.max(-24 * 60, Math.min(24 * 60, Number(body.minutes) || 0))
      shiftPost(post(body.id), -min * 60_000)
      break
    }
    case 'setLeft': {
      const p = post(body.id)
      const min = Math.max(0, Math.min(48 * 60, Number(body.minutes) || 0))
      shiftPost(p, at + min * 60_000 - expiresOf(p))
      break
    }
    case 'react': {
      const p = post(body.id)
      const neg = body.side === 'neg'
      const pool = (FREE_REACTIONS as readonly string[]).filter((e) => (NEGATIVE_FREE as readonly string[]).includes(e) === neg)
      const n = Math.max(1, Math.min(500, Number(body.n) || 10))
      p.reactions = p.reactions ?? {}
      for (let i = 0; i < n; i++) {
        const e = pool[i % pool.length]!
        p.reactions[e] = [...(p.reactions[e] ?? []), fakeId()]
      }
      p.likes = [...(p.reactions['❤️'] ?? [])]
      break
    }
    case 'extend': {
      const p = post(body.id)
      const hours = Math.max(1, Math.min(24, Number(body.hours) || 1))
      const tip = startTip({ id: fakeId(), name: 'Тест' }, p.id, hours * 5, at)
      fulfillTip(tip.payload, at)
      break
    }
    case 'burn': {
      const p = post(body.id)
      const min = Math.max(1, Math.min(600, Number(body.minutes) || 30))
      p.burnMs = (p.burnMs ?? 0) + min * 60_000
      p.burnedBy = [...(p.burnedBy ?? []), fakeId()]
      p.expiresAt = expiresOf(p)
      pushEvent('burn', p.id, at, { minutes: min })
      break
    }
    case 'resetBurns': {
      const list = body.id ? [post(body.id)] : ether.posts
      for (const p of list) {
        p.burnedBy = []
        p.burnMs = 0
        p.expiresAt = expiresOf(p)
      }
      break
    }
    case 'seed': {
      const kind = String(body.kind ?? 'anon')
      const author = { id: TEST_ID_BASE + Math.floor(Math.random() * 400_000), name: 'Тестер' }
      const text = SEED_TEXT[Math.floor(Math.random() * SEED_TEXT.length)]!
      if (kind === 'channel') {
        ether.channels[String(TEST_CHANNEL_ID)] = ether.channels[String(TEST_CHANNEL_ID)] ?? ({ id: TEST_CHANNEL_ID, title: 'Тестовый канал', username: 'reshaps_test', ownerId: author.id, connectedAt: at, botAdmin: true } as never)
        const ch = ether.channels[String(TEST_CHANNEL_ID)]!
        // у тестового канала один живой пост — старый гасим
        for (const p of ether.posts) if (p.author.kind === 'channel' && p.author.channelId === TEST_CHANNEL_ID) shiftPost(p, -(expiresOf(p) - at) - 1)
        publishPost({ id: ch.ownerId, name: 'Тестер' }, { text: 'Пост тестового канала с бесплатными реакциями и звёздами.', hours: 6, channelId: TEST_CHANNEL_ID, photo: await testPhoto(at % 97, 1600, 900) }, at)
      } else if (kind === 'image') {
        const n = Math.max(1, Math.min(4, Number(body.n) || 3))
        const photos: string[] = []
        for (let i = 0; i < n; i++) {
          const u = await testPhoto((at % 89) + i, i === 0 ? 1200 : 900, i === 0 ? 1500 : 900)
          if (u) photos.push(u)
        }
        publishPost(author, { text: n > 1 ? 'Альбом из тестовых картинок' : 'Вертикальная тестовая картинка', hours: 6, anon: true, photos }, at)
      } else if (kind === 'poll') {
        publishPost(author, { text: 'Тестовый опрос: что важнее в посте?', hours: 6, anon: true, poll: ['Текст', 'Картинка', 'Таймер', 'Реакции'] }, at)
      } else {
        publishPost(author, { text, hours: 1, anon: true }, at)
      }
      break
    }
    case 'notify': {
      const kind = String(body.kind ?? 'extend')
      const target = ether.posts.find((p) => authorUserId(p) === me.id && expiresOf(p) > at) ?? ether.posts.find((p) => expiresOf(p) > at)
      const texts: Record<string, [EtherNotice['kind'], string]> = {
        extend: ['extend', 'Продлили ваш пост на 1ч.'],
        saver: ['extend', saverNotice(me.id, 1)],
        burn: ['burn', 'Сожгли 30 мин вашего анонимного поста.'],
        reactions: ['reactions', 'Ваш пост набрал 10 реакций.'],
        comment: ['comment', 'Новый комментарий к вашему посту.'],
        expire: ['expire', 'Ваш пост исчезнет меньше чем через 10 минут.'],
      }
      const [k, text] = texts[kind] ?? texts.extend!
      // уникальный postId, чтобы защита от дублей не съела тест
      const n = pushNotice(me.id, k, `[тест] ${text}`, target ? target.id : `test:${at}`, at)
      if (n && kind === 'expire') n.postId = target?.id
      await flushDm(me.id).catch(() => {})
      break
    }
    case 'flag': {
      const key = String(body.key ?? '') as FlagKey
      if (!(key in ADMIN_FLAGS)) throw Object.assign(new Error('bad_flag'), { code: 400 })
      process.env[key] = body.on ? '1' : '0'
      break
    }
    case 'clear': {
      const ids = new Set(ether.posts.filter(isTestPost).map((p) => p.id))
      ether.posts = ether.posts.filter((p) => !ids.has(p.id))
      ether.tips = ether.tips.filter((t) => !ids.has(t.postId) && !(t.userId >= TEST_ID_BASE))
      ether.notices = (ether.notices ?? []).filter((n) => !(n.postId && ids.has(n.postId)) && !n.text.startsWith('[тест]'))
      ether.events = (ether.events ?? []).filter((e) => !ids.has((e as { postId: string }).postId))
      delete ether.channels[String(TEST_CHANNEL_ID)]
      // фейковые реакции на настоящих постах
      for (const p of ether.posts) {
        for (const [e, list] of Object.entries(p.reactions ?? {})) {
          const keep = list.filter((id) => id < TEST_ID_BASE)
          if (keep.length) p.reactions![e] = keep
          else delete p.reactions![e]
        }
        p.likes = p.likes.filter((id) => id < TEST_ID_BASE)
        p.burnedBy = (p.burnedBy ?? []).filter((id) => id < TEST_ID_BASE)
      }
      break
    }
    default:
      throw Object.assign(new Error('bad_action'), { code: 400 })
  }
  save()
  return adminState(me)
}
