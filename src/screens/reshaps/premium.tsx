import { useMemo, useState } from 'react'
import { MessageCircle } from 'lucide-react'
import { Badge } from '../../components/Badge.tsx'
import { Button } from '../../components/Button.tsx'
import { Card } from '../../components/Card.tsx'
import { Cell } from '../../components/Cell.tsx'
import { Chips } from '../../components/Chips.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { Input } from '../../components/Input.tsx'
import { Radio } from '../../components/Radio.tsx'
import { List, Section } from '../../components/Section.tsx'
import { Switch } from '../../components/Switch.tsx'
import type { AppState, AutoreplyStatus, Settings } from '../../lib/api.ts'
import { fmtAgo } from '../../lib/api.ts'
import { isTelegramEnv, showPopup, useMainButton } from '../../lib/telegram.ts'
import styles from './premium.module.css'

export type Act = (path: string, body: unknown, ok?: string) => Promise<unknown>
export type ScreenProps = { data: AppState; act: Act; back: () => void }

const STATUS_LABEL: Record<AutoreplyStatus, string> = {
  busy: 'Занят',
  sleep: 'Сплю',
  road: 'В дороге',
  custom: 'Свой текст',
}

const STATUS_TEXT: Record<Exclude<AutoreplyStatus, 'custom'>, string> = {
  busy: 'Сейчас занят, отвечу чуть позже',
  sleep: 'Сплю 😴 Отвечу утром',
  road: 'В дороге, отвечу как доберусь',
}

function Header({ title, hint }: { title: string; hint?: string }) {
  return (
    <header className={styles.header}>
      <h1>{title}</h1>
      {hint ? <p>{hint}</p> : null}
    </header>
  )
}

function BrowserBack({ onBack }: { onBack: () => void }) {
  if (isTelegramEnv()) return null
  return (
    <Button variant="ghost" onClick={onBack}>
      Назад
    </Button>
  )
}

function SingleChips({ items, value, onChange }: { items: Array<{ id: string; label: string }>; value: string; onChange: (v: string) => void }) {
  return (
    <Chips
      items={items}
      value={[value]}
      onChange={(next) => {
        const picked = next.find((id) => id !== value)
        if (picked) onChange(picked)
      }}
    />
  )
}

export function Unanswered({ data, act, back }: ScreenProps) {
  useMainButton({ text: '', visible: false, onClick: () => {} })
  const s = data.settings
  const unit = s.testMode ? 'мин' : 'ч'
  const options = (s.testMode ? [1, 2, 5, 10] : [1, 3, 12, 24]).map((n) => ({ id: String(n), label: `${n} ${unit}` }))
  const save = (patch: Partial<Settings>) => void act('/api/settings', patch)
  const onTap = async (contactId: number) => {
    const choice = await showPopup({
      message: 'Что сделать с этим чатом?',
      buttons: [
        { id: 'remind', type: 'default', text: 'Напомнить через 2 ч' },
        { id: 'mute', type: 'destructive', text: 'Не важно' },
        { id: 'cancel', type: 'cancel' },
      ],
    })
    if (choice === 'remind') void act(`/api/unanswered/${contactId}`, { action: 'remind' }, 'Напомню через 2 часа')
    if (choice === 'mute') void act(`/api/unanswered/${contactId}`, { action: 'mute' }, 'Больше не напомню')
  }
  return (
    <div className="screen">
      <Header title="Неотвеченные" hint="Кому ты ещё не ответил" />
      <List className={styles.controls}>
        <Switch label="Напоминать о неотвеченных" checked={s.unansweredEnabled} onChange={(v) => save({ unansweredEnabled: v })} />
        <Switch label="Тестовый режим: минуты вместо часов" checked={s.testMode} onChange={(v) => save({ testMode: v, unansweredHours: v ? 2 : 24 })} />
      </List>
      <Section title="Напомнить, если не ответил за">
        <SingleChips items={options} value={String(s.unansweredHours)} onChange={(v) => save({ unansweredHours: Number(v) })} />
      </Section>
      <Section title="Сейчас ждут ответа" footer="Считаются сообщения с момента подключения бота">
        {data.unanswered.length === 0 ? (
          <EmptyState icon={<MessageCircle size={28} />} title="Все отвечены" description="Как только кто-то будет ждать ответа, он появится здесь" />
        ) : (
          <List>
            {data.unanswered.map((u) => (
              <Cell
                key={u.contactId}
                icon={<MessageCircle size={20} />}
                iconColor={u.overdue ? 'red' : 'slate'}
                title={u.name}
                subtitle={u.text}
                value={fmtAgo(u.since)}
                error={u.overdue}
                onClick={() => void onTap(u.contactId)}
              />
            ))}
          </List>
        )}
      </Section>
      <BrowserBack onBack={back} />
    </div>
  )
}

