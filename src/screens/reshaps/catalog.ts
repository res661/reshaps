import type { LucideIcon } from 'lucide-react'
import {
  Bookmark,
  BellRing,
  CalendarClock,
  Cake,
  CircleCheckBig,
  FolderKanban,
  Handshake,
  Images,
  Medal,
  MessageCircle,
  Moon,
  Package,
  Trophy,
  VenetianMask,
} from 'lucide-react'
import type { TileColor } from '../../components/IconTile.tsx'

export type ScreenName = 'reminders' | 'deals' | 'orders' | 'tasks' | 'projects' | 'notes' | 'autoreply' | 'unanswered'
export type Where = 'chat' | 'app' | 'bot'

export type Step = { text: string; code?: string }

export type Feature = {
  id: string
  title: string
  tagline: string
  icon: LucideIcon
  color: TileColor
  section: SectionId
  live: boolean
  premium?: boolean
  screen?: ScreenName
  keywords: string
  what: string
  steps: Step[]
  where: Where[]
  tryInline?: string
}

export type SectionId = 'dm' | 'friends' | 'work' | 'channels' | 'premium'

export const SECTIONS: Array<{ id: SectionId; title: string }> = [
  { id: 'dm', title: 'В личке' },
  { id: 'friends', title: 'В чатах с друзьями' },
  { id: 'work', title: 'Для работы и бизнеса' },
  { id: 'channels', title: 'Для авторов каналов' },
  { id: 'premium', title: 'Premium' },
]

export const WHERE_LABEL: Record<Where, string> = {
  chat: 'В чате',
  app: 'В приложении',
  bot: 'Через бота',
}

