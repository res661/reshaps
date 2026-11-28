import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { EMPTY, type ForwardedPost, type SwipeChat, type SwipeData } from './types.ts'

function roots() {
  const dir = process.env.RESHAPS_SWIPE_DATA ? resolve(process.env.RESHAPS_SWIPE_DATA) : resolve(process.cwd(), 'data')
  return { dir, file: resolve(dir, 'swipe.json'), media: resolve(dir, 'swipe-media') }
}
export const DATA_DIR = roots().dir
export const MEDIA_DIR = roots().media
const fileOf = () => roots().file

function load(): SwipeData {
  try {
    const raw = JSON.parse(readFileSync(fileOf(), 'utf8')) as SwipeData
    if (!raw || typeof raw !== 'object') return structuredClone(EMPTY)
    return { chats: raw.chats ?? {}, forwards: raw.forwards ?? {} }
  } catch {
    return structuredClone(EMPTY)
  }
}

export const swipe: SwipeData = load()

let timer: ReturnType<typeof setTimeout> | undefined
export function save() {
  clearTimeout(timer)
  timer = setTimeout(flush, 80)
}

export function flush() {
  clearTimeout(timer)
  const FILE = fileOf()
  mkdirSync(dirname(FILE), { recursive: true })
  mkdirSync(roots().media, { recursive: true })
  const tmp = FILE + '.tmp'
  writeFileSync(tmp, JSON.stringify(swipe, null, 2))
  renameSync(tmp, FILE)
}

export function chatKey(id: number | string): string {
  return String(id)
}

export function getChat(id: number | string): SwipeChat | undefined {
  return swipe.chats[chatKey(id)]
}

export function putChat(chat: SwipeChat) {
  swipe.chats[chatKey(chat.id)] = chat
  save()
}

export function forwardsOf(uid: number): ForwardedPost[] {
  return swipe.forwards[String(uid)] ?? []
}

export function addForward(uid: number, post: ForwardedPost) {
  const list = forwardsOf(uid).filter((p) => p.id !== post.id)
  list.unshift(post)
  swipe.forwards[String(uid)] = list.slice(0, 30)
  save()
}

export function wipeSwipe(uid: number) {
  delete swipe.forwards[String(uid)]
  for (const c of Object.values(swipe.chats)) {
    if (c.listing?.publishedBy === uid) delete c.listing
    if (c.addedBy === uid) delete c.addedBy
  }
  save()
}

if (!existsSync(MEDIA_DIR)) mkdirSync(MEDIA_DIR, { recursive: true })
