/**
 * Статус: живёт только внутри Reshaps и подставляется в автоответ.
 * Имя в Telegram мы больше не меняем. Если раньше статус был дописан в фамилию,
 * один раз возвращаем настоящее имя (restoreLegacyNames).
 */
import type { Owner } from '../db.ts'
import { db, save } from '../db.ts'
import { tgSafe } from '../tg.ts'

export const STATUS_MAX = 64

export type StatusError = 'too_long' | 'empty'

export function setStatus(owner: Owner, emoji: string, text: string, minutes?: number | 'morning'): StatusError | null {
  emoji = emoji.trim().slice(0, 16)
  text = text.trim().replace(/\s+/g, ' ')
  if (!text && !emoji) return 'empty'
  if (`${emoji} ${text}`.trim().length > STATUS_MAX) return 'too_long'
  let until: number | undefined
  if (minutes === 'morning') {
    const d = new Date()
    d.setHours(8, 0, 0, 0)
    if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1)
    until = d.getTime()
  } else if (typeof minutes === 'number' && minutes > 0) until = Date.now() + Math.min(minutes, 7 * 24 * 60) * 60_000
  owner.status = { emoji, text, until, setAt: Date.now() }
  save()
  return null
}

export function clearStatus(owner: Owner) {
  if (!owner.status) return
  owner.status = undefined
  save()
}

export function rememberCustom(owner: Owner, emoji: string, text: string) {
  const list = (owner.recentStatuses ?? []).filter((s) => !(s.emoji === emoji && s.text === text))
  owner.recentStatuses = [{ emoji, text }, ...list].slice(0, 8)
  save()
}

export async function expireStatuses(now = Date.now()) {
  for (const owner of Object.values(db.owners)) if (owner.status?.until && owner.status.until <= now) clearStatus(owner)
}

const LEGACY = ['в дороге', 'играю', 'сплю', 'работаю']

/** Убираем «· 🚗 в дороге» из фамилии, который ставила прошлая версия */
export async function restoreLegacyNames() {
  for (const owner of Object.values(db.owners)) {
    const st = owner.status as (Owner['status'] & { original?: { first: string; last: string } }) | undefined
    if (owner.nameRestored || !owner.connectionId) continue
    const bc = await tgSafe<any>('getBusinessConnection', { business_connection_id: owner.connectionId })
    if (!bc?.user) continue
    const first: string = bc.user.first_name ?? ''
    const last: string = bc.user.last_name ?? ''
    const known = [
      ...(st ? [`${st.emoji} ${st.text}`.trim()] : []),
      ...(owner.recentStatuses ?? []).map((r) => `${r.emoji} ${r.text}`.trim()),
      ...LEGACY.map((t) => t),
    ]
    let target: { first: string; last: string } | null = null
    if (st?.original) target = st.original
    else {
      const m = last.match(/^(.*?)\s*·\s*(.+)$/)
      if (m && known.some((k) => m[2].trim().endsWith(k) || k.endsWith(m[2].trim()))) target = { first, last: m[1].trim() }
    }
    if (target && (target.first !== first || target.last !== last)) {
      const ok = await tgSafe('setBusinessAccountName', { business_connection_id: owner.connectionId, first_name: target.first || first, last_name: target.last })
      console.log('[status] legacy name restore:', ok ? 'ok' : 'failed')
      if (!ok) continue
    }
    if (st?.original) delete st.original
    owner.nameRestored = true
    save()
  }
}
