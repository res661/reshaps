import {
  BellRing,
  BookOpen,
  Crown,
  Forward,
  Users,
  Handshake,
  MessageCircle,
  Moon,
  Package,
  Plus,
  Send,
  ShieldCheck,
  Timer,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '../../components/Badge.tsx'
import type { BadgeTone } from '../../components/Badge.tsx'
import { Button } from '../../components/Button.tsx'
import { Card } from '../../components/Card.tsx'
import { Cell } from '../../components/Cell.tsx'
import { Chips } from '../../components/Chips.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { Input } from '../../components/Input.tsx'
import { Radio } from '../../components/Radio.tsx'
import { List, Section } from '../../components/Section.tsx'
import { Skeleton } from '../../components/Skeleton.tsx'
import { Switch } from '../../components/Switch.tsx'
import { useToast } from '../../components/useToast.ts'
import type { AppState, AutoreplyStatus, Settings } from '../../lib/api.ts'
import { ApiError, api, fmtAgo, fmtWhen } from '../../lib/api.ts'
import {
  getTelegramUser,
  hapticError,
  hapticSuccess,
  isTelegramEnv,
  showPopup,
  switchInline,
  useBackButton,
  useMainButton,
} from '../../lib/telegram.ts'
import styles from './Lichka.module.css'

type Screen = 'home' | 'reminders' | 'unanswered' | 'autoreply' | 'deals' | 'orders' | 'connect'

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

export function Lichka() {
  const { showToast } = useToast()
  const [data, setData] = useState<AppState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [screen, setScreen] = useState<Screen>('home')
  const scrollY = useRef(0)

  const load = useCallback(async () => {
    try {
      setData(await api('/api/state'))
      setError(null)
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? 'auth' : 'network')
    }
  }, [])

  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 15_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  const open = (next: Screen) => {
    scrollY.current = window.scrollY
    window.history.pushState({ screen: next }, '')
    setScreen(next)
    window.scrollTo(0, 0)
  }
  const back = useCallback(() => {
    if (window.history.state?.screen) window.history.back()
    else setScreen('home')
  }, [])

  useEffect(() => {
    const onPop = () => {
      const next = (window.history.state?.screen as Screen | undefined) ?? 'home'
      setScreen(next)
      if (next === 'home') window.scrollTo(0, scrollY.current)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useBackButton(screen !== 'home', back)

  const act = useCallback(
    async (path: string, body: unknown, ok?: string) => {
      try {
        setData(await api(path, body))
        hapticSuccess()
        if (ok) showToast(ok, 'success')
      } catch {
        hapticError()
        showToast('Не получилось, попробуй ещё раз', 'error')
      }
    },
    [showToast],
  )

  if (error === 'auth' || (!isTelegramEnv() && error)) {
    return (
      <div className="screen">
        <Header title="Личка" hint="Reshaps" />
        <EmptyState
          icon={<ShieldCheck size={28} />}
          title="Открой из Telegram"
          description="Приложение работает внутри Telegram: кнопка «Reshaps» в чате с ботом"
        />
      </div>
    )
  }

  if (!data) {
    return (
      <div className="screen">
        <Header title="Личка" hint={error ? 'Нет связи с сервером, пробую снова' : 'Загрузка'} />
        <Skeleton height={76} radius={16} />
        <Skeleton height={56 * 5} radius={18} />
        <Skeleton height={56 * 3} radius={18} />
      </div>
    )
  }

  const props = { data, act, back, showToast }
  return (
    <>
      {screen === 'home' ? <Home data={data} open={open} act={act} /> : null}
      {screen === 'reminders' ? <Reminders {...props} /> : null}
      {screen === 'unanswered' ? <Unanswered {...props} /> : null}
      {screen === 'autoreply' ? <Autoreply {...props} /> : null}
      {screen === 'deals' ? <Deals {...props} /> : null}
      {screen === 'orders' ? <Orders {...props} /> : null}
      {screen === 'connect' ? <Connect {...props} /> : null}
    </>
  )
}

type Act = (path: string, body: unknown, ok?: string) => Promise<void>
type ScreenProps = { data: AppState; act: Act; back: () => void; showToast: (m: string, t?: 'default' | 'success' | 'error') => void }

function Home({ data, open, act }: { data: AppState; open: (s: Screen) => void; act: Act }) {
  const user = getTelegramUser()
  const a = data.settings.autoreply
  const activeDeals = data.deals.filter((d) => d.status !== 'done').length
  const activeOrders = data.orders.filter((o) => o.step < 3).length

  useMainButton({ text: 'Напомнить в чате', onClick: () => switchInline('напомни 2ч ', `https://t.me/${data.bot}`) })

  return (
    <div className="screen">
      <Header title="Reshaps" hint={`Напоминания и договорённости · ${user?.first_name ?? data.me.name}`} />

      <div className={styles.stats}>
        <div className={styles.stat}>
          <span className={styles.statValue}>{data.reminders.length}</span>
          <span className={styles.statLabel}>напоминаний</span>
        </div>
        <div className={styles.stat}>
          <span className={styles.statValue}>{activeDeals}</span>
          <span className={styles.statLabel}>договорённостей</span>
        </div>
        <div className={styles.stat}>
          <span className={styles.statValue}>{activeOrders}</span>
          <span className={styles.statLabel}>заказов</span>
        </div>
      </div>

      <Section title="Функции">
        <List>
          <Cell
            icon={<BellRing size={20} />}
            iconColor="orange"
            title="Напомни про это"
            subtitle="Перешли сообщение боту или @бот напомни"
            value={data.reminders.length ? String(data.reminders.length) : undefined}
            chevron
            onClick={() => open('reminders')}
          />
          <Cell
            icon={<Handshake size={20} />}
            iconColor="green"
            title="Договорились"
            subtitle="Оба жмут ✅, бот напомнит"
            value={activeDeals ? String(activeDeals) : undefined}
            chevron
            onClick={() => open('deals')}
          />
          <Cell
            icon={<Package size={20} />}
            iconColor="cyan"
            title="Заказы"
            subtitle="Статус виден клиенту в чате"
            value={activeOrders ? String(activeOrders) : undefined}
            chevron
            onClick={() => open('orders')}
          />
          <Cell icon={<BookOpen size={20} />} iconColor="slate" title="Как пользоваться" chevron onClick={() => open('connect')} />
        </List>
      </Section>

      <Section title="Быстро">
        <List>
          <Cell
            icon={<Plus size={20} />}
            iconColor="pink"
            title="Новая договорённость"
            chevron
            onClick={() => switchInline('договор ', `https://t.me/${data.bot}`)}
          />
          <Cell
            icon={<Send size={20} />}
            iconColor="blue"
            title="Отправить карточку заказа"
            chevron
            onClick={() => switchInline('заказ ', `https://t.me/${data.bot}`)}
          />
          <Cell
            icon={<Timer size={20} />}
            iconColor="orange"
            title="Проверить напоминание"
            subtitle="Придёт в чат с ботом через минуту"
            onClick={() => void act('/api/test-reminder', {}, 'Через минуту придёт напоминание')}
          />
        </List>
      </Section>

      <Section
        title="Нужен Telegram Premium"
        footer="Работает через «Telegram для бизнеса → Чат-боты». Telegram пускает туда только с Premium"
      >
        <List>
          <Cell
            icon={<Moon size={20} />}
            iconColor="blue"
            title="Автоответ"
            subtitle="Занят, Сплю, В дороге с кнопкой «Срочно»"
            value={a.enabled ? STATUS_LABEL[a.status] : data.connected ? 'Выкл' : undefined}
            chevron
            onClick={() => open('autoreply')}
          />
          <Cell
            icon={<MessageCircle size={20} />}
            iconColor="red"
            title="Неотвеченные"
            subtitle="Напомню, кому не ответил"
            value={data.unanswered.length ? String(data.unanswered.length) : undefined}
            chevron
            onClick={() => open('unanswered')}
          />
          <Cell
            icon={<Crown size={20} />}
            iconColor={data.connected ? 'green' : 'slate'}
            title={data.connected ? 'Подключён к личкам' : 'Подключить к личкам'}
            subtitle="«.2ч» и /reshaps прямо в личке"
            chevron
            onClick={() => open('connect')}
          />
        </List>
      </Section>
    </div>
  )
}

function Reminders({ data, act, back }: ScreenProps) {
  useMainButton({ text: '', visible: false, onClick: () => {} })
  const onTap = async (id: string) => {
    const choice = await showPopup({
      title: 'Напоминание',
      message: 'Что сделать?',
      buttons: [
        { id: 'done', type: 'default', text: 'Готово' },
        { id: 'snooze', type: 'default', text: 'Через час' },
        { id: 'delete', type: 'destructive', text: 'Удалить' },
      ],
    })
    if (choice === 'done') void act(`/api/reminder/${id}`, { action: 'done' }, 'Готово')
    if (choice === 'snooze') void act(`/api/reminder/${id}`, { action: 'snooze', minutes: 60 }, 'Перенёс на час')
    if (choice === 'delete') void act(`/api/reminder/${id}`, { action: 'delete' }, 'Удалено')
  }
  return (
    <div className="screen">
      <Header title="Напоминания" hint="Придут в чат с ботом" />
      {data.reminders.length === 0 ? (
        <EmptyState
          icon={<BellRing size={28} />}
          title="Пока пусто"
          description={`Перешли боту любое сообщение и выбери время. Или в любом чате: @${data.bot} напомни 2ч купить билеты`}
        />
      ) : (
        <List>
          {data.reminders.map((r) => (
            <Cell
              key={r.id}
              icon={<BellRing size={20} />}
              iconColor="orange"
              title={r.contactName}
              subtitle={r.text}
              value={fmtWhen(r.dueAt)}
              onClick={() => void onTap(r.id)}
            />
          ))}
        </List>
      )}
      <Section title="Форматы">
        <Card>
          <div className={styles.steps}>
            <span>30м · 2ч · 1д — через сколько</span>
            <span>18:00 · завтра 10:00 · пт — когда</span>
            <span>вечером · утром — около 19:00 и 9:00</span>
            <span>В группе с ботом: ответь на сообщение .2ч или /remind 2ч</span>
          </div>
        </Card>
      </Section>
      <BrowserBack onBack={back} />
    </div>
  )
}

function Unanswered({ data, act, back }: ScreenProps) {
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

function Autoreply({ data, act, back }: ScreenProps) {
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

const DEAL_STATUS: Record<AppState['deals'][number]['status'], [string, BadgeTone]> = {
  pending: ['Ждём ✅', 'warning'],
  agreed: ['Договорились', 'success'],
  due: ['Срок', 'error'],
  done: ['Выполнено', 'neutral'],
}

function Deals({ data, act, back }: ScreenProps) {
  useMainButton({ text: 'Новая договорённость', onClick: () => switchInline('договор ', `https://t.me/${data.bot}`) })
  const onTap = async (id: string, status: string) => {
    if (status === 'done') return
    const choice = await showPopup({
      message: 'Отметить договорённость выполненной?',
      buttons: [
        { id: 'done', type: 'default', text: 'Выполнено' },
        { id: 'cancel', type: 'cancel' },
      ],
    })
    if (choice === 'done') void act(`/api/deal/${id}`, { action: 'done' }, 'Отмечено')
  }
  return (
    <div className="screen">
      <Header title="Договорились" hint="Карточки, где обе стороны жмут ✅" />
      {data.deals.length === 0 ? (
        <EmptyState
          icon={<Handshake size={28} />}
          title="Договорённостей пока нет"
          description={`В любом чате напиши @${data.bot} договор 500 грн до пт и отправь карточку`}
        />
      ) : (
        <List>
          {data.deals.map((d) => (
            <Cell
              key={d.id}
              icon={<Handshake size={20} />}
              iconColor={d.status === 'done' ? 'slate' : 'green'}
              title={d.text}
              subtitle={[d.partner ? `с ${d.partner}` : 'ждём вторую сторону', d.deadline ? `до ${fmtWhen(d.deadline)}` : ''].filter(Boolean).join(' · ')}
              value={DEAL_STATUS[d.status][0]}
              onClick={() => void onTap(d.id, d.status)}
            />
          ))}
        </List>
      )}
      {!isTelegramEnv() ? (
        <Button onClick={() => switchInline('договор ', `https://t.me/${data.bot}`)}>Новая договорённость</Button>
      ) : null}
      <BrowserBack onBack={back} />
    </div>
  )
}

const STEPS = ['Принят', 'В работе', 'Готово', 'Сдано']

function Orders({ data, act, back }: ScreenProps) {
  useMainButton({ text: 'Новый заказ', onClick: () => switchInline('заказ ', `https://t.me/${data.bot}`) })
  const onTap = async (o: AppState['orders'][number]) => {
    const buttons = [] as Array<{ id: string; type: 'default' | 'cancel' | 'destructive'; text?: string }>
    if (o.step < 3) buttons.push({ id: 'next', type: 'default', text: `▶️ ${STEPS[o.step + 1]}` })
    if (o.step > 0) buttons.push({ id: 'back', type: 'default', text: `↩ ${STEPS[o.step - 1]}` })
    buttons.push({ id: 'cancel', type: 'cancel' })
    const choice = await showPopup({ title: o.title, message: `Сейчас: ${o.stepName}. Клиент увидит новый статус в чате`, buttons })
    if (choice === 'next' || choice === 'back') void act(`/api/order/${o.id}`, { action: choice }, 'Статус обновлён')
  }
  return (
    <div className="screen">
      <Header title="Заказы" hint="Принят → В работе → Готово → Сдано" />
      {data.orders.length === 0 ? (
        <EmptyState
          icon={<Package size={28} />}
          title="Заказов пока нет"
          description={`В переписке с клиентом напиши @${data.bot} заказ Логотип до пт 3000 грн или .заказ … в подключённой личке`}
        />
      ) : (
        <List>
          {data.orders.map((o) => (
            <Cell
              key={o.id}
              icon={<Package size={20} />}
              iconColor={o.step === 3 ? 'slate' : o.step === 2 ? 'green' : 'cyan'}
              title={o.title}
              subtitle={[o.clientName, o.price, o.deadline ? `до ${fmtWhen(o.deadline)}` : ''].filter(Boolean).join(' · ') || 'Без срока'}
              value={o.stepName}
              onClick={() => void onTap(o)}
            />
          ))}
        </List>
      )}
      <Section footer="Оплаты нет, цена — просто текст. Менять статус может только тот, кто создал заказ">
        <span />
      </Section>
      {!isTelegramEnv() ? <Button onClick={() => switchInline('заказ ', `https://t.me/${data.bot}`)}>Новый заказ</Button> : null}
      <BrowserBack onBack={back} />
    </div>
  )
}

function Connect({ data, back }: ScreenProps) {
  useMainButton({ text: '', visible: false, onClick: () => {} })
  const r = data.rights
  return (
    <div className="screen">
      <Header title="Как пользоваться" hint="Всё основное работает без Premium" />
      <Section title="Напоминания">
        <List>
          <Cell icon={<Forward size={20} />} iconColor="orange" title="Перешли сообщение боту" subtitle="Или напиши текст, потом выбери время" />
          <Cell icon={<Send size={20} />} iconColor="blue" title={`@${data.bot} напомни 2ч …`} subtitle="В любом чате, напоминание придёт тебе" />
          <Cell icon={<Users size={20} />} iconColor="pink" title="В группе с ботом" subtitle="Ответь на сообщение .2ч или /remind 2ч" />
        </List>
      </Section>
      <Section title="Карточки в любом чате" footer="Чтобы получать напоминания, один раз нажми /start в чате с ботом">
        <List>
          <Cell icon={<Handshake size={20} />} iconColor="green" title={`@${data.bot} договор …`} subtitle="500 грн до пт — оба жмут ✅" />
          <Cell icon={<Package size={20} />} iconColor="cyan" title={`@${data.bot} заказ …`} subtitle="Логотип до пт 3000 грн" />
        </List>
      </Section>
      <Section title="С Telegram Premium" footer="Бот видит только личные чаты, которые ты выбрал">
        <Card>
          <div className={styles.badges}>
            <Badge tone={data.connected ? 'success' : 'neutral'}>{data.connected ? 'Подключён' : 'Не подключён'}</Badge>
            {data.connected ? <Badge tone={r.canReply ? 'success' : 'warning'}>Отвечать {r.canReply ? '✓' : '✗'}</Badge> : null}
            {data.connected ? <Badge tone={r.canDeleteAll ? 'success' : 'warning'}>Удалять {r.canDeleteAll ? '✓' : '✗'}</Badge> : null}
          </div>
        </Card>
        <List>
          <Cell icon={<span>1</span>} iconColor="slate" title="Настройки → Telegram для бизнеса" subtitle="Раздел «Чат-боты»" />
          <Cell icon={<span>2</span>} iconColor="slate" title={`Введи @${data.bot}`} subtitle="«Все личные чаты», можно исключить" />
          <Cell icon={<span>3</span>} iconColor="slate" title="Права" subtitle="«Отвечать» и «Удалять сообщения»" />
        </List>
      </Section>
      <BrowserBack onBack={back} />
    </div>
  )
}
