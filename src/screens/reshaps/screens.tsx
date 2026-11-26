import { BellRing, Bookmark, CircleCheckBig, FolderKanban, Handshake, Package, Plus, Send, Trash2, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { BottomSheet } from '../../components/BottomSheet.tsx'
import { Button } from '../../components/Button.tsx'
import { Cell } from '../../components/Cell.tsx'
import { Chips } from '../../components/Chips.tsx'
import { Input } from '../../components/Input.tsx'
import { Skeleton } from '../../components/Skeleton.tsx'
import type { AppState, CardItem, ViewResult } from '../../lib/api.ts'
import { api, fmtWhen } from '../../lib/api.ts'
import { canShareMessage, isTelegramEnv, shareMessage, showConfirm, showPopup, switchInline, useMainButton } from '../../lib/telegram.ts'
import type { Act, Nav } from './Reshaps.tsx'
import styles from './reshaps.module.css'
import { ActionRow, CheckMark, Empty, Group, LargeHeader, NewButton, Progress } from './ui.tsx'

type Props = { data: AppState; act: Act; nav: Nav }

const ORDER_ICONS = ['📥', '🛠', '✅', '🏁']
const TASK_ICONS = ['🆕', '🛠', '✅']

/** Отправить живую карточку: сначала готовое сообщение с кнопками (shareMessage), иначе инлайн-режим */
async function share(data: AppState, id: string) {
  if (canShareMessage()) {
    try {
      const { id: msgId } = await api<{ id: string }>(`/api/prepare/${id}`, {})
      await shareMessage(msgId)
      return
    } catch {
      /* ниже — запасной путь */
    }
  }
  switchInline(`#${id}`, `https://t.me/${data.bot}`)
}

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

// ---------- Договорились ----------

const DEAL_LABEL: Record<string, string> = {
  pending: '⏳ Ждём',
  agreed: '🤝 Да',
  due: '⏰ Срок',
  done: '✔️ Готово',
}

export function Deals({ data, act, nav }: Props) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const submit = async () => {
    const next = await act('/api/deal', { text })
    if (next?.created) {
      setOpen(false)
      setText('')
      nav.push({ name: 'deal', id: next.created })
    }
  }
  return (
    <div className={styles.page}>
      <LargeHeader title="Договорились" onAdd={() => setOpen(true)} />
      <NewButton onClick={() => setOpen(true)}>Новая договорённость</NewButton>
      <Group>
        {data.deals.length ? (
          data.deals.map((d) => (
            <Cell
              key={d.id}
              icon={<Handshake />}
              iconColor={d.status === 'done' ? 'grey' : 'blue'}
              title={d.text}
              subtitle={d.partner ?? undefined}
              value={DEAL_LABEL[d.status]}
              chevron
              onClick={() => nav.push({ name: 'deal', id: d.id })}
            />
          ))
        ) : (
          <Empty icon={<Handshake size={34} />} title="Пока пусто" text="Нажми «+» и отправь карточку второй стороне" />
        )}
      </Group>
      <CreateSheet idle={data.deals.length ? null : { text: 'Новая договорённость', onClick: () => setOpen(true) }} open={open} title="Договорённость" action="Создать" valid={text.trim().length > 0} onClose={() => setOpen(false)} onSubmit={() => void submit()}>
        <Input value={text} placeholder="Верну 500 грн до пт" onChange={setText} />
      </CreateSheet>
    </div>
  )
}

export function DealDetail({ data, act, nav, id }: Props & { id: string }) {
  const d = data.deals.find((x) => x.id === id)
  const status = d?.status ?? 'pending'
  useMainButton({
    text: status === 'pending' ? 'Отправить в чат' : 'Выполнено',
    visible: Boolean(d) && status !== 'done',
    onClick: () => {
      if (!d) return
      if (status === 'pending') void share(data, d.id)
      else void act(`/api/deal/${d.id}`, { action: 'done' }, 'Отмечено')
    },
  })
  if (!d) return <Missing nav={nav} />
  const step = status === 'pending' ? 0 : 1
  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <div className={styles.statusHero}>
          <span className={styles.kind}>Договорились</span>
          <span className={styles.statusTitle}>{d.text}</span>
          <div className={styles.statusLine}>
            <span>{{ pending: '⏳ Ждём подтверждения', agreed: '🤝 Договорились', due: '⏰ Срок наступил', done: '✔️ Выполнено' }[status]}</span>
          </div>
          <Progress step={step} total={2} finished={status === 'done'} />
          <span className={styles.meta}>{[d.deadline ? `до ${fmtWhen(d.deadline)}` : '', d.partner ? `с ${d.partner}` : 'вторая сторона ещё не подтвердила'].filter(Boolean).join(' · ')}</span>
        </div>
      </div>
      <Group footer={d.shares ? `Карточка в ${d.shares} ${plural(d.shares, 'чате', 'чатах', 'чатах')} · обновляется сама` : 'Отправь карточку человеку — он нажмёт «Подтверждаю»'}>
        <ActionRow icon={<Send size={20} />} onClick={() => void share(data, d.id)}>
          Отправить в чат
        </ActionRow>
      </Group>
    </div>
  )
}

