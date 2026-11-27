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
  { key: 'profile', title: 'Профиль и настройки' },
  { key: 'reminders', title: 'Напоминания' },
  { key: 'orders', title: 'Заказы и дела' },
  { key: 'projects', title: 'Проекты' },
  { key: 'deals', title: 'Договорённости' },
  { key: 'notes', title: 'Сохранённое' },
  { key: 'reviews', title: 'Отзывы обо мне' },
  { key: 'reviewsGiven', title: 'Мои отзывы другим' },
  { key: 'liveCards', title: 'Мои живые карточки' },
  { key: 'liveAnswers', title: 'Мои ответы в чужих карточках' },
  { key: 'threads', title: 'Неотвеченные (без текста)' },
  { key: 'pending', title: 'Ждут выбора действия' },
  { key: 'drafts', title: 'Черновики карточек' },
  { key: 'connections', title: 'Подключение к личкам' },
  { key: 'user', title: 'Аккаунт' },
]

type Rec = Record<string, any>

const when = (ts?: number) => (ts ? new Date(ts).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')

/** Каждая запись — одной понятной строкой, без технических полей */
function lines(key: string, v: unknown): string[] {
  const list = (Array.isArray(v) ? v : v ? [v] : []) as Rec[]
  switch (key) {
    case 'profile':
      return list.map((o) => `${o.name ?? 'Ты'} · автоответ ${o.settings?.autoreply?.enabled ? 'вкл' : 'выкл'} · неотвеченные ${o.settings?.unansweredEnabled ? 'вкл' : 'выкл'}`)
    case 'user':
      return list.map((u) => `${u.name} · бот ${u.started ? 'запущен' : 'не запущен'}`)
    case 'reminders':
      return list.map((r) => `${r.text} — ${when(r.dueAt)}`)
    case 'orders':
      return list.map((o) => `${o.kind === 'task' ? 'Дело' : 'Заказ'}: ${o.title}${o.price ? ` · ${o.price}` : ''}`)
    case 'projects':
      return list.map((pr) => `${pr.title} · ${(pr.items ?? []).length} пунктов`)
    case 'deals':
      return list.map((d) => `${d.text}${d.partner?.name ? ` · с ${d.partner.name}` : ''}`)
    case 'notes':
      return list.map((n) => n.text)
    case 'reviews':
    case 'reviewsGiven':
      return list.map((r) => `${'⭐'.repeat(r.stars)} ${r.service}${r.comment ? ` — ${r.comment}` : ''}`)
    case 'liveCards':
      return list.map((c) =>
        c.kind === 'meet'
          ? `Собираемся? ${c.title || c.tag || ''} · ответили ${(c.people ?? []).length}`
          : `Скинулись: ${c.title} · ${c.total} ${c.currency}${c.n > 1 ? ` на ${c.n}` : ''}`,
      )
    case 'liveAnswers':
      return list.map((a) => (a.kind === 'meet' ? `Встреча · ${a.you?.ans === 'yes' ? 'иду' : a.you?.ans === 'late' ? 'опоздаю' : 'не иду'}` : 'Сбор · ты отметил «Скинул»'))
    case 'threads':
      return list.map((t) => `${t.name} · писал(а) ${when(t.lastIncomingAt)} · текст не хранится`)
    case 'pending':
      return list.map(() => `Пересланное сообщение · удалится через сутки`)
    case 'drafts':
      return list.map(() => 'Черновик карточки · удалится сам')
    case 'connections':
      return list.map(() => 'Reshaps подключён к твоим личкам')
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
    const ok = await showConfirm('Удалить все твои данные из Reshaps? Напоминания, карточки и настройки пропадут навсегда.')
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
      <Group footer="Текст чужих сообщений из твоих личек не сохраняется: бот видит его только в момент получения и сразу забывает. Хранятся лишь твои карточки и напоминания.">
        <Cell leading={<ShieldCheck size={22} color="var(--tile-green)" />} title="Чужие переписки" value="Не хранятся" />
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
      <Group footer="Карточки, уже отправленные в чаты, останутся там как обычный текст, но перестанут обновляться.">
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
      'Reshaps хранит только то, что ты создаёшь сам: напоминания, карточки, проекты, сохранённое и настройки.',
      'Переписки с другими людьми мы не храним и не читаем.',
    ],
  },
  {
    title: 'Что мы получаем',
    text: [
      'Сообщения, которые ты пишешь боту или пересылаешь ему.',
      'Если ты подключил Reshaps к личкам через «Автоматизацию чатов», Telegram передаёт боту сообщения из этих чатов — так устроена функция.',
      'Твоё имя и id в Telegram — чтобы показывать карточки и присылать напоминания.',
      'Фото профиля — только если ты нажал кнопку на карточке-картинке (или создал её). Берём самую маленькую версию, чтобы нарисовать кружок на карточке, держим в памяти сервера до 24 часов и не записываем в базу. Если фото скрыто настройками Telegram — рисуем первую букву имени.',
    ],
  },
  {
    title: 'Что мы сразу забываем',
    text: [
      'Любое сообщение в личке, которое не является твоей командой с точкой (например «.2ч» или «.заказ»), отбрасывается в момент получения. Оно никуда не записывается.',
      'Сообщения собеседников не сохраняются. Единственное исключение — сообщение, на которое ты сам ответил «.2ч»: оно нужно для напоминания. Для «Неотвеченных» мы помним только имя собеседника и время — без текста.',
      'Изменённые и удалённые сообщения не обрабатываются.',
    ],
  },
  {
    title: 'Что хранится',
    text: [
      'Твои напоминания. Если ты ответил «.2ч» на сообщение, его текст хранится как цитата в напоминании и удаляется через сутки после срабатывания.',
      'Карточки, которые ты создал: заказы, дела, договорённости, проекты, «Собираемся?» и «Скинулись» — и имена участников, которые нажимали кнопки, с их ответом.',
      'Картинки карточек рисуются на лету и хранятся в памяти сервера недолго — чтобы Telegram мог их показать. В базу картинки не пишутся.',
      'Сохранённые сообщения и настройки.',
      'Отзывы: оценка, услуга, комментарий и имя автора. На публичной странице видно только имя, без фамилии и id.',
      'Счётчик нажатий по функциям — только «какая функция, сколько раз», без того, кто нажал.',
      'Всё это видно на странице «Что хранит Reshaps».',
    ],
  },
  {
    title: 'Кому мы это показываем',
    text: [
      'Никому. Мы не продаём и не передаём данные, не показываем рекламу и не обучаем на них нейросети.',
      'Карточку, которую ты сам отправил в чат, видят участники этого чата.',
    ],
  },
  {
    title: 'Права «Автоматизации чатов» и зачем они',
    text: [
      'Отвечать на сообщения — чтобы отправить карточку по твоей команде или включённый тобой автоответ.',
      'Удалять сообщения — чтобы убрать из чата твою команду вроде «.2ч». Чужие сообщения бот не удаляет.',
      'Отмечать прочитанными, менять имя, описание, фото и юзернейм, подарки, звёзды и истории — не нужны, их можно не включать. Имя мы не меняем.',
    ],
  },
  {
    title: 'Что бот пишет от твоего имени',
    text: [
      'Только то, что ты попросил: карточку по твоей команде или автоответ, если ты сам его включил. По умолчанию автоответ выключен.',
    ],
  },
  {
    title: 'Как удалить данные',
    text: ['Открой «Что хранит Reshaps» и нажми «Удалить всё». Данные удаляются сразу и без возможности восстановления.'],
  },
  {
    title: 'Как отключить',
    text: [
      'Настройки Telegram → «Автоматизация чатов» → Reshaps → «Отключить». После этого бот перестаёт получать сообщения из личек.',
      'Там же можно оставить только нужные права и исключить любые чаты.',
      'Чтобы полностью остановить бота, удали чат с @reshapsbot.',
    ],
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
