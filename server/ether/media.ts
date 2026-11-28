/** Фото постов Рестайма. Токен не используется. */
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import { MAX_PHOTO } from './types.ts'

const TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
}

function roots() {
  const dir = process.env.RESHAPS_ETHER_DATA
    ? resolve(process.env.RESHAPS_ETHER_DATA)
    : process.env.RESHAPS_PULSE_DATA
      ? resolve(process.env.RESHAPS_PULSE_DATA)
      : resolve(process.env.RESHAPS_SWIPE_DATA || resolve(process.cwd(), 'data'))
  return join(dir, 'ether-media')
}

export function etherMediaPath(name: string) {
  return join(roots(), name)
}

export function etherMediaUrl(name: string) {
  return `/ether-media/${name}`
}

function sniff(buf: Buffer): string | undefined {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8) return '.jpg'
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e) return '.png'
  if (buf.length >= 12 && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return '.webp'
  return undefined
}

export function saveEtherPhoto(buf: Buffer): string {
  const ext = sniff(buf)
  if (!ext) throw Object.assign(new Error('bad_photo'), { code: 400 })
  if (buf.length > MAX_PHOTO) throw Object.assign(new Error('too_large'), { code: 400 })
  const name = `${Date.now().toString(36)}_${randomBytes(4).toString('hex')}${ext}`
  mkdirSync(roots(), { recursive: true })
  writeFileSync(etherMediaPath(name), buf)
  return etherMediaUrl(name)
}

export function validPhotoUrl(url?: string): url is string {
  if (!url) return false
  const m = url.match(/^\/ether-media\/([A-Za-z0-9._-]+)$/)
  if (!m) return false
  return existsSync(etherMediaPath(m[1]))
}

export function serveEtherMedia(res: ServerResponse, urlPath: string) {
  const name = decodeURIComponent(urlPath.replace(/^\/ether-media\//, '')).replace(/\\/g, '/')
  if (name.includes('/') || name.includes('..') || !/^[A-Za-z0-9._-]+$/.test(name)) {
    res.writeHead(404)
    return res.end()
  }
  const file = resolve(etherMediaPath(name))
  if (!file.startsWith(resolve(roots())) || !existsSync(file)) {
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

export async function readRaw(req: IncomingMessage, max = MAX_PHOTO): Promise<Buffer> {
  const chunks: Buffer[] = []
  let n = 0
  for await (const c of req) {
    n += (c as Buffer).length
    if (n > max) throw Object.assign(new Error('too_large'), { code: 400 })
    chunks.push(c as Buffer)
  }
  return Buffer.concat(chunks)
}
