/** Внутриприложенческие уведомления Рестайма. */
import { Clock, Flame, Heart, MessageCircle, Star } from 'lucide-react'
import { BottomSheet } from '../../../components/BottomSheet.tsx'
import type { EtherNotice } from '../../../lib/etherApi.ts'
import s from './pulse.module.css'

function iconOf(kind: EtherNotice['kind']) {
  if (kind === 'burn') return Flame
  if (kind === 'extend') return Star
  if (kind === 'comment') return MessageCircle
  if (kind === 'reactions') return Heart
  return Clock
}

function kindClass(kind: EtherNotice['kind']) {
  if (kind === 'burn') return s.nkBurn
  if (kind === 'extend') return s.nkExtend
  if (kind === 'comment') return s.nkComment
  if (kind === 'reactions') return s.nkReact
  return s.nkExpire
}

function when(at: number) {
  const sec = Math.max(0, Math.floor((Date.now() - at) / 1000))
  if (sec < 45) return 'только что'
  if (sec < 3600) return `${Math.floor(sec / 60)} мин назад`
  if (sec < 86400) return `${Math.floor(sec / 3600)} ч назад`
  return `${Math.floor(sec / 86400)} дн назад`
}

export function NoticesSheet({
  open,
  notices,
  onClose,
}: {
  open: boolean
  notices: EtherNotice[]
  onClose: () => void
}) {
  return (
    <BottomSheet open={open} title="Уведомления" onClose={onClose}>
      <div className={s.noticeList} data-testid="notices">
        {!notices.length ? <p className={s.hint}>Пока тихо. Здесь появятся продления, сжигания и комментарии к твоим постам.</p> : null}
        {notices.map((n) => {
          const Icon = iconOf(n.kind)
          return (
            <div key={n.id} className={`${s.noticeRow} ${n.read ? '' : s.noticeNew}`}>
              <span className={`${s.noticeIcon} ${kindClass(n.kind)}`}>
                <Icon size={16} strokeWidth={1.8} />
              </span>
              <span className={s.body}>
                <span className={s.noticeText}>{n.text}</span>
                <span className={s.meta}>{when(n.at)}</span>
              </span>
            </div>
          )
        })}
      </div>
    </BottomSheet>
  )
}