// ---------- Заказы и дела ----------

export function Cards({ data, act, nav, kind }: Props & { kind: 'order' | 'task' }) {
  const isTask = kind === 'task'
  const list = data.orders.filter((o) => o.kind === kind)
  const active = list.filter((o) => o.step < o.steps.length - 1)
  const done = list.filter((o) => o.step === o.steps.length - 1)
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [price, setPrice] = useState('')
  const [client, setClient] = useState('')
  const [deadline, setDeadline] = useState('')
  const submit = async () => {
    const next = await act('/api/card', { kind, title, price, client, deadline })
    if (next?.created) {
      setOpen(false)
      setTitle('')
      setPrice('')
      setClient('')
      setDeadline('')
      nav.push({ name: 'card', id: next.created })
    }
  }
  const row = (o: CardItem) => (
    <Cell
      key={o.id}
      icon={isTask ? <CircleCheckBig /> : <Package />}
      iconColor={o.step === o.steps.length - 1 ? 'grey' : isTask ? 'green' : 'cyan'}
      title={o.title}
      subtitle={o.clientName ?? undefined}
      value={o.stepName}
      chevron
      onClick={() => nav.push({ name: 'card', id: o.id })}
    />
  )
  return (
    <div className={styles.page}>
      <LargeHeader title={isTask ? 'Дела' : 'Заказы'} onAdd={() => setOpen(true)} />
      <NewButton onClick={() => setOpen(true)}>{isTask ? 'Новое дело' : 'Новый заказ'}</NewButton>
      <Group title={done.length ? 'В работе' : undefined}>
        {active.length ? (
          active.map(row)
        ) : (
          <Empty
            icon={isTask ? <CircleCheckBig size={34} /> : <Package size={34} />}
            title={isTask ? 'Нет дел' : 'Нет заказов'}
            text="Нажми «+», потом «Отправить в чат»"
          />
        )}
      </Group>
      {done.length ? <Group title={isTask ? 'Готово' : 'Сдано'}>{done.map(row)}</Group> : null}
      <CreateSheet
        idle={active.length ? null : { text: isTask ? 'Новое дело' : 'Новый заказ', onClick: () => setOpen(true) }}
        open={open}
        title={isTask ? 'Новое дело' : 'Новый заказ'}
        action="Создать"
        valid={title.trim().length > 0}
        onClose={() => setOpen(false)}
        onSubmit={() => void submit()}
      >
        <Input value={title} placeholder={isTask ? 'Забрать посылку' : 'Логотип для кофейни'} onChange={setTitle} />
        {!isTask ? <Input value={price} placeholder="Цена, например 3000 грн" onChange={setPrice} /> : null}
        {!isTask ? <Input value={client} placeholder="Клиент" onChange={setClient} /> : null}
        <Input value={deadline} placeholder="Срок: пт, завтра 18:00" onChange={setDeadline} />
      </CreateSheet>
    </div>
  )
}

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

function StatusHero({ c }: { c: CardItem }) {
  const isTask = c.kind === 'task'
  const last = c.step === c.steps.length - 1
  return (
    <div className={styles.card}>
      <div className={styles.statusHero}>
        <span className={styles.kind}>{isTask ? 'Дело' : 'Заказ'}</span>
        <span className={styles.statusTitle}>{c.title}</span>
        <div className={styles.statusLine}>
          <span>
            {(isTask ? TASK_ICONS : ORDER_ICONS)[c.step]} {c.stepName}
          </span>
          <span className={styles.meta}>
            {c.step + 1}/{c.steps.length}
          </span>
        </div>
        <Progress step={c.step} total={c.steps.length} finished={last} />
        <span className={styles.meta}>
          {[c.price, c.deadline ? `до ${fmtWhen(c.deadline)}` : '', `обновлено ${fmtWhen(c.updatedAt)}`].filter(Boolean).join(' · ')}
        </span>
      </div>
    </div>
  )
}

