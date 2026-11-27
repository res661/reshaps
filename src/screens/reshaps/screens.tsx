import { BellRing, Bookmark } from 'lucide-react'
import { useState } from 'react'
import { BottomSheet } from '../../components/BottomSheet.tsx'
import { Button } from '../../components/Button.tsx'
import { Cell } from '../../components/Cell.tsx'
import { Chips } from '../../components/Chips.tsx'
import { Input } from '../../components/Input.tsx'
import type { AppState } from '../../lib/api.ts'
import { fmtWhen } from '../../lib/api.ts'
import { isTelegramEnv, showPopup, useMainButton } from '../../lib/telegram.ts'
import type { Act, Nav } from './Reshaps.tsx'
import styles from './reshaps.module.css'
import { Empty, Group, LargeHeader, NewButton } from './ui.tsx'

type Props = { data: AppState; act: Act; nav: Nav }

function SingleChips({ items, value, onChange }: { items: Array<{ id: string; label: string }>; value: string; onChange: (v: string) => void }) {
  return (
    <Chips
      items={items}
      value={[value]}
      onChange={(next) => {
        const picked = next.find((x) => x !== value)
        if (picked) onChange(picked)
      }}
    />
  )
}

/** Шторка создания: в Telegram главная кнопка — MainButton, в браузере — обычная */
function CreateSheet({
  open,
  title,
  action,
  valid,
  onClose,
  onSubmit,
  children,
  idle,
}: {
  idle?: { text: string; onClick: () => void } | null
  open: boolean
  title: string
  action: string
  valid: boolean
  onClose: () => void
  onSubmit: () => void
  children: React.ReactNode
}) {
  useMainButton({
    text: open ? action : idle?.text ?? '',
    visible: open || Boolean(idle),
    enabled: open ? valid : true,
    onClick: () => {
      if (open) {
        if (valid) onSubmit()
      } else idle?.onClick()
    },
  })
  return (
    <BottomSheet open={open} title={title} onClose={onClose}>
      <div className={styles.sheetBody}>
        {children}
        {!isTelegramEnv() ? (
          <Button disabled={!valid} onClick={onSubmit}>
            {action}
          </Button>
        ) : null}
      </div>
    </BottomSheet>
  )
}

// ---------- Напоминания ----------

const WHEN = [
  { id: '15м', label: '15м' },
  { id: '1ч', label: '1ч' },
  { id: '3ч', label: '3ч' },
  { id: 'вечером', label: 'Вечер' },
  { id: 'завтра', label: 'Завтра' },
  { id: 'custom', label: 'Своё' },
]

const SNOOZE: Array<[string, number | string]> = [
  ['+15м', 15],
  ['+1ч', 60],
  ['Завтра', 'tm'],
]

/** Быстрое добавление на одном экране: текст → чип времени → «Напомнить» */
export function Reminders({ data, act }: Props) {
  const [text, setText] = useState('')
  const [when, setWhen] = useState('1ч')
  const [touched, setTouched] = useState(false)
  const [custom, setCustom] = useState('')
  const [busy, setBusy] = useState(false)
  const valid = text.trim().length > 0 && (when !== 'custom' || custom.trim().length > 0)
  const submit = async () => {
    if (!valid || busy) return
    setBusy(true)
    const ok = await act('/api/reminder', { text, when: when === 'custom' ? custom : when, auto: !touched }, 'Напоминание поставлено')
    setBusy(false)
    if (ok) {
      setText('')
      setCustom('')
      setTouched(false)
      setWhen('1ч')
    }
  }
  useMainButton({ text: 'Напомнить', visible: text.trim().length > 0, enabled: valid, loading: busy, onClick: () => void submit() })
  return (
    <div className={styles.page}>
      <LargeHeader title="Напоминания" />
      <div className={styles.card}>
        <div className={styles.quick}>
          <input
            className={styles.quickInput}
            value={text}
            placeholder="Позвонить маме завтра в 9"
            enterKeyHint="done"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit()
            }}
          />
          <SingleChips
            items={WHEN}
            value={when}
            onChange={(v) => {
              setWhen(v)
              setTouched(true)
            }}
          />
          {when === 'custom' ? <Input value={custom} placeholder="18:30, 45м, пт 12:00" onChange={setCustom} /> : null}
        </div>
      </div>
      <p className={styles.groupFooter}>Время можно написать прямо в тексте: «через 2ч», «завтра в 9», «вечером»</p>
      {!isTelegramEnv() && text.trim() ? (
        <Button disabled={!valid} onClick={() => void submit()}>
          Напомнить
        </Button>
      ) : null}
      <Group title={data.reminders.length ? 'Скоро' : undefined}>
        {data.reminders.length ? (
          data.reminders.map((r) => (
            <div key={r.id} className={styles.remRow}>
              <div className={styles.remHead}>
                <span className={styles.remText}>{r.text}</span>
                <span className={styles.remWhen}>{fmtWhen(r.dueAt)}</span>
              </div>
              <div className={styles.remChips}>
                {SNOOZE.map(([label, v]) => (
                  <button
                    key={label}
                    type="button"
                    className={styles.miniChip}
                    onClick={() => void act(`/api/reminder/${r.id}`, { action: 'snooze', minutes: v === 'tm' ? undefined : v, to: v === 'tm' ? 'tm' : undefined }, 'Перенёс')}
                  >
                    {label}
                  </button>
                ))}
                <button type="button" className={`${styles.miniChip} ${styles.miniDone}`} onClick={() => void act(`/api/reminder/${r.id}`, { action: 'done' }, 'Готово')}>
                  ✓ Готово
                </button>
              </div>
            </div>
          ))
        ) : (
          <Empty icon={<BellRing size={34} />} title="Нет напоминаний" text="Напиши, что напомнить, и выбери время" />
        )}
      </Group>
    </div>
  )
}

