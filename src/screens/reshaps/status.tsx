import { Plus, X } from 'lucide-react'
import { useRef, useState } from 'react'
import type { AppState } from '../../lib/api.ts'
import { hapticNotification, hapticPress, useMainButton } from '../../lib/telegram.ts'
import type { Act, Nav } from './Reshaps.tsx'
import styles from './status.module.css'
import { BrowserMain, Group, LargeHeader } from './ui.tsx'

export const PRESETS = [
  { emoji: '🚗', text: 'в дороге', label: 'В дороге' },
  { emoji: '🎮', text: 'играю', label: 'Играю' },
  { emoji: '😴', text: 'сплю', label: 'Сплю' },
  { emoji: '💼', text: 'работаю', label: 'Работаю' },
]

const TIMERS: Array<{ id: number | 'morning' | 0; label: string }> = [
  { id: 30, label: '30 мин' },
  { id: 60, label: '1 ч' },
  { id: 180, label: '3 ч' },
  { id: 'morning', label: 'До утра' },
  { id: 0, label: 'Без таймера' },
]

const EMOJI = ['✍️', '🏃', '🎮', '😴', '💼', '✈️', '🏋️', '🍿', '📚', '🎧', '🏖', '🤒', '🍽', '🎬', '🧘']

const LIMIT = (d: AppState) => d.lastNameMax || 64

export function composeLast(d: AppState, emoji: string, text: string) {
  return [d.nameBase.last, `· ${emoji ? `${emoji} ` : ''}${text.trim()}`.trim()].filter(Boolean).join(' ')
}