export function Autoreply({ data, act, back }: ScreenProps) {
  const [draft, setDraft] = useState(data.settings.autoreply)
  const [saving, setSaving] = useState(false)
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(data.settings.autoreply), [draft, data.settings.autoreply])
  const unit = data.settings.testMode ? 'мин' : 'ч'
  const set = (patch: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...patch }))
  const timeOk = /^\d{1,2}:\d{2}$/.test(draft.from) && /^\d{1,2}:\d{2}$/.test(draft.to)
  const customOk = draft.status !== 'custom' || draft.customText.trim().length > 0

  const onSave = async () => {
    if (!timeOk || !customOk) return
    setSaving(true)
    await act('/api/settings', { autoreply: draft }, draft.enabled ? 'Автоответ включён' : 'Сохранено')
    setSaving(false)
  }
  useMainButton({ text: 'Сохранить', visible: dirty, enabled: timeOk && customOk, loading: saving, onClick: () => void onSave() })

  const text = draft.status === 'custom' ? draft.customText || 'Твой текст' : STATUS_TEXT[draft.status]
  return (
    <div className="screen">
      <Header title="Автоответ" hint="Отвечу за тебя один раз каждому, без Premium" />
      {!data.rights.canReply && data.connected ? (
        <Card>
          <div className={styles.badges}>
            <Badge tone="warning">Нет права «Отвечать на сообщения»</Badge>
          </div>
        </Card>
      ) : null}
      <List className={styles.controls}>
        <Switch label="Включить автоответ" checked={draft.enabled} onChange={(v) => set({ enabled: v })} />
      </List>
      <Section title="Статус">
        <List className={styles.controls}>
          {(Object.keys(STATUS_LABEL) as AutoreplyStatus[]).map((st) => (
            <Radio key={st} name="status" value={st} label={STATUS_LABEL[st]} checked={draft.status === st} onChange={(v) => set({ status: v as AutoreplyStatus })} />
          ))}
        </List>
      </Section>
      {draft.status === 'custom' ? (
        <Input label="Свой текст" value={draft.customText} placeholder="Например: на паре до 15:00" onChange={(v) => set({ customText: v.slice(0, 300) })} error={customOk ? undefined : 'Напиши текст'} />
      ) : null}
      <Section title="Повторять одному человеку не чаще">
        <SingleChips
          items={[1, 3, 6, 12].map((n) => ({ id: String(n), label: `раз в ${n} ${unit}` }))}
          value={String(draft.cooldownHours)}
          onChange={(v) => set({ cooldownHours: Number(v) })}
        />
      </Section>
      <Section title="Расписание">
        <List className={styles.controls}>
          <Switch label="Только в эти часы" checked={draft.scheduleEnabled} onChange={(v) => set({ scheduleEnabled: v })} />
          {draft.scheduleEnabled ? (
            <div className={styles.pad}>
              <div className={styles.row}>
                <Input label="С" value={draft.from} placeholder="23:00" onChange={(v) => set({ from: v })} />
                <Input label="До" value={draft.to} placeholder="08:00" onChange={(v) => set({ to: v })} />
              </div>
              {!timeOk ? <span className={styles.statAlert}>Формат времени 23:00</span> : null}
            </div>
          ) : null}
        </List>
      </Section>
      <Section title="Так увидит собеседник">
        <Card>
          <div className={styles.preview}>
            <div className={styles.bubble}>
              {text}
              {'\n\n'}Если срочно — нажмите кнопку ниже
              <span className={styles.bubbleMeta}>автоответ · @{data.bot}</span>
            </div>
            <button type="button" className={styles.urgent} tabIndex={-1}>
              🔴 Срочно
            </button>
          </div>
        </Card>
      </Section>
      {!isTelegramEnv() && dirty ? (
        <Button onClick={() => void onSave()} loading={saving} disabled={!timeOk || !customOk}>
          Сохранить
        </Button>
      ) : null}
      <BrowserBack onBack={back} />
    </div>
  )
}