export function CardDetail({ data, act, nav, id }: Props & { id: string }) {
  const c = data.orders.find((o) => o.id === id)
  const [noteOpen, setNoteOpen] = useState(false)
  const [note, setNote] = useState(c?.note ?? '')
  const last = c ? c.step === c.steps.length - 1 : true
  useMainButton({
    text: c && !last ? `Дальше: ${c.steps[c.step + 1]}` : '',
    visible: Boolean(c) && !last && !noteOpen,
    onClick: () => c && void act(`/api/order/${c.id}`, { action: 'next' }, c.shares ? 'Обновлено во всех чатах' : 'Статус обновлён'),
  })
  if (!c) return <Missing nav={nav} />
  return (
    <div className={styles.page}>
      <StatusHero c={c} />
      <Group title="Этапы">
        {c.steps.map((s, i) => (
          <Cell key={s} leading={<CheckMark state={i < c.step || (i === c.step && last) ? 'done' : i === c.step ? 'now' : 'todo'} />} title={s} />
        ))}
      </Group>
      <Group title="Заметка для получателя">
        {c.note ? (
          <button type="button" className={styles.actionRow} style={{ color: 'var(--text)', padding: '14px 16px' }} onClick={() => setNoteOpen(true)}>
            <span className={styles.noteText}>{c.note}</span>
          </button>
        ) : (
          <ActionRow icon={<Plus size={20} />} onClick={() => setNoteOpen(true)}>
            Добавить заметку
          </ActionRow>
        )}
      </Group>
      <Group
        footer={
          c.shares
            ? `В ${c.shares} ${plural(c.shares, 'чате', 'чатах', 'чатах')}${c.watchers ? ` · следят ${c.watchers}` : ''} · статус обновляется у всех сам`
            : 'Отправь карточку — человек увидит, как меняется статус'
        }
      >
        <ActionRow icon={<Send size={20} />} onClick={() => void share(data, c.id)}>
          Отправить в чат
        </ActionRow>
        {c.step > 0 ? (
          <ActionRow icon={<Undo2 size={20} />} onClick={() => void act(`/api/order/${c.id}`, { action: 'back' }, 'Вернул на шаг назад')}>
            Вернуть на шаг назад
          </ActionRow>
        ) : null}
        <ActionRow
          danger
          icon={<Trash2 size={20} />}
          onClick={async () => {
            if (await showConfirm('Удалить карточку? В чатах она останется как есть')) {
              await act(`/api/order/${c.id}`, { action: 'delete' }, 'Удалено')
              nav.back()
            }
          }}
        >
          Удалить
        </ActionRow>
      </Group>
      {!last && !isTelegramEnv() ? (
        <Button onClick={() => void act(`/api/order/${c.id}`, { action: 'next' }, 'Статус обновлён')}>Дальше: {c.steps[c.step + 1]}</Button>
      ) : null}
      <CreateSheet
        open={noteOpen}
        title="Заметка"
        action="Сохранить"
        valid
        onClose={() => setNoteOpen(false)}
        onSubmit={async () => {
          await act(`/api/order/${c.id}`, { action: 'note', note }, 'Заметка обновлена')
          setNoteOpen(false)
        }}
      >
        <Input value={note} placeholder="Например: эскизы к вечеру" onChange={setNote} />
      </CreateSheet>
    </div>
  )
}

// ---------- Проекты ----------