function untilLabel(until: number | null) {
  if (!until) return ''
  const d = new Date(until)
  return `до ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function ready(d: AppState) {
  return d.connected && Boolean(d.rights.canEditName)
}

/** Ряд статусов на главной: одно касание — статус в имени, повторное или долгое — снять */
export function StatusRow({ data, act, nav }: { data: AppState; act: Act; nav: Nav }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressed = useRef(false)
  const active = data.status
  const tiles = [
    ...PRESETS.map((p) => ({ ...p, custom: false })),
    ...data.recentStatuses
      .filter((r) => !PRESETS.some((p) => p.emoji === r.emoji && p.text === r.text))
      .map((r) => ({ emoji: r.emoji, text: r.text, label: r.text, custom: true })),
  ]
  const isActive = (t: { emoji: string; text: string }) => Boolean(active && active.emoji === t.emoji && active.text === t.text)

  const clear = () => {
    hapticNotification('warning')
    void act('/api/status', { clear: true }, 'Статус снят')
  }
  const tap = (t: { emoji: string; text: string; custom: boolean }) => {
    if (longPressed.current) return
    if (!ready(data)) {
      hapticNotification('error')
      nav.push({ name: 'status' })
      return
    }
    if (isActive(t)) return clear()
    hapticPress()
    void act('/api/status', { emoji: t.emoji, text: t.text, custom: t.custom }, `${t.emoji} Статус в имени`)
  }
  const press = (t: { emoji: string; text: string }) => {
    longPressed.current = false
    timer.current = setTimeout(() => {
      longPressed.current = true
      if (isActive(t)) clear()
    }, 550)
  }
  const release = () => {
    if (timer.current) clearTimeout(timer.current)
  }

  return (
    <section className={styles.wrap}>
      <div className={styles.head}>
        <h2 className={styles.title}>Статус в имени</h2>
        {active ? (
          <button type="button" className={styles.clearBtn} onClick={clear}>
            Снять
          </button>
        ) : null}
      </div>
      <div className={styles.row}>
        {tiles.map((t) => (
          <button
            key={`${t.emoji}${t.text}`}
            type="button"
            className={`${styles.tile} ${isActive(t) ? styles.on : ''}`}
            onClick={() => tap(t)}
            onPointerDown={() => press(t)}
            onPointerUp={release}
            onPointerLeave={release}
            onContextMenu={(e) => e.preventDefault()}
          >
            <span className={styles.emoji}>{t.emoji}</span>
            <span className={styles.label}>{t.label.charAt(0).toUpperCase() + t.label.slice(1)}</span>
            {isActive(t) && active?.until ? <span className={styles.until}>{untilLabel(active.until)}</span> : null}
          </button>
        ))}
        <button
          type="button"
          className={`${styles.tile} ${styles.add}`}
          onClick={() => {
            hapticPress()
            nav.push({ name: 'status' })
          }}
        >
          <span className={styles.emoji}>
            <Plus size={24} strokeWidth={2.4} />
          </span>
          <span className={styles.label}>Свой</span>
        </button>
      </div>
      {active ? (
        <div className={styles.timers}>
          {TIMERS.map((t) => (
            <button
              key={String(t.id)}
              type="button"
              className={styles.timer}
              onClick={() => {
                hapticPress()
                void act('/api/status', { emoji: active.emoji, text: active.text, minutes: t.id || undefined }, t.id ? `Сниму ${t.label === 'До утра' ? 'утром' : `через ${t.label}`}` : 'Без таймера')
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  )
}

/** Свой статус: эмодзи, текст, превью имени, счётчик длины, таймер, недавние */
export function StatusEditor({ data, act, nav }: { data: AppState; act: Act; nav: Nav }) {
  const custom = data.status && !PRESETS.some((p) => p.text === data.status!.text) ? data.status : null
  const [emoji, setEmoji] = useState(custom?.emoji ?? '✍️')
  const [text, setText] = useState(custom?.text ?? '')
  const [minutes, setMinutes] = useState<number | 'morning' | 0>(0)
  const last = composeLast(data, emoji, text || '…')
  const len = composeLast(data, emoji, text).length
  const over = len > LIMIT(data)
  const can = ready(data) && text.trim().length > 0 && !over
  const save = async () => {
    if (!can) {
      hapticNotification('error')
      return
    }
    const ok = await act('/api/status', { emoji, text: text.trim(), minutes: minutes || undefined, custom: true }, `${emoji} Статус в имени`)
    if (ok) nav.back()
  }
  useMainButton({ text: 'Поставить статус', visible: ready(data), enabled: can, onClick: () => void save() })

  if (!ready(data))
    return (
      <div className={styles.page}>
        <LargeHeader title="Статус в имени" />
        <Group
          title={data.connected ? 'Нужно право «Изменение имени»' : 'Сначала подключи Reshaps'}
          footer="Имя меняется только когда ты сам выбираешь статус. Настоящее имя вернётся при снятии статуса, по таймеру или при отключении."
        >
          <div className={styles.howto}>
            {data.connected ? (
              <>
                <p>1. Настройки Telegram → «Автоматизация чатов» → Reshaps</p>
                <p>2. В разделе прав включи «Изменение имени»</p>
                <p>3. Вернись сюда и выбери статус</p>
              </>
            ) : (
              <>
                <p>1. Настройки Telegram → «Автоматизация чатов»</p>
                <p>2. Выбери @{data.bot} и включи «Изменение имени»</p>
                <p>3. Вернись сюда и выбери статус</p>
              </>
            )}
          </div>
        </Group>
      </div>
    )

  return (
    <div className={styles.page}>
      <LargeHeader title="Свой статус" />
      <div className={styles.preview}>
        <span className={styles.avatar}>{(data.nameBase.first || data.me.name).charAt(0)}</span>
        <div className={styles.previewText}>
          <span className={styles.previewName}>
            {data.nameBase.first} {last}
          </span>
          <span className={styles.previewHint}>так тебя увидят в чатах</span>
        </div>
      </div>

      <Group footer={`${len} из ${LIMIT(data)} символов${over ? ' — слишком длинно' : ''}`}>
        <div className={styles.inputRow}>
          <span className={styles.emojiBig}>{emoji}</span>
          <input
            className={styles.input}
            value={text}
            maxLength={64}
            autoFocus
            placeholder="Например: на пробежке"
            onChange={(e) => setText(e.target.value)}
          />
          <span className={`${styles.counter} ${over ? styles.counterOver : ''}`}>{LIMIT(data) - len}</span>
        </div>
        <div className={styles.emojiGrid}>
          {EMOJI.map((e) => (
            <button
              key={e}
              type="button"
              className={`${styles.emojiBtn} ${e === emoji ? styles.emojiOn : ''}`}
              onClick={() => {
                hapticPress()
                setEmoji(e)
              }}
            >
              {e}
            </button>
          ))}
        </div>
      </Group>

      <Group title="Таймер">
        <div className={styles.timersPad}>
          {TIMERS.map((t) => (
            <button
              key={String(t.id)}
              type="button"
              className={`${styles.timer} ${minutes === t.id ? styles.timerOn : ''}`}
              onClick={() => {
                hapticPress()
                setMinutes(t.id)
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </Group>

      {data.recentStatuses.length ? (
        <Group title="Недавние" footer="Нажми, чтобы изменить. ✕ — убрать с главной">
          {data.recentStatuses.map((r) => (
            <div key={`${r.emoji}${r.text}`} className={styles.recent}>
              <button
                type="button"
                className={styles.recentMain}
                onClick={() => {
                  hapticPress()
                  setEmoji(r.emoji)
                  setText(r.text)
                }}
              >
                <span>{r.emoji}</span>
                <span>{r.text}</span>
              </button>
              <button
                type="button"
                className={styles.recentX}
                aria-label="Убрать"
                onClick={() => {
                  hapticNotification('warning')
                  void act('/api/status', { forget: r })
                }}
              >
                <X size={16} />
              </button>
            </div>
          ))}
        </Group>
      ) : null}
      <BrowserMain text="Поставить статус" disabled={!can} onClick={() => void save()} />
    </div>
  )
}