export const FEATURES: Feature[] = [
  {
    id: 'reminders',
    title: 'Напоминания',
    tagline: 'Напомню о любом сообщении в нужное время',
    icon: BellRing,
    color: 'orange',
    section: 'dm',
    live: true,
    screen: 'reminders',
    keywords: 'напомни напоминание время',
    what: 'Ставишь напоминание на сообщение, мысль или дело. В нужный момент оно придёт в чат с ботом с цитатой и кнопками «+1 час», «Завтра», «Готово».',
    steps: [
      { text: 'В любом чате набери', code: '@reshapsbot напомни 2ч купить билеты' },
      { text: 'Или перешли сообщение боту и нажми «Напомнить»' },
      { text: 'В группе с ботом ответь на сообщение', code: '.2ч' },
    ],
    where: ['chat', 'bot', 'app'],
    tryInline: 'напомни 2ч ',
  },
  {
    id: 'notes',
    title: 'Сохранённое',
    tagline: 'Важное из переписок — по папкам',
    icon: Bookmark,
    color: 'yellow',
    section: 'dm',
    live: true,
    screen: 'notes',
    keywords: 'сохранить заметки папки теги избранное',
    what: 'Сохраняй адреса, ссылки, идеи и списки из любых чатов. Всё раскладывается по папкам: Важное, Идеи, Ссылки, Покупки или твой #тег.',
    steps: [
      { text: 'Перешли сообщение боту' },
      { text: 'Нажми «Сохранить» и выбери папку' },
      { text: 'Найди всё здесь, в приложении' },
    ],
    where: ['bot', 'app'],
  },
  {
    id: 'deals',
    title: 'Договорились',
    tagline: 'Обещание, которое не забудут оба',
    icon: Handshake,
    color: 'blue',
    section: 'friends',
    live: true,
    screen: 'deals',
    keywords: 'договор обещание долг спор',
    what: 'Карточка договорённости прямо в чате. Обе стороны жмут ✅, в срок бот напомнит каждому. Карточка обновляется у всех сама.',
    steps: [
      { text: 'В чате набери', code: '@reshapsbot договор 500 грн до пт' },
      { text: 'Второй человек жмёт «Подтверждаю»' },
      { text: 'В срок оба получат напоминание' },
    ],
    where: ['chat', 'app'],
    tryInline: 'договор ',
  },
  {
    id: 'meetup',
    title: 'Когда собираемся',
    tagline: 'Общее свободное время без сотни сообщений',
    icon: CalendarClock,
    color: 'purple',
    section: 'friends',
    live: false,
    keywords: 'встреча время собраться',
    what: 'Каждый отмечает, когда свободен, бот сам находит общее время, закрепляет его и напоминает всем.',
    steps: [{ text: 'Позови бота в чат' }, { text: 'Каждый отмечает свободные часы' }, { text: 'Бот выбирает время и напоминает' }],
    where: ['chat'],
  },
  {
    id: 'birthday',
    title: 'ДР скрытно',
    tagline: 'Сбор на подарок, о котором не знает именинник',
    icon: Cake,
    color: 'pink',
    section: 'friends',
    live: false,
    keywords: 'день рождения подарок сбор',
    what: 'Бот пишет всем, кроме именинника, прямо в той же группе: вишлист, сбор, кто что дарит.',
    steps: [{ text: 'Укажи именинника и дату' }, { text: 'Бот соберёт идеи и деньги' }, { text: 'В день рождения — поздравление от всех' }],
    where: ['chat'],
  },
  {
    id: 'album',
    title: 'Альбом недели',
    tagline: 'Лучшие фото чата одной сторис',
    icon: Images,
    color: 'cyan',
    section: 'friends',
    live: false,
    keywords: 'фото альбом сторис',
    what: 'Раз в неделю бот собирает лучшие фото из чата в красивую карточку, которую можно выложить в сторис.',
    steps: [{ text: 'Добавь бота в чат' }, { text: 'В воскресенье придёт альбом' }],
    where: ['chat'],
  },
  {
    id: 'spy',
    title: 'Шпион',
    tagline: 'Игра на 3 минуты прямо в чате',
    icon: VenetianMask,
    color: 'indigo',
    section: 'friends',
    live: false,
    keywords: 'игра шпион мафия',
    what: 'Роли приходят каждому лично прямо внутри группы. Ведущий не нужен, раунд на пару минут.',
    steps: [{ text: 'Набери @reshapsbot шпион' }, { text: 'Каждый получает роль' }, { text: 'Ищите шпиона' }],
    where: ['chat'],
  },
  {
    id: 'orders',
    title: 'Заказы',
    tagline: 'Клиент видит статус заказа сам',
    icon: Package,
    color: 'cyan',
    section: 'work',
    live: true,
    screen: 'orders',
    keywords: 'заказ клиент статус фриланс',
    what: 'Живая карточка заказа: Принят → В работе → Готово → Сдано. Отправь её клиенту — каждый раз, когда меняешь статус, у него обновляется сама.',
    steps: [
      { text: 'Создай заказ здесь или набери', code: '@reshapsbot заказ Логотип до пт 3000 грн' },
      { text: 'Нажми «Отправить в чат» и выбери клиента' },
      { text: 'Меняй статус — клиент видит прогресс' },
    ],
    where: ['chat', 'app', 'bot'],
    tryInline: 'заказ ',
  },
  {
    id: 'tasks',
    title: 'Дела',
    tagline: 'Задача со статусом, которую видит и другой',
    icon: CircleCheckBig,
    color: 'green',
    section: 'work',
    live: true,
    screen: 'tasks',
    keywords: 'дело задача статус',
    what: 'Карточка дела: Новое → В работе → Готово. Отправь её тому, кто ждёт, и он увидит, как продвигается.',
    steps: [
      { text: 'Создай дело здесь или набери', code: '@reshapsbot дело Забрать посылку' },
      { text: 'Отправь карточку в чат' },
      { text: 'Двигай статус — карточка обновится у всех' },
    ],
    where: ['chat', 'app', 'bot'],
    tryInline: 'дело ',
  },
  {
    id: 'projects',
    title: 'Проект',
    tagline: 'Общий список, где каждый берёт свою часть',
    icon: FolderKanban,
    color: 'blue',
    section: 'work',
    live: true,
    screen: 'projects',
    keywords: 'проект команда список задачи беру сделал',
    what: 'Карточка с пунктами для команды или друзей. Любой участник чата жмёт «Беру» и «Сделал», карточка обновляется у всех: кто что взял, что готово и общий прогресс.',
    steps: [
      { text: 'В чате набери', code: '@reshapsbot проект Ремонт: обои; плитка; свет' },
      { text: 'Или создай здесь и нажми «Отправить в чат»' },
      { text: 'Участники жмут «Беру» и «Сделал»' },
    ],
    where: ['chat', 'app'],
    tryInline: 'проект ',
  },
  {
    id: 'league',
    title: 'Лига прогнозов',
    tagline: 'Сезон угадаек с таблицей лидеров',
    icon: Trophy,
    color: 'orange',
    section: 'channels',
    live: false,
    keywords: 'прогноз канал лига',
    what: 'Серия «угадай итог» для подписчиков канала: очки, сезоны и таблица лидеров в комментариях.',
    steps: [{ text: 'Подключи бота к каналу' }, { text: 'Публикуй прогнозы' }, { text: 'Бот считает очки' }],
    where: ['chat'],
  },
  {
    id: 'ranks',
    title: 'Ранги читателей',
    tagline: 'Звания самым активным в комментариях',
    icon: Medal,
    color: 'yellow',
    section: 'channels',
    live: false,
    keywords: 'ранги читатели комментарии',
    what: 'Бот сам выдаёт звания вроде «Ветеран» и «Топ-прогнозист» за активность в комментариях канала.',
    steps: [{ text: 'Добавь бота в обсуждение канала' }, { text: 'Настрой звания' }],
    where: ['chat'],
  },
  {
    id: 'autoreply',
    title: 'Автоответ',
    tagline: 'Занят, Сплю, В дороге — с кнопкой «Срочно»',
    icon: Moon,
    color: 'indigo',
    section: 'premium',
    live: false,
    premium: true,
    screen: 'autoreply',
    keywords: 'автоответ занят сплю',
    what: 'Бот отвечает за тебя один раз каждому собеседнику. Если человеку срочно, он жмёт кнопку и тебе приходит уведомление.',
    steps: [
      { text: 'Нужен Telegram Premium' },
      { text: 'Настройки → Telegram для бизнеса → Чат-боты' },
      { text: 'Добавь @reshapsbot и выбери статус' },
    ],
    where: ['chat', 'app'],
  },
  {
    id: 'unanswered',
    title: 'Неотвеченные',
    tagline: 'Напомню, кому ты забыл ответить',
    icon: MessageCircle,
    color: 'red',
    section: 'premium',
    live: false,
    premium: true,
    screen: 'unanswered',
    keywords: 'неотвеченные ответ',
    what: 'Если на сообщение никто не ответил сутки, бот напомнит тебе в чате с ним.',
    steps: [{ text: 'Нужен Telegram Premium' }, { text: 'Подключи бота в «Чат-ботах»' }],
    where: ['bot', 'app'],
  },
]

export const BANNERS: Array<{ id: string; label: string; title: string; feature: string; from: string; to: string; icon: LucideIcon }> = [
  { id: 'live', label: 'Новое', title: 'Живые карточки', feature: 'orders', from: '#0a84ff', to: '#5e5ce6', icon: Package },
  { id: 'deal', label: 'В любом чате', title: '@reshapsbot договор', feature: 'deals', from: '#30d158', to: '#0a9a8c', icon: Handshake },
  { id: 'meetup', label: 'Скоро', title: 'Когда собираемся', feature: 'meetup', from: '#bf5af2', to: '#ff375f', icon: CalendarClock },
]