export function Projects({ data, act, nav }: Props) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [items, setItems] = useState<string[]>(['', ''])
  const clean = items.map((x) => x.trim()).filter(Boolean)
  const submit = async () => {
    const next = await act('/api/project', { title, items: clean })
    if (next?.created) {
      setOpen(false)
      setTitle('')
      setItems(['', ''])
      nav.push({ name: 'project', id: next.created })
    }
  }
  return (
    <div className={styles.page}>
      <LargeHeader title="Проекты" onAdd={() => setOpen(true)} />
      <NewButton onClick={() => setOpen(true)}>Новый проект</NewButton>
      <Group>
        {data.projects.length ? (
          data.projects.map((p) => (
            <Cell
              key={p.id}
              icon={<FolderKanban />}
              iconColor={p.done === p.items.length ? 'grey' : 'blue'}
              title={p.title}
              value={`${p.done}/${p.items.length}`}
              chevron
              onClick={() => nav.push({ name: 'project', id: p.id })}
            />
          ))
        ) : (
          <Empty icon={<FolderKanban size={34} />} title="Нет проектов" text="Нажми «+», добавь пункты и отправь в чат" />
        )}
      </Group>
      <CreateSheet idle={data.projects.length ? null : { text: 'Новый проект', onClick: () => setOpen(true) }} open={open} title="Новый проект" action="Создать" valid={Boolean(title.trim() && clean.length)} onClose={() => setOpen(false)} onSubmit={() => void submit()}>
        <Input value={title} placeholder="Название, например Ремонт" onChange={setTitle} />
        {items.map((it, i) => (
          <Input key={i} value={it} placeholder={`Пункт ${i + 1}`} onChange={(v) => setItems((arr) => arr.map((x, j) => (j === i ? v : x)))} />
        ))}
        {items.length < 12 ? (
          <Button variant="secondary" onClick={() => setItems((arr) => [...arr, ''])}>
            Добавить пункт
          </Button>
        ) : null}
      </CreateSheet>
    </div>
  )
}

