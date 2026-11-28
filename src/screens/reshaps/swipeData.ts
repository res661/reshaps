// Демо-колода «Свайп каналов». Все каналы, посты и цифры вымышлены — это макет.
const img = (name: string) => `${import.meta.env.BASE_URL}swipe/${name}.jpg`

export type Reaction = { e: string; n: number }
export type Post =
  | { id: string; kind: 'photo'; photo: string; text: string; views: number; time: string; reactions: Reaction[]; comments?: number }
  | { id: string; kind: 'text'; title?: string; text: string; views: number; time: string; reactions: Reaction[]; comments?: number }

export type Channel = {
  id: string
  title: string
  username: string
  /** эмодзи или буква на градиенте — как аватар-заглушка в Telegram */
  avatar: string
  colors: [string, string]
  subscribers: number
  topic: string
  verified?: boolean
  boosted?: boolean
  about: string
  rules?: string
  tags?: string[]
  vibe?: string
  postsPerDay: number
  /** средний охват поста, % */
  reach: number
  posts: Post[]
  kind?: 'channel' | 'group'
  avatarUrl?: string
  joinUrl?: string
  joinLabel?: 'Подписаться' | 'Вступить'
  demo?: boolean
}

export const TOPICS = ['Все', 'Еда', 'Путешествия', 'IT', 'Игры', 'Книги', 'Финансы']

export const CHANNELS: Channel[] = [
  {
    id: 'espresso',
    title: 'Утренний эспрессо',
    username: 'morning_espresso_demo',
    avatar: '☕',
    colors: ['#ffb347', '#e0662a'],
    subscribers: 48_300,
    topic: 'Еда',
    verified: true,
    boosted: true,
    about: 'Кофейни, зерно и рецепты на каждое утро. Без рекламы бариста-курсов, честно.',
    postsPerDay: 2,
    reach: 41,
    posts: [
      {
        id: 'e1',
        kind: 'photo',
        photo: img('coffee'),
        text: 'Флэт уайт с сердечком и круассан — идеальная пятница ☀️\nНашли кофейню, где обжаривают зерно прямо в зале. Адрес — в комментариях.',
        views: 12_400,
        time: '09:12',
        reactions: [
          { e: '❤️', n: 842 },
          { e: '🔥', n: 213 },
          { e: '☕', n: 96 },
        ],
        comments: 48,
      },
      {
        id: 'e2',
        kind: 'text',
        title: 'Как не пересушить пуровер',
        text: '1. Вода 92–94°, не кипяток\n2. Помол — как морская соль\n3. Цветение 30 секунд\nСохрани, пригодится завтра утром.',
        views: 9_100,
        time: 'вчера',
        reactions: [{ e: '👍', n: 530 }],
        comments: 21,
      },
    ],
  },
  {
    id: 'kod',
    title: 'Код без паники',
    username: 'code_no_panic_demo',
    avatar: 'К',
    colors: ['#6a8dff', '#3a4fd8'],
    subscribers: 126_000,
    topic: 'IT',
    verified: true,
    about: 'Разработка простыми словами: разборы багов, советы для джунов и мемы по пятницам.',
    postsPerDay: 3,
    reach: 37,
    posts: [
      {
        id: 'k1',
        kind: 'text',
        title: '🧯 Прод упал в пятницу вечером',
        text: 'Что делать по шагам:\n• не паниковать и не пушить «быстрый фикс»\n• откатить последний релиз\n• написать в чат команды, что происходит\n• разбор — в понедельник, на свежую голову\n\n#советы #джунам',
        views: 31_800,
        time: '18:40',
        reactions: [
          { e: '😁', n: 1_204 },
          { e: '💯', n: 377 },
        ],
        comments: 112,
      },
      {
        id: 'k2',
        kind: 'text',
        text: 'Опрос недели: табы или пробелы? Голосуем в комментариях, результаты в понедельник 👇',
        views: 22_500,
        time: 'вчера',
        reactions: [{ e: '🤔', n: 640 }],
        comments: 389,
      },
    ],
  },
  {
    id: 'gory',
    title: 'Горы на выходные',
    username: 'mountains_weekend_demo',
    avatar: '⛰️',
    colors: ['#5ed1a5', '#1f8f74'],
    subscribers: 22_700,
    topic: 'Путешествия',
    about: 'Маршруты на 1–2 дня, снаряжение без переплат и самые красивые рассветы.',
    postsPerDay: 1,
    reach: 52,
    posts: [
      {
        id: 'g1',
        kind: 'photo',
        photo: img('mountains'),
        text: 'Рассвет над облаками — ради этого стоило выйти в 3 утра 🌄\nМаршрут 9 км, набор 1100 м. Трек и советы — в закрепе.',
        views: 8_700,
        time: '07:05',
        reactions: [
          { e: '😍', n: 1_032 },
          { e: '🔥', n: 288 },
        ],
        comments: 64,
      },
    ],
  },
  {
    id: 'pasta',
    title: 'Паста по-домашнему',
    username: 'home_pasta_demo',
    avatar: '🍝',
    colors: ['#ff7a7a', '#d63b3b'],
    subscribers: 67_900,
    topic: 'Еда',
    about: 'Ужин за 20 минут из того, что есть в холодильнике. Рецепты проверены на себе.',
    postsPerDay: 1,
    reach: 45,
    posts: [
      {
        id: 'p1',
        kind: 'photo',
        photo: img('pasta'),
        text: 'Ригатони в томатном соусе с базиликом 🍅\nВсего 6 ингредиентов и 20 минут. Рецепт — в карточке ниже.',
        views: 15_200,
        time: '19:30',
        reactions: [
          { e: '🤤', n: 978 },
          { e: '❤️', n: 402 },
        ],
        comments: 37,
      },
      {
        id: 'p2',
        kind: 'text',
        text: 'Секрет соуса: ложка воды от пасты в конце — и он становится шелковым. Попробуйте сегодня.',
        views: 11_000,
        time: 'вчера',
        reactions: [{ e: '👍', n: 615 }],
      },
    ],
  },
  {
    id: 'pixel',
    title: 'Пиксельный вечер',
    username: 'pixel_evening_demo',
    avatar: '👾',
    colors: ['#b678ff', '#6b36d9'],
    subscribers: 18_400,
    topic: 'Игры',
    about: 'Пиксель-арт, инди-игры и уютные вечерние стримы. Каждую неделю — конкурс рисунков.',
    postsPerDay: 2,
    reach: 58,
    posts: [
      {
        id: 'x1',
        kind: 'photo',
        photo: img('pixel'),
        text: 'Ночной город 64×48 от подписчицы — победитель конкурса недели 🏆\nТема следующей недели: «Зимний лес».',
        views: 6_900,
        time: '21:15',
        reactions: [
          { e: '🔥', n: 512 },
          { e: '👾', n: 140 },
        ],
        comments: 29,
      },
    ],
  },
  {
    id: 'knigi',
    title: 'Тихий книжный',
    username: 'quiet_books_demo',
    avatar: 'Т',
    colors: ['#f6c768', '#d9952a'],
    subscribers: 9_800,
    topic: 'Книги',
    about: 'Одна книга в неделю и короткая цитата на ночь. Без спойлеров.',
    postsPerDay: 1,
    reach: 63,
    posts: [
      {
        id: 'b1',
        kind: 'text',
        title: '📖 Цитата на ночь',
        text: '«Самые важные разговоры случаются по дороге домой».\n\nА какую книгу вы сейчас читаете? Соберём список на выходные.',
        views: 4_300,
        time: '22:00',
        reactions: [
          { e: '❤️', n: 388 },
          { e: '🙏', n: 52 },
        ],
        comments: 74,
      },
    ],
  },
  {
    id: 'dengi',
    title: 'Деньги без драмы',
    username: 'money_no_drama_demo',
    avatar: '₽',
    colors: ['#4fc3f7', '#1e88e5'],
    subscribers: 84_100,
    topic: 'Финансы',
    verified: true,
    about: 'Личный бюджет, подушка безопасности и как не тратить всё до зарплаты.',
    postsPerDay: 2,
    reach: 33,
    posts: [
      {
        id: 'd1',
        kind: 'text',
        title: 'Правило 24 часов',
        text: 'Хочется купить что-то дороже 3000 ₽? Добавь в заметки и подожди сутки. В 7 случаях из 10 желание проходит само.',
        views: 27_600,
        time: '12:00',
        reactions: [
          { e: '💯', n: 1_480 },
          { e: '👍', n: 902 },
        ],
        comments: 96,
      },
    ],
  },
]

