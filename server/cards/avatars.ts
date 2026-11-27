/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Аватарки для карточек. Берём самую маленькую версию фото профиля (≈160 px) только у тех,
 * кто сам нажал кнопку на карточке (или автора карточки). Держим в памяти не дольше 24 часов,
 * на диск не пишем. Нет фото или оно скрыто настройками приватности — рисуем букву.
 */
import { tgDownload, tgSafe } from '../tg.ts'
import { canvasLib } from './render.ts'

const TTL = 24 * 3600_000
const MISS_TTL = 6 * 3600_000
const MAX = 400
const cache = new Map<number, { img: any | null; key: string; at: number }>()
const pending = new Map<number, Promise<any | null>>()

function prune() {
  const now = Date.now()
  for (const [k, v] of cache) if (now - v.at > (v.img ? TTL : MISS_TTL)) cache.delete(k)
  while (cache.size > MAX) cache.delete(cache.keys().next().value as number)
}

async function load(userId: number): Promise<any | null> {
  const lib = await canvasLib()
  if (!lib) return null
  const photos = await tgSafe<any>('getUserProfilePhotos', { user_id: userId, limit: 1 })
  const sizes: any[] = photos?.photos?.[0] ?? []
  if (!sizes.length) return null
  const small = sizes.find((s) => s.width >= 150) ?? sizes[sizes.length - 1]
  const file = await tgSafe<any>('getFile', { file_id: small.file_id })
  if (!file?.file_path) return null
  const buf = await tgDownload(file.file_path)
  if (!buf) return null
  try {
    const img = await lib.loadImage(buf)
    return { img, key: small.file_unique_id ?? '' }
  } catch {
    return null
  }
}

/** Картинка аватара (или null). Один запрос на пользователя за раз */
export async function avatarOf(userId: number): Promise<any | null> {
  if (!userId || userId < 0) return null
  prune()
  const hit = cache.get(userId)
  if (hit) return hit.img
  let p = pending.get(userId)
  if (!p) {
    p = load(userId)
      .then((r) => {
        cache.set(userId, { img: r?.img ?? null, key: r?.key ?? '', at: Date.now() })
        return r?.img ?? null
      })
      .catch(() => null)
      .finally(() => pending.delete(userId))
    pending.set(userId, p)
  }
  return p
}

/** Версия аватарки для ключа кэша картинки: меняется, когда человек сменил фото */
export function avatarKey(userId: number): string {
  const hit = cache.get(userId)
  return hit ? (hit.img ? hit.key || 'p' : '-') : '?'
}

/** «Удалить всё»: забыть аватарку человека сразу */
export function forgetAvatar(userId: number) {
  cache.delete(userId)
}

/** Только для тестов: подставить картинку */
export function _setAvatar(userId: number, img: any) {
  cache.set(userId, { img, key: `t${userId}`, at: Date.now() })
}