export function ProjectDetail({ data, act, nav, id }: Props & { id: string }) {
  const p = data.projects.find((x) => x.id === id)
  const [addOpen, setAddOpen] = useState(false)
  const [text, setText] = useState('')
  useMainButton({ text: 'Отправить в чат', visible: Boolean(p) && !addOpen, onClick: () => p && void share(data, p.id) })
  if (!p) return <Missing nav={nav} />
  const total = p.items.length
  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <div className={styles.statusHero}>
          <span className={styles.kind}>Проект</span>
          <span className={styles.statusTitle}>{p.title}</span>
          <div className={styles.statusLine}>
            <span>{p.done === total ? '🏁 Всё готово' : '🗂 В процессе'}</span>
            <span className={styles.meta}>
              {p.done}/{total}
            </span>
          </div>
          <Progress step={p.done - 1} total={total} finished={p.done === total} />
          <span className={styles.meta}>обновлено {fmtWhen(p.updatedAt)}</span>
        </div>
      </div>
      <Group title="Пункты" footer="Участники чата жмут «Беру» и «Сделал» прямо на карточке">
        {p.items.map((it, i) => (
          <Cell
            key={i}
            leading={<CheckMark state={it.doneBy ? 'done' : it.takenBy ? 'now' : 'todo'} />}
            title={it.text}
            value={it.doneBy ?? it.takenBy ?? undefined}
            onClick={async () => {
              const choice = await showPopup({
                title: it.text,
                message: it.doneBy ? `Сделал ${it.doneBy}` : it.takenBy ? `Взял ${it.takenBy}` : 'Пока никто не взял',
                buttons: [
                  ...(it.takenBy || it.doneBy ? [{ id: 'reset', type: 'default' as const, text: 'Сбросить' }] : []),
                  { id: 'remove', type: 'destructive', text: 'Удалить пункт' },
                  { id: 'cancel', type: 'cancel' },
                ],
              })
              if (choice === 'reset' || choice === 'remove') void act(`/api/project/${p.id}`, { action: choice, index: i }, 'Обновлено во всех чатах')
            }}
          />
        ))}
        {total < 12 ? (
          <ActionRow icon={<Plus size={20} />} onClick={() => setAddOpen(true)}>
            Добавить пункт
          </ActionRow>
        ) : null}
      </Group>
      <Group footer={p.shares ? `В ${p.shares} ${plural(p.shares, 'чате', 'чатах', 'чатах')} · обновляется у всех сам` : undefined}>
        <ActionRow icon={<Send size={20} />} onClick={() => void share(data, p.id)}>
          Отправить в чат
        </ActionRow>
        <ActionRow
          danger
          icon={<Trash2 size={20} />}
          onClick={async () => {
            if (await showConfirm('Удалить проект?')) {
              await act(`/api/project/${p.id}`, { action: 'delete' }, 'Удалено')
              nav.back()
            }
          }}
        >
          Удалить
        </ActionRow>
      </Group>
      <CreateSheet
        open={addOpen}
        title="Новый пункт"
        action="Добавить"
        valid={text.trim().length > 0}
        onClose={() => setAddOpen(false)}
        onSubmit={async () => {
          await act(`/api/project/${p.id}`, { action: 'add', text }, 'Добавлено во все копии')
          setText('')
          setAddOpen(false)
        }}
      >
        <Input value={text} placeholder="Что нужно сделать" onChange={setText} />
      </CreateSheet>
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

// ---------- Просмотр карточки получателем ----------

export function View({ data, nav, id }: Props & { id: string }) {
  const [res, setRes] = useState<ViewResult | null | 'missing'>(null)
  useMainButton({ text: '', visible: false, onClick: () => {} })
  useEffect(() => {
    let alive = true
    const load = () =>
      api<ViewResult>(`/api/view/${id}`)
        .then((r) => alive && setRes(r))
        .catch(() => alive && setRes('missing'))
    void load()
    const t = setInterval(load, 8000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [id])
  useEffect(() => {
    if (!res || res === 'missing' || !res.own) return
    nav.replace(res.type === 'card' ? { name: 'card', id } : res.type === 'deal' ? { name: 'deal', id } : { name: 'project', id })
  }, [res, id, nav])
  void data
  if (res === null)
    return (
      <div className={styles.page}>
        <Skeleton height={190} radius={26} />
      </div>
    )
  if (res === 'missing') return <Missing nav={nav} />
  return (
    <div className={styles.page}>
      {res.type === 'card' ? (
        <>
          <StatusHero c={res.card} />
          {res.card.note ? (
            <Group title={`Заметка от ${res.card.ownerName}`}>
              <div className={styles.cardPad}>
                <p className={styles.noteText}>{res.card.note}</p>
              </div>
            </Group>
          ) : null}
          <Group title="Этапы" footer="Статус обновляется сам. Бот пришлёт уведомление, когда он изменится">
            {res.card.steps.map((s, i) => (
              <Cell
                key={s}
                leading={<CheckMark state={i < res.card.step || (i === res.card.step && i === res.card.steps.length - 1) ? 'done' : i === res.card.step ? 'now' : 'todo'} />}
                title={s}
              />
            ))}
          </Group>
        </>
      ) : res.type === 'project' ? (
        <>
          <div className={styles.card}>
            <div className={styles.statusHero}>
              <span className={styles.kind}>Проект · {res.project.ownerName}</span>
              <span className={styles.statusTitle}>{res.project.title}</span>
              <Progress step={res.project.done - 1} total={res.project.items.length} finished={res.project.done === res.project.items.length} />
              <span className={styles.meta}>
                {res.project.done}/{res.project.items.length} готово · обновлено {fmtWhen(res.project.updatedAt)}
              </span>
            </div>
          </div>
          <Group title="Пункты" footer="Отмечай «Беру» и «Сделал» на карточке в чате">
            {res.project.items.map((it, i) => (
              <Cell key={i} leading={<CheckMark state={it.doneBy ? 'done' : it.takenBy ? 'now' : 'todo'} />} title={it.text} value={it.doneBy ?? it.takenBy ?? undefined} />
            ))}
          </Group>
        </>
      ) : (
        <div className={styles.card}>
          <div className={styles.statusHero}>
            <span className={styles.kind}>Договорились · {res.deal.creator}</span>
            <span className={styles.statusTitle}>{res.deal.text}</span>
            <Progress step={res.deal.status === 'pending' ? 0 : 1} total={2} finished={res.deal.status === 'done'} />
            <span className={styles.meta}>{res.deal.deadline ? `до ${fmtWhen(res.deal.deadline)}` : 'без срока'}</span>
          </div>
        </div>
      )}
    </div>
  )
}

function Missing({ nav }: { nav: Nav }) {
  return (
    <div className={styles.page}>
      <Group>
        <Empty icon={<Package size={34} />} title="Карточка не найдена" text="Возможно, её удалили" />
      </Group>
      {!isTelegramEnv() ? (
        <Button variant="secondary" onClick={nav.back}>
          Назад
        </Button>
      ) : null}
    </div>
  )
}
