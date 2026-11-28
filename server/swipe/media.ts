import { createReadStream, existsSync, writeFileSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { tg, tgDownload } from '../tg.ts'
import { MEDIA_DIR } from './store.ts'

const TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
}

export function mediaUrl(name: string): string {
  return `/swipe-media/${name}`
}

export function mediaPath(name: string): string {
  return join(MEDIA_DIR, name)
}

/** Скачать файл Telegram и сохранить под безопасным именем. Путь с токеном нигде не логируется. */
export async function saveTelegramFile(fileId: string, name: string): Promise<string | undefined> {
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return undefined
  try {
    const file = await tg<{ file_path?: string }>('getFile', { file_id: fileId })
    if (!file.file_path) return undefined
    const buf = await tgDownload(file.file_path, 2_000_000)
    if (!buf) return undefined
    const ext = extname(file.file_path).toLowerCase() || '.jpg'
    const final = name.endsWith(ext) ? name : name.replace(/\.[a-z0-9]+$/i, '') + (TYPES[ext] ? ext : '.jpg')
    writeFileSync(mediaPath(final), buf)
    return mediaUrl(final)
  } catch (err) {
    console.warn('[swipe] file', (err as Error).message)
    return undefined
  }
}

export function serveSwipeMedia(res: ServerResponse, urlPath: string) {
  const name = decodeURIComponent(urlPath.replace(/^\/swipe-media\//, '')).replace(/\\/g, '/')
  if (name.includes('/') || name.includes('..') || !/^[A-Za-z0-9._-]+$/.test(name)) {
    res.writeHead(404)
    return res.end()
  }
  const file = resolve(mediaPath(name))
  if (!file.startsWith(resolve(MEDIA_DIR)) || !existsSync(file)) {
    res.writeHead(404)
    return res.end()
  }
  const ext = extname(file).toLowerCase()
  res.writeHead(200, {
    'content-type': TYPES[ext] ?? 'application/octet-stream',
    'cache-control': 'public, max-age=86400',
  })
  createReadStream(file).pipe(res)
}
