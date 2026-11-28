/** Публичные аватарки: /avatar/u/:id и /avatar/c/:id. Токен и file_path нигде не логируются. */

import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { tg, tgDownload } from './tg.ts'

const TTL_MS = 6 * 3600_000
const TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
}

export type AvatarKind = 'u' | 'c'

export const avatarHooks = {
  dir: (): string => {
    const base = process.env.RESHAPS_PULSE_DATA
      ? resolve(process.env.RESHAPS_PULSE_DATA)
      : resolve(process.env.RESHAPS_SWIPE_DATA || resolve(process.cwd(), 'data'))
    return join(base, 'avatars')
  },
  now: () => Date.now(),
  fetchUser: async (id: number): Promise<Buffer | null> => fetchUserPhoto(id),
  fetchChannel: async (id: number): Promise<Buffer | null> => fetchChannelPhoto(id),
}

function testMode() {
  return process.env.RESHAPS_PULSE_TEST === '1' || process.env.RESHAPS_ETHER_TEST === '1'
}

function filePath(kind: AvatarKind, id: number) {
  return join(avatarHooks.dir(), `${kind}${id}.jpg`)
}

function fresh(path: string) {
  try {
    return avatarHooks.now() - statSync(path).mtimeMs < TTL_MS
  } catch {
    return false
  }
}

async function fetchUserPhoto(id: number): Promise<Buffer | null> {
  if (testMode()) return null
  try {
    const r = await tg<{ photos?: Array<Array<{ file_id: string; width?: number }>> }>('getUserProfilePhotos', {
      user_id: id,
      limit: 1,
    })
    const sizes = r.photos?.[0]
    if (!sizes?.length) return null
    const best = [...sizes].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]
    return downloadFile(best.file_id)
  } catch {
    return null
  }
}

async function fetchChannelPhoto(id: number): Promise<Buffer | null> {
  if (testMode()) return null
  try {
    const chat = await tg<{ photo?: { small_file_id?: string; big_file_id?: string } }>('getChat', { chat_id: id })
    const fileId = chat.photo?.big_file_id || chat.photo?.small_file_id
    if (!fileId) return null
    return downloadFile(fileId)
  } catch {
    return null
  }
}

async function downloadFile(fileId: string): Promise<Buffer | null> {
  const file = await tg<{ file_path?: string }>('getFile', { file_id: fileId })
  if (!file.file_path) return null
  return (await tgDownload(file.file_path, 2_000_000)) ?? null
}

export async function warmAvatar(kind: AvatarKind, id: number): Promise<string | undefined> {
  if (!Number.isFinite(id)) return undefined
  const dest = filePath(kind, id)
  if (existsSync(dest) && fresh(dest)) return `/avatar/${kind}/${id}`
  const buf = kind === 'u' ? await avatarHooks.fetchUser(id) : await avatarHooks.fetchChannel(id)
  if (!buf || buf.length < 8) return existsSync(dest) ? `/avatar/${kind}/${id}` : undefined
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, buf)
  return `/avatar/${kind}/${id}`
}

export function serveAvatar(res: ServerResponse, kind: AvatarKind, id: number) {
  if (!Number.isFinite(id)) {
    res.writeHead(404)
    return res.end()
  }
  const dest = filePath(kind, id)
  const send = (path: string) => {
    let ext = path.endsWith('.png') ? '.png' : path.endsWith('.webp') ? '.webp' : '.jpg'
    try {
      const buf = readFileSync(path).subarray(0, 16)
      if (buf[0] === 0x89 && buf[1] === 0x50) ext = '.png'
      else if (buf[0] === 0xff && buf[1] === 0xd8) ext = '.jpg'
      else if (buf.slice(0, 4).toString() === 'RIFF') ext = '.webp'
    } catch { /* оставляем по имени */ }
    res.writeHead(200, {
      'content-type': TYPES[ext] ?? 'image/jpeg',
      'cache-control': 'public, max-age=3600',
    })
    createReadStream(path).pipe(res)
  }
  if (existsSync(dest) && fresh(dest)) return send(dest)
  void (async () => {
    await warmAvatar(kind, id)
    if (existsSync(dest)) return send(dest)
    res.writeHead(404)
    res.end()
  })()
}

export function avatarUrl(kind: AvatarKind, id: number): string {
  return `/avatar/${kind}/${id}`
}
