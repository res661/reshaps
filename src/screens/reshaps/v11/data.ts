/** Макет v11: интересы, задания, демо-данные разделов. Живой бэкенд свайпа не подменяем. */

export const INTERESTS = [
  { id: 'friends', title: 'Друзья', text: 'Стрики, вопрос дня, дуэли', color: 'blue', emoji: '👋' },
  { id: 'couples', title: 'Пары', text: 'Свидания, вопросы, вишлист', color: 'pink', emoji: '💕' },
  { id: 'chats', title: 'Чаты', text: 'Лиги групповых чатов', color: 'purple', emoji: '💬' },
  { id: 'discover', title: 'Открытия', text: 'Свайп каналов и групп', color: 'cyan', emoji: '✨' },
] as const

export type InterestId = (typeof INTERESTS)[number]['id']

export const STORAGE_KEY = 'reshaps.v11.prefs'

export type Prefs = {
  interests: InterestId[]
  pins: InterestId[]
  order: InterestId[]
}

export const DEFAULT_PREFS: Prefs = {
  interests: ['friends', 'couples', 'chats', 'discover'],
  pins: ['friends', 'couples', 'discover'],
  order: ['friends', 'couples', 'chats', 'discover'],
}

export type Task = {
  id: string
  section: InterestId
  title: string
  hint: string
  coins: number
  xp: number
  done: boolean
}

export const TASKS: Task[] = [
  { id: 't-q', section: 'friends', title: 'Ответить на вопрос дня', hint: 'В паре с Сашей', coins: 20, xp: 30, done: false },
  { id: 't-streak', section: 'friends', title: 'Поддержать стрик', hint: '14 дней с Сашей', coins: 15, xp: 20, done: true },
  { id: 't-duel', section: 'friends', title: 'Принять дуэль', hint: 'Саша уже ждёт', coins: 25, xp: 40, done: false },
  { id: 't-date', section: 'couples', title: 'Подтвердить свидание', hint: 'Суббота, кино', coins: 20, xp: 30, done: false },
  { id: 't-wish', section: 'couples', title: 'Добавить в вишлист', hint: 'Идея для Миши', coins: 10, xp: 15, done: true },
  { id: 't-league', section: 'chats', title: 'Сыграть в лиге', hint: 'Клуб настолок, 3-е место', coins: 20, xp: 30, done: false },
  { id: 't-swipe', section: 'discover', title: 'Свайпнуть 5 каналов', hint: 'Открытия дня', coins: 15, xp: 25, done: false },
]

export const PROFILE = {
  name: 'Анна',
  level: 7,
  xp: 420,
  xpMax: 600,
  coins: 1240,
}

export const FRIENDS = [
  { id: 'sasha', name: 'Саша', streak: 14, status: 'Вызывает на дуэль', online: true, color: '#0a84ff' },
  { id: 'lena', name: 'Лена', streak: 6, status: 'Ждёт твой ответ', online: true, color: '#bf5af2' },
  { id: 'max', name: 'Макс', streak: 2, status: 'Стрик под угрозой', online: false, color: '#ff9f0a' },
]

export const DAILY_Q = {
  title: 'Вопрос дня для двоих',
  text: 'Что тебя больше всего порадовало на этой неделе?',
  with: 'Саша',
  expires: 'осталось 6 ч',
}

export const DUEL = {
  from: 'Саша',
  title: 'Дуэль · Кино и сериалы',
  best: 3,
  you: 1,
  them: 1,
  q: 'Как зовут робота в «Стен-Ли»… шутка. Кто режиссёр «Дюны» (2021)?',
  answers: ['Дени Вильнёв', 'Кристофер Нолан', 'Ридли Скотт', 'Зак Снайдер'],
  correct: 0,
}

export const COUPLE = {
  partner: 'Миша',
  since: '1 год и 3 месяца',
  date: { title: 'Вечернее кино под пледом', when: 'Суббота, 20:00', place: 'У вас дома', status: 'ждёт подтверждения' },
  questions: [
    { q: 'Куда ты хочешь съездить вдвоём этой весной?', a: 'Миша ответил · твоя очередь' },
    { q: 'Какой ужин приготовить в воскресенье?', a: 'Оба ответили' },
  ],
}

export const WISHES = [
  { id: 'w1', title: 'Пластинка Radiohead', from: 'Миша', done: false },
  { id: 'w2', title: 'Завтрак в постель', from: 'Анна', done: false },
  { id: 'w3', title: 'Прогулка на закате без телефонов', from: 'Миша', done: true },
]

export const LEAGUES = [
  { id: 'board', title: 'Клуб настолок', league: 'Бронза', place: 3, of: 24, pts: 42, delta: '+8' },
  { id: 'kino', title: 'Фильмы по пятницам', league: 'Серебро', place: 11, of: 18, pts: 27, delta: '−2' },
  { id: 'cook', title: 'Готовим вместе', league: 'Золото', place: 7, of: 12, pts: 61, delta: '+1' },
]

export const LEAGUE_TABLE = [
  { place: 1, name: 'Ира', pts: 58, me: false },
  { place: 2, name: 'Костя', pts: 51, me: false },
  { place: 3, name: 'Ты', pts: 42, me: true },
  { place: 4, name: 'Настя', pts: 40, me: false },
  { place: 5, name: 'Ваня', pts: 33, me: false },
]

export function loadPrefs(): Prefs | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const p = JSON.parse(raw) as Prefs
    if (!Array.isArray(p.interests) || !p.interests.length) return null
    return p
  } catch {
    return null
  }
}

export function savePrefs(p: Prefs) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(p))
}

export function tasksFor(interests: InterestId[]): Task[] {
  return TASKS.filter((t) => interests.includes(t.section))
}
