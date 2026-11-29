/** Тест-панель (только RESHAPS_ADMIN_IDS — сервер проверяет каждый вызов). */
import { useEffect, useState } from 'react'
import { BottomSheet } from '../../../components/BottomSheet.tsx'
import { etherApi } from '../../../lib/etherApi.ts'
import { hapticNotification, hapticSelect } from '../../../lib/telegram.ts'
import { leftLabel } from './format.ts'
import s from './admin.module.css'

type AdminState = {
  flags: { key: string; label: string; on: boolean }[]
  notices: string[]
  testPosts: number
  posts: { id: string; text: string; kind: string; leftMs: number; burns: number; test: boolean; mine: boolean }[]
}

const NOTICE_LABEL: Record<string, string> = { extend: 'Продлили', saver: 'Тебя спас', burn: 'Сожгли', reactions: 'Реакции', comment: 'Коммент', expire: 'Скоро исчезнет' }

export function AdminPanel({ onClose, onChanged, toast }: { onClose: () => void; onChanged: () => void; toast: (m: string, t?: 'success' | 'error') => void }) {
  const [st, setSt] = useState<AdminState | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [armClear, setArmClear] = useState(false)

  useEffect(() => {
    etherApi<AdminState>('/api/ether/admin').then((r) => {
      setSt(r)
      setSel(r.posts[0]?.id ?? null)
    }).catch(() => toast('Нет доступа', 'error'))
  }, [toast])

  const run = async (body: Record<string, unknown>, done?: string) => {
    if (busy) return
    hapticSelect()
    setBusy(true)
    try {
      const r = await etherApi<AdminState>('/api/ether/admin', body, 'POST')
      setSt(r)
      if (!sel || !r.posts.some((p) => p.id === sel)) setSel(r.posts[0]?.id ?? null)
      hapticNotification('success')
      if (done) toast(done, 'success')
      onChanged()
    } catch {
      hapticNotification('error')
      toast('Не вышло', 'error')
    } finally {
      setBusy(false)
    }
  }
  const onPost = (body: Record<string, unknown>, done?: string) => (sel ? run({ ...body, id: sel }, done) : toast('Выбери пост', 'error'))

  return (
    <BottomSheet open title="Тест-панель" onClose={onClose}>
      <div className={s.wrap} data-testid="admin-panel">
        {!st ? <div className={s.skel} /> : (
          <>
            <div className={s.head}>Пост</div>
            <div className={s.group}>
              {st.posts.slice(0, 6).map((p) => (
                <button key={p.id} type="button" className={`${s.row} ${sel === p.id ? s.rowOn : ''}`} onClick={() => { hapticSelect(); setSel(p.id) }}>
                  <span className={s.radio} aria-hidden />
                  <span className={s.rowText}>{p.text || '—'}</span>
                  <span className={s.rowMeta}>{p.kind === 'anon' ? 'анон' : p.kind === 'channel' ? 'канал' : 'юзер'}{p.test ? ' · тест' : ''} · {leftLabel(p.leftMs)}</span>
                </button>
              ))}
              {!st.posts.length ? <div className={s.empty}>Живых постов нет — создай ниже</div> : null}
            </div>

            <div className={s.head}>Время</div>
            <div className={s.chips}>
              <button type="button" onClick={() => void onPost({ action: 'shift', minutes: -60 })}>⏪ −60 мин</button>
              <button type="button" onClick={() => void onPost({ action: 'shift', minutes: -10 })}>−10</button>
              <button type="button" onClick={() => void onPost({ action: 'shift', minutes: 10 })}>+10</button>
              <button type="button" onClick={() => void onPost({ action: 'shift', minutes: 60 })}>+60 мин ⏩</button>
            </div>
            <div className={s.chips}>
              {[1, 5, 9, 15, 30, 120].map((m) => (
                <button key={m} type="button" data-testid={`admin-left-${m}`} onClick={() => void onPost({ action: 'setLeft', minutes: m }, `Осталось ${m} мин`)}>осталось {m < 60 ? `${m} мин` : `${m / 60} ч`}</button>
              ))}
            </div>

            <div className={s.head}>Реакции и время без звёзд</div>
            <div className={s.chips}>
              <button type="button" onClick={() => void onPost({ action: 'react', side: 'pos', n: 10 })}>+10 ❤️🔥😂👍</button>
              <button type="button" onClick={() => void onPost({ action: 'react', side: 'neg', n: 10 })}>+10 👎🤡💩</button>
              <button type="button" className={s.ok} onClick={() => void onPost({ action: 'extend', hours: 1 }, '+1 ч')}>⭐ +1 ч</button>
              {[30, 45, 50].map((m) => (
                <button key={m} type="button" className={s.danger} onClick={() => void onPost({ action: 'burn', minutes: m }, `−${m} мин`)}>🔥 −{m}</button>
              ))}
              <button type="button" onClick={() => void onPost({ action: 'resetBurns' }, 'Лимит сжигания сброшен')}>Сброс сжиганий</button>
              <button type="button" onClick={() => void run({ action: 'resetBurns' }, 'Сброшено у всех')}>…у всех</button>
            </div>

            <div className={s.head}>Создать</div>
            <div className={s.chips}>
              <button type="button" data-testid="admin-seed-anon" onClick={() => void run({ action: 'seed', kind: 'anon' }, 'Анонимный пост')}>Аноним</button>
              <button type="button" onClick={() => void run({ action: 'seed', kind: 'channel' }, 'Пост канала')}>Канал</button>
              <button type="button" onClick={() => void run({ action: 'seed', kind: 'image', n: 1 }, 'Пост с фото')}>Фото</button>
              <button type="button" onClick={() => void run({ action: 'seed', kind: 'image', n: 3 }, 'Альбом')}>Альбом</button>
              <button type="button" data-testid="admin-seed-poll" onClick={() => void run({ action: 'seed', kind: 'poll' }, 'Опрос')}>Опрос</button>
            </div>

            <div className={s.head}>Уведомления (в приложении + в боте)</div>
            <div className={s.chips}>
              {st.notices.map((k) => (
                <button key={k} type="button" onClick={() => void run({ action: 'notify', kind: k }, 'Отправлено')}>{NOTICE_LABEL[k] ?? k}</button>
              ))}
            </div>

            <div className={s.head}>Флаги (до перезапуска)</div>
            <div className={s.group}>
              {st.flags.map((f) => (
                <label key={f.key} className={s.row}>
                  <span className={s.rowText}>{f.label}</span>
                  <input type="checkbox" className={s.switch} checked={f.on} onChange={(e) => void run({ action: 'flag', key: f.key, on: e.target.checked })} />
                </label>
              ))}
            </div>

            <button
              type="button"
              className={`${s.clear} ${armClear ? s.clearArmed : ''}`}
              data-testid="admin-clear"
              onClick={() => {
                if (!armClear) {
                  setArmClear(true)
                  window.setTimeout(() => setArmClear(false), 3000)
                  return
                }
                setArmClear(false)
                void run({ action: 'clear' }, 'Тестовые данные удалены')
              }}
            >
              {armClear ? 'Точно удалить?' : `Очистить тестовые данные (${st.testPosts})`}
            </button>
            <p className={s.note}>Удаляет только тестовые посты, фейковые реакции и сжигания. Настоящие посты не трогает.</p>
          </>
        )}
      </div>
    </BottomSheet>
  )
}