// ---------- Сохранённое ----------

const TAG_LABEL: Record<string, string> = { важное: '⭐ Важное', идеи: '💡 Идеи', ссылки: '🔗 Ссылки', покупки: '🛒 Покупки' }

export function Notes({ data, act }: Props) {
  const [filter, setFilter] = useState('all')
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [tag, setTag] = useState('важное')
  const tags = [...new Set(data.notes.map((n) => n.tag).filter(Boolean))]
  const list = filter === 'all' ? data.notes : data.notes.filter((n) => n.tag === filter)
  return (
    <div className={styles.page}>
      <LargeHeader title="Сохранённое" onAdd={() => setOpen(true)} />
      <NewButton onClick={() => setOpen(true)}>Сохранить заметку</NewButton>
      {tags.length ? (
        <SingleChips
          items={[{ id: 'all', label: 'Все' }, ...tags.map((t) => ({ id: t, label: TAG_LABEL[t] ?? `#${t}` }))]}
          value={filter}
          onChange={setFilter}
        />
      ) : null}
      <Group>
        {list.length ? (
          list.map((n) => (
            <Cell
              key={n.id}
              icon={<Bookmark />}
              iconColor="yellow"
              title={n.text}
              subtitle={[n.tag ? TAG_LABEL[n.tag] ?? `#${n.tag}` : '', n.from].filter(Boolean).join(' · ') || undefined}
              value={fmtWhen(n.createdAt)}
              onClick={async () => {
                const choice = await showPopup({
                  message: n.text.slice(0, 250),
                  buttons: [
                    { id: 'copy', type: 'default', text: 'Скопировать' },
                    { id: 'delete', type: 'destructive', text: 'Удалить' },
                    { id: 'cancel', type: 'cancel' },
                  ],
                })
                if (choice === 'copy') void navigator.clipboard?.writeText(n.text)
                if (choice === 'delete') void act(`/api/note/${n.id}`, { action: 'delete' }, 'Удалено')
              }}
            />
          ))
        ) : (
          <Empty icon={<Bookmark size={34} />} title="Пока пусто" text="Перешли сообщение боту и нажми «Сохранить»" />
        )}
      </Group>
      <CreateSheet
        open={open}
        title="Сохранить"
        action="Сохранить"
        valid={text.trim().length > 0}
        onClose={() => setOpen(false)}
        onSubmit={async () => {
          await act('/api/note', { text, tag }, 'Сохранено')
          setText('')
          setOpen(false)
        }}
      >
        <Input value={text} placeholder="Текст, ссылка, адрес" onChange={setText} />
        <SingleChips items={Object.entries(TAG_LABEL).map(([id, label]) => ({ id, label }))} value={tag} onChange={setTag} />
      </CreateSheet>
    </div>
  )
}
