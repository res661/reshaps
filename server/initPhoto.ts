/** photo_url из проверенного initData. Не логируем. */

const photos = new Map<number, string>()

export function safePhotoUrl(url?: string): string | undefined {
  if (!url) return undefined
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:') return undefined
    const host = u.hostname.toLowerCase()
    const ok =
      host === 't.me' ||
      host.endsWith('.telegram.org') ||
      host === 'telegram.org' ||
      host.endsWith('.telegram-cdn.org') ||
      host === 'telegram-cdn.org' ||
      host.endsWith('.telesco.pe')
    if (!ok) return undefined
    return url.slice(0, 500)
  } catch {
    return undefined
  }
}

export function setInitPhoto(id: number, url?: string) {
  const safe = safePhotoUrl(url)
  if (safe) photos.set(id, safe)
}

export function getInitPhoto(id: number): string | undefined {
  return photos.get(id)
}
