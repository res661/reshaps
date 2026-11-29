/** Опрос как в Telegram: анонимный, один вариант, результаты после голоса. */
import { Check } from 'lucide-react'
import { useState } from 'react'
import type { EtherPost, EtherState, FeedSort } from '../../../lib/etherApi.ts'
import { etherApi } from '../../../lib/etherApi.ts'
import { hapticImpact, hapticNotification } from '../../../lib/telegram.ts'
import { useToast } from '../../../components/useToast.ts'
import s from './pulse.module.css'

export function votesWord(n: number) {
  const a = n % 100
  const b = n % 10
  if (a > 10 && a < 20) return 'голосов'
  if (b === 1) return 'голос'
  if (b > 1 && b < 5) return 'голоса'
  return 'голосов'
}

/** Проценты как в Telegram: целые, в сумме 100 (метод наибольшего остатка). */
export function pollPercents(counts: number[]) {
  const total = counts.reduce((a, b) => a + b, 0)
  if (!total) return counts.map(() => 0)
  const raw = counts.map((c) => (c * 100) / total)
  const out = raw.map(Math.floor)
  let rest = 100 - out.reduce((a, b) => a + b, 0)
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0])
  for (const [, i] of order) {
    if (rest <= 0) break
    if (counts[i]! > 0) {
      out[i]!++
      rest--
    }
  }
  return out
}

export function Poll({ post, sort, onChange }: { post: EtherPost; sort: FeedSort; onChange: (s: EtherState) => void }) {
  const poll = post.poll!
  const { showToast } = useToast()
  const [pending, setPending] = useState<number | null>(null)
  const voted = poll.mine != null || pending != null
  const shown = poll.results || pending != null
  const counts = poll.options.map((o, i) => (o.count ?? 0) + (pending === i && poll.mine == null ? 1 : 0))
  const total = poll.total + (pending != null && poll.mine == null ? 1 : 0)
  const pct = pollPercents(counts)
  const mine = poll.mine ?? pending

  const vote = async (i: number) => {
    if (voted) return
    hapticImpact('light')
    setPending(i)
    try {
      onChange(await etherApi<EtherState>('/api/ether/vote', { id: post.id, option: i, sort }))
      hapticNotification('success')
    } catch {
      showToast('Голос не засчитан', 'error')
    } finally {
      setPending(null)
    }
  }

  return (
    <div className={s.poll} data-testid="poll">
      <div className={s.pollKind}>Анонимный опрос</div>
      <div className={s.pollList}>
        {poll.options.map((o, i) => (
          <button
            key={i}
            type="button"
            className={`${s.pollOpt} ${shown ? s.pollOptShown : ''} ${mine === i ? s.pollOptMine : ''}`}
            data-testid={`poll-opt-${i}`}
            disabled={voted}
            onClick={() => void vote(i)}
          >
            {shown ? (
              <span className={s.pollPct}>{pct[i]}%</span>
            ) : (
              <span className={s.pollRadio} aria-hidden />
            )}
            <span className={s.pollBody}>
              <span className={s.pollText}>
                {o.text}
                {mine === i ? <span className={s.pollCheck}><Check size={10} strokeWidth={3.5} /></span> : null}
              </span>
              {shown ? <span className={s.pollBar}><i style={{ width: `${Math.max(2, pct[i]!)}%` }} /></span> : null}
            </span>
          </button>
        ))}
      </div>
      <div className={s.pollTotal}>{total ? `${total} ${votesWord(total)}` : 'Пока нет голосов'}</div>
    </div>
  )
}