/** Мой канал на экране «Добавить свой канал» — последние посты, из которых админ выбирает 1–2 */
export const MY_CHANNEL = {
  title: 'Мой канал о кофе',
  username: 'my_coffee_demo',
  avatar: 'М',
  colors: ['#ffb347', '#e0662a'] as [string, string],
  subscribers: 3_240,
  posts: [CHANNELS[0].posts[0], CHANNELS[0].posts[1], CHANNELS[3].posts[0], CHANNELS[3].posts[1]] as Post[],
}

export function fmtSubs(n: number): string {
  const word = (k: number) => {
    const a = k % 100
    const b = k % 10
    if (a >= 11 && a <= 14) return 'подписчиков'
    if (b === 1) return 'подписчик'
    if (b >= 2 && b <= 4) return 'подписчика'
    return 'подписчиков'
  }
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace('.', ',').replace(',0', '')} млн подписчиков`
  if (n >= 10_000) return `${Math.round(n / 1000)} тыс. подписчиков`
  return `${n.toLocaleString('ru-RU')} ${word(n)}`
}

export function fmtViews(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace('.', ',')}M`
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace('.', ',').replace(',0', '')}K`
  return String(n)
}

export function fmtMembers(n: number): string {
  const word = (k: number) => {
    const a = k % 100
    const b = k % 10
    if (a >= 11 && a <= 14) return 'участников'
    if (b === 1) return 'участник'
    if (b >= 2 && b <= 4) return 'участника'
    return 'участников'
  }
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace('.', ',').replace(',0', '')} млн ${word(1_000_000)}`
  if (n >= 10_000) return `${Math.round(n / 1000)} тыс. ${word(1000)}`
  return `${n.toLocaleString('ru-RU')} ${word(n)}`
}
