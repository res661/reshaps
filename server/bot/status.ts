/**
 * Статус в имени: «Рес · 🚗 в дороге». Имя меняем только когда пользователь сам выбрал статус,
 * и возвращаем настоящее при снятии, по таймеру или при отключении.
 */
import type { NameStatus, Owner } from '../db.ts'
import { db, save } from '../db.ts'
import { tg, tgSafe } from '../tg.ts'

export const LAST_NAME_MAX = 64

export function statusSuffix(emoji: string, text: string) {
  return `· ${emoji ? `${emoji} ` : ''}${text}`.trim()
}

export function composeLastName(originalLast: string, emoji: string, text: string) {
  return [originalLast, statusSuffix(emoji, text)].filter(Boolean).join(' ')
}

async function currentNames(owner: Owner): Promise<{ first: string; last: string } | null> {
  if (!owner.connectionId) return null
  const bc = await tgSafe<any>('getBusinessConnection', { business_connection_id: owner.connectionId })
  if (!bc?.user) return null
  return { first: bc.user.first_name ?? owner.name, last: bc.user.last_name ?? '' }
}

export type StatusError = 'not_connected' | 'no_right' | 'too_long' | 'empty' | 'failed'

export async function setStatus(owner: Owner, emoji: string, text: string, minutes?: number | 'morning'): Promise<StatusError | null> {
  emoji = emoji.trim().slice(0, 16)
  text = text.trim().replace(/\s+/g, ' ')
  if (!text && !emoji) return 'empty'
  if (!owner.connected || !owner.connectionId) return 'not_connected'
  if (!owner.rights.canEditName) {
    // право могли включить только что — перепроверяем у Telegram
    const bc = await tgSafe<any>('getBusinessConnection', { business_connection_id: owner.connectionId })
    if (!bc?.rights?.can_edit_name) return 'no_right'
    owner.rights.canEditName = true
    save()
  }
  let original = owner.status?.original
  if (!original) {
    const names = await currentNames(owner)
    if (!names) return 'failed'
    original = names
  }
  const last = composeLastName(original.last, emoji, text)
  if (last.length > LAST_NAME_MAX) return 'too_long'
  try {
    await tg('setBusinessAccountName', { business_connection_id: owner.connectionId, first_name: original.first, last_name: last })
  } catch (e) {
    console.warn('[status]', (e as Error).message)
    return /RIGHT|FORBIDDEN|not enough/i.test((e as Error).message) ? 'no_right' : 'failed'
  }
  let until: number | undefined
  if (minutes === 'morning') {
    const d = new Date()
    d.setHours(8, 0, 0, 0)
    if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1)
    until = d.getTime()
  } else if (typeof minutes === 'number' && minutes > 0) until = Date.now() + Math.min(minutes, 7 * 24 * 60) * 60_000
  owner.status = { emoji, text, until, setAt: Date.now(), original } satisfies NameStatus
  save()
  return null
}

export async function clearStatus(owner: Owner): Promise<boolean> {
  const st = owner.status
  if (!st) return true
  let ok = false
  if (owner.connectionId)
    ok = Boolean(
      await tgSafe('setBusinessAccountName', {
        business_connection_id: owner.connectionId,
        first_name: st.original.first,
        last_name: st.original.last,
      }),
    )
  owner.status = undefined
  save()
  return ok
}

export function rememberCustom(owner: Owner, emoji: string, text: string) {
  const list = (owner.recentStatuses ?? []).filter((s) => !(s.emoji === emoji && s.text === text))
  owner.recentStatuses = [{ emoji, text }, ...list].slice(0, 8)
  save()
}

/** Таймеры статусов — вызывается из планировщика */
export async function expireStatuses(now = Date.now()) {
  for (const owner of Object.values(db.owners)) if (owner.status?.until && owner.status.until <= now) await clearStatus(owner)
}
