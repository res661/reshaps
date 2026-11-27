import { ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Cell } from '../../components/Cell.tsx'
import { Skeleton } from '../../components/Skeleton.tsx'
import { useToast } from '../../components/useToast.ts'
import { api } from '../../lib/api.ts'
import { hapticError, hapticPress, hapticSuccess, showConfirm, useMainButton } from '../../lib/telegram.ts'
import styles from './reshaps.module.css'
import { ActionRow, Group, LargeHeader } from './ui.tsx'

type MyData = Record<string, unknown>

const LABELS: Array<{ key: string; title: string }> = [
  { key: 'profile', title: 'Профиль и категории' },
  { key: 'reminders', title: 'Напоминания' },
  { key: 'notes', title: 'Сохранённое' },
  { key: 'reviews', title: 'Отзывы обо мне' },
  { key: 'reviewsGiven', title: 'Мои отзывы другим' },
  { key: 'requests', title: 'Ссылки «Оценить»' },
  { key: 'pending', title: 'Ждут выбора действия' },
  { key: 'user', title: 'Аккаунт' },
]

type Rec = Record<string, any>

const when = (ts?: number) => (ts ? new Date(ts).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')

/** Каждая запись — одной понятной строкой, без технических полей */
function lines(key: string, v: unknown): string[] {
  const list = (Array.isArray(v) ? v : v ? [v] : []) as Rec[]
  switch (key) {
    case 'profile':
      return list.map((o) => `${o.name ?? 'Ты'} · категорий отзывов: ${(o.categories ?? []).length}`)
    case 'user':
      return list.map((u) => `${u.name} · бот ${u.started ? 'запущен' : 'не запущен'}`)
    case 'reminders':
      return list.map((r) => `${r.text} — ${when(r.dueAt)}`)
    case 'notes':
      return list.map((n) => n.text)
    case 'reviews':
    case 'reviewsGiven':
      return list.map((r) => `${'⭐'.repeat(r.stars)} ${r.service}${r.comment ? ` — ${r.comment}` : ''}`)
    case 'requests':
      return list.map((r) => `${r.service ?? 'Клиент выберет'} · ${r.status === 'done' ? 'оценено' : 'ждёт оценки'} · ${when(r.createdAt)}`)
    case 'pending':
      return list.map(() => `Пересланное сообщение · удалится через сутки`)
    default:
      return []
  }
}

function size(v: unknown): number {
  if (Array.isArray(v)) return v.length
  return v ? 1 : 0
}

/** «Что хранит Reshaps о тебе»: записи из базы как есть + удаление всего */
export function Privacy({ onWiped, onPolicy }: { onWiped: () => void; onPolicy: () => void }) {
  const { showToast } = useToast()
  const [data, setData] = useState<MyData | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = () => api<MyData>('/api/mydata').then(setData, () => showToast('Не удалось загрузить'))
  useEffect(() => {
    void load()
  }, [])
  useMainButton({ text: '', visible: false, onClick: () => {} })

  const wipe = async () => {
    if (busy) return
    const ok = await showConfirm('Удалить все твои данные из Reshaps? Напоминания, сохранённое и отзывы пропадут навсегда.')
    if (!ok) return
    setBusy(true)
    try {
      await api('/api/mydata', undefined, 'DELETE')
      hapticSuccess()
      showToast('Всё удалено')
      onWiped()
      await load()
    } catch {
      hapticError()
      showToast('Не получилось, попробуй ещё раз')
    } finally {
      setBusy(false)
    }
  }

  const total = data ? LABELS.reduce((a, l) => a + (l.key === 'profile' || l.key === 'user' ? 0 : size(data[l.key])), 0) : 0
  return (
    <div className={styles.page}>
      <LargeHeader title="Что хранит Reshaps" subtitle="Ровно то, что лежит в базе о тебе" />
      <Group footer="Reshaps не подключается к твоим чатам и не видит переписки. Хранится только то, что ты создал в приложении или прислал боту сам.">
        <Cell leading={<ShieldCheck size={22} color="var(--tile-green)" />} title="Твои переписки" value="Не видим" />
        <Cell title="Политика конфиденциальности" chevron onClick={onPolicy} />
      </Group>
      {data ? (
        <Group title={`Записей: ${total}`} footer="Нажми на раздел, чтобы увидеть, что именно хранится">
          {LABELS.filter((l) => size(data[l.key])).map((l) => (
            <div key={l.key}>
              <Cell
                title={l.title}
                value={Array.isArray(data[l.key]) ? String(size(data[l.key])) : undefined}
                chevron
                onClick={() => {
                  hapticPress()
                  setOpen(open === l.key ? null : l.key)
                }}
              />
              {open === l.key ? (
                <div className={styles.raw}>
                  {lines(l.key, data[l.key]).map((t, i) => (
                    <div key={i}>{t}</div>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </Group>
      ) : (
        <Skeleton height={62 * 4} radius={26} />
      )}
      <Group footer="Отзывы, которые ты оставил другим, останутся у них без твоего имени.">
        <ActionRow danger onClick={() => void wipe()}>
          {busy ? 'Удаляю…' : 'Удалить всё'}
        </ActionRow>
      </Group>
    </div>
  )
}

const POLICY: Array<{ title: string; text: string[] }> = [
  {
    title: 'Коротко',
    text: [
      'Reshaps — приложение внутри Telegram. Оно хранит только то, что ты создаёшь сам: отзывы и их категории, напоминания и сохранённое.',
      'Мы не подключаемся к твоим чатам и не читаем переписки.',
    ],
  },
  {
    title: 'Что мы получаем',
    text: [
      'Твоё имя и id в Telegram — когда ты открываешь приложение или пишешь боту.',
      'Сообщения, которые ты сам пишешь или пересылаешь боту, — чтобы поставить напоминание или сохранить.',
    ],
  },
  {
    title: 'Что хранится',
    text: [
      'Напоминания. Текст пересланного сообщения хранится как цитата и удаляется через сутки после срабатывания.',
      'Сохранённое и категории отзывов.',
      'Отзывы: оценка, категория, комментарий и имя автора. На странице отзывов видно только имя, без фамилии и id.',
      'Ссылки «Оценить», которые ты создал: за что отзыв и оценена ли.',
      'Счётчик нажатий по функциям — только «какая функция, сколько раз», без того, кто нажал.',
      'Всё это видно на странице «Что хранит Reshaps».',
    ],
  },
  {
    title: 'Кому мы это показываем',
    text: [
      'Никому. Мы не продаём и не передаём данные, не показываем рекламу и не обучаем на них нейросети.',
      'Твои отзывы видит тот, кому ты отправил ссылку на них.',
    ],
  },
  {
    title: 'Как удалить данные',
    text: ['Открой «Что хранит Reshaps» и нажми «Удалить всё». Данные удаляются сразу и без возможности восстановления.'],
  },
  {
    title: 'Как остановить',
    text: ['Удали чат с @reshapsbot — бот перестанет тебе писать.'],
  },
]

export function Policy() {
  useMainButton({ text: '', visible: false, onClick: () => {} })
  return (
    <div className={styles.page}>
      <LargeHeader title="Конфиденциальность" subtitle="Простыми словами" />
      {POLICY.map((sec) => (
        <Group key={sec.title} title={sec.title}>
          <div className={styles.cardPad}>
            {sec.text.map((t, i) => (
              <p key={i} className={styles.paragraph} style={i ? { marginTop: 10 } : undefined}>
                {t}
              </p>
            ))}
          </div>
        </Group>
      ))}
    </div>
  )
}
