# Дизайн-система

Правила для всех экранов Mini App. Новый экран не вводит свои цвета, радиусы, тени и шрифты. Если правило нужно изменить — сначала меняется этот файл и `src/styles/theme.css`.

Референс: Tribute, тёмная тема, карточки, цветные плитки иконок. Светлая тема включается сама, через переменные Telegram.

## Стек

- React, TypeScript, Vite
- Скрипт `telegram-web-app.js` в `index.html`
- Мобильная колонка 360–430px (`max-width: 430px`)
- Только системный шрифт: `-apple-system, 'SF Pro', Roboto, sans-serif`
- Иконки: `lucide-react`
- Токена бота в клиенте нет. Сервер читает `BOT_TOKEN` из окружения

## Цвета

Токены в `src/styles/theme.css`. Значения темы — переменные Telegram, в скобках запасной тёмный цвет.

| Токен | Значение |
| --- | --- |
| `--bg` | `var(--tg-theme-bg-color, #181818)` |
| `--card` | `var(--tg-theme-secondary-bg-color, #232323)` |
| `--text` | `var(--tg-theme-text-color, #fff)` |
| `--hint` | `var(--tg-theme-hint-color, #8a8a8e)` |
| `--link` | `var(--tg-theme-link-color, #3a8bfd)` |
| `--accent` | `var(--tg-theme-button-color, #3a8bfd)` |
| `--on-accent` | `var(--tg-theme-button-text-color, #fff)` |
| `--danger` | `var(--tg-theme-destructive-text-color, #ff453a)` |

Плитки иконок, фиксированные:

| Токен | Цвет |
| --- | --- |
| blue | `#2f7cf6` |
| red | `#ff3b4e` |
| purple | `#6c5ce7` |
| green | `#2ecc71` |
| orange | `#ff9500` |
| cyan | `#32ade6` |
| pink | `#ff5fa2` |
| slate | `#6b7a99` |

Статусы:

| Токен | Цвет |
| --- | --- |
| `--success` | `#34c759` |
| `--error` | `#ff453a` |
| `--warning` | `#ff9f0a` |

Светлая тема не дублируется отдельной палитрой. В Telegram `--tg-theme-*` уже светлые или тёмные, и `--bg` / `--card` / `--text` / `--hint` / `--link` / `--accent` / `--on-accent` / `--danger` подхватывают их. На `[data-theme="light"]` линия становится `rgba(0, 0, 0, 0.06)`, иначе `rgba(255, 255, 255, 0.06)`.

Вне клиента по умолчанию тёмный запасной вид. `?theme=light` в браузере подставляет светлые значения тех же переменных, чтобы проверить экран без Telegram.

## Глубина

Тени не используем. Глубина только за счёт `--bg` и `--card`. Рамки редкие: `1px` цвета `--line`.

## Отступы

Шкала: 4, 8, 12, 16, 24.

- Боковые поля страницы: 12
- Между блоками: 8–12
- Снизу и сверху к полям добавляется безопасная зона: `env(safe-area-inset-*)` плюс переменные контентной зоны Telegram `--tg-content-safe-area-inset-*`

## Радиусы

| Элемент | Радиус |
| --- | --- |
| Карточки | 16–20, в токенах 18 |
| Кнопки | 12–14, в токенах 13 |
| Плитка иконки | 10 |
| Поле | 12 |
| История | 18 |
| Шторка | 20 20 0 0 |
| Чипы, бейджи, переключатель | 999 |

## Типографика

`line-height: 1.3`. Без капса, без декоративных шрифтов, без подключения файлов шрифтов.

| Роль | Размер / вес |
| --- | --- |
| Заголовок экрана | 20–24 / 600, токен 22 |
| Заголовок карточки и ячейки | 16–17 / 500, токен 16 |
| Крупное число | 32–40 / 700, токен 36 |
| Подсказка | 13–14 / 400, цвет `--hint`, токен 13 |
| Мелкие подписи | 11–12, токен 12 |
| Кнопка | 16 / 600 |
| Подпись истории | 12 / 700, белая |
| Подпись быстрого действия | 13 |

## Движение

Переходы интерфейса 150–250мс, `ease-out`. В токенах 200мс. Нажатие кнопки, быстрого действия, истории и чипа: `scale(0.97)` и затемнение (`brightness(0.92)`). Ячейка списка только темнеет фоном, без масштаба.

Пульс скелетона длиннее (1.2с): цикл в 200мс не читается как загрузка. `prefers-reduced-motion` отключает анимации.

## Текст

Весь интерфейс на русском. Короткие фразы, без точки в конце. Вопрос можно закончить вопросительным знаком.

## Нажатия

Минимальная зона нажатия 44×44. Если рисунок ниже (чип 34px, дорожка переключателя 31px), кликабельная область всё равно не меньше 44px.

У каждого компонента есть те состояния, которые для него имеют смысл: обычное, нажатое, недоступное, загрузка, ошибка, пусто.

## Компоненты

Каждый компонент — свой файл в `src/components`.

### Card

Фон `--card`, радиус 18, без тени. Обрезка по радиусу.

### Section и List

`Section` — подпись 12px цвета `--hint` над блоком и необязательная сноска. `List` — карточка без внутренних полей, в ней ячейки.

### IconTile и Cell

Плитка 36×36, радиус 10, цветной фон, белая иконка 20px.

Ячейка 52–56px (минимум 54), заголовок 16px. Справа значение цвета `--hint` и шеврон. Вся строка нажимается. Разделитель врезанный: 1px `--line`, начинается после плитки (64px) или с 16px, если плитки нет. `disabled` — непрозрачность 0.4. `loading` — спиннер справа, без затемнения. `error` — заголовок и значение цветом `--danger`.

### QuickActions

Сетка в 3 колонки, промежуток 8, высота около 64. Иконка сверху, подпись 13px. Фон `--card`, радиус 16.

### Button

Варианты: `primary`, `secondary`, `ghost`, `danger`. Высота 48–52 (токен 50), на всю ширину, 16/600. `disabled` — непрозрачность 0.4. `:active` — `scale(0.97)` и затемнение. `loading` — спиннер, кнопка не нажимается и не тускнеет.

- primary: фон `--accent`, текст `--on-accent`
- secondary: фон `--card`, текст `--text`
- ghost: прозрачный фон, текст `--accent`
- danger: фон `--danger`, белый текст

### StoriesRow

Горизонтальный ряд, `scroll-snap-type: x mandatory`, полоса прокрутки скрыта. Плитка 100×110, радиус 18, градиентный фон. Белая жирная подпись 12px внизу слева.

### Chips и Tabs

Высота рисунка 32–36 (34), радиус 999, зона нажатия 44. Активный: фон `--accent`, текст `--on-accent`. Неактивный: фон `--card`. `disabled` — непрозрачность 0.4. Чипы можно выбрать несколько, вкладка одна.

### Input

Высота 48, фон `--card`, радиус 12, без рамки в покое. Плейсхолдер цвета `--hint`. Фокус: кольцо 1.5px `--accent`. Подпись над полем 13px цвета `--hint`. Ошибка: кольцо и текст `--danger`. `disabled` — непрозрачность 0.4.

### Switch, Checkbox, Radio

Вид как в iOS и Telegram. Переключатель справа в строке: дорожка 51×31, бегунок 27px, включено — `--accent`. Чекбокс и радио слева, отметка `--accent`. Строка не ниже 54px, у недоступного непрозрачность 0.4.

### Badge

Пилюля радиуса 999, текст 12. Тона: нейтральный, accent, success, error, warning.

### HeroBalance

Подпись-подсказка, крупное число, справа пилюля-тег.

### BottomSheet

Радиус 20 20 0 0, ручка сверху, тёмный фон-затемнение. Закрытие свайпом вниз или нажатием на фон. Пока шторка закрыта, она не перехватывает нажатия.

### EmptyState

Иконка, заголовок, подсказка, необязательное действие. Фон карточки.

### Skeleton

Пульсирующий блок. Им показывают загрузку списка или карточки.

### Toast

Появляется на 2–3с (2.5с) над безопасной зоной. Тона: обычный, success, error. Success и error дают haptic notification.

## Telegram

Поведение в `src/lib/telegram.ts`.

На старте, если объект WebApp есть:

- `tg.ready()`
- `tg.expand()`
- `tg.setHeaderColor('secondary_bg_color')`
- На телефоне (`ios`, `android`) при Bot API 8.0+ — `requestFullscreen()` и `disableVerticalSwipes()`
- фон страницы `bg_color`, чтобы не мигала чужая заливка

Дальше:

- Слушать `themeChanged` и заново применять цвета и цвет шапки
- Пользователь берётся из `initDataUnsafe.user`
- Вложенный экран показывает системную BackButton и не рисует свою стрелку. В браузере, где BackButton нет, допустима текстовая кнопка «Назад» и история `history.back()`
- Главное действие экрана — MainButton через хук `useMainButton`. В браузере то же действие — обычная кнопка
- Хаптика: `impact` light на нажатие, `notification` success или error на исход
- Подтверждения через `showConfirm` и `showPopup`, не через `alert`. Вне Telegram те же вызовы открывают карточку в стиле системы
- Отступы: `max(env(safe-area-inset-*), --tg-safe-area-inset-*)` плюс `--tg-content-safe-area-inset-*`. В полноэкранном режиме верх не заходит под кнопки Telegram. Значения обновляются по `safeAreaChanged`, `contentSafeAreaChanged`, `fullscreenChanged`

Проверка `initData` на сервере — `server/validateInitData.ts`. Это заготовка: HMAC по токену из `BOT_TOKEN`, без HTTP. Поле `hash` из строки проверки исключается, `signature` остаётся (отдельная схема Ed25519 для третьих сторон его как раз исключает).

## Что не делать

- Не добавлять тени, градиентный текст, капс и второй шрифт
- Не рисовать свою кнопку «назад» со стрелкой внутри Telegram
- Не класть токен бота в клиент, в репозиторий и в `VITE_`-переменные
- Не собирать продуктовые сценарии, пока для них нет отдельной задачи. Витрина на `/` — только демонстрация компонентов

## Reshaps: iOS Settings direction (Nov 2026)

The Reshaps mini app follows Apple iOS Settings minimalism.

- **Background** pure black `#000` in dark mode. Light mode maps to Telegram vars (`secondary_bg`, `section_bg`, `section_separator`).
- **Groups** `#1c1c1e`, radius 26px, 16px side margins, 20px between groups, grey 13px group title above, optional footer below.
- **Rows** ~60px, 30×30 icon tile with radius 7 and a 19px white glyph, 17px title, grey value + chevron on the right, 0.5px hairline separator that starts after the icon.
- **Home**: large bold "Reshaps" (34/700), one-line subtitle, search field, swipeable banner carousel with dots, then sections with clean rows only (icon + name + chevron; grey value only for counts, «Скоро» or «Premium»). No stats or descriptions on home.
- **Detail page** per function: hero tile + title (+ subtle «Скоро» badge), stat cells for live functions, «Что делает», «Как пользоваться» with tappable command chips (they open inline mode), «Где работает» chips, MainButton for the main action.
- **Working screens**: large title + floating glassy round «+» (no shadow), create forms in a bottom sheet with MainButton as the submit.
- **Status card**: kind label, bold title, emoji status + step count, segmented progress bar, grey meta line.
- **Motion**: iOS push/pop slide between screens, haptics on taps, BackButton for navigation, fullscreen with safe areas on mobile.
- **@ first**: onboarding and help show `@reshapsbot …` as the main entry; slash commands are secondary.

## Приватность и личка (t500–t502)

- Все сообщения из личек (`business_message`) обрабатывает только `server/bot/business.ts`. Не-команды отбрасываются сразу; в базе — только метаданные «Неотвеченных» (id, имя, время).
- Экран «Что хранит Reshaps» (`/api/mydata`, GET — данные пользователя, DELETE — удалить всё) и «Конфиденциальность» — простым языком, без технических деталей.
- От имени владельца бот шлёт только карточки по его команде и включённый им автоответ. Меню `/reshaps` приходит владельцу в чат с ботом. «Срочно» — url-кнопка `t.me/<bot>?start=urgent_<id>`.
- В сообщениях от имени аккаунта нельзя: `web_app`, `switch_inline_query*` — `sendAsOwner` их вырезает и проверяет, что Telegram вернул `reply_markup`.
- Чат с ботом: одна строка + максимум один ряд кнопок.

## Статус (t505–t527)

- С t527 статус НЕ пишется в имя Telegram: живёт в Reshaps и подставляется в автоответ. `restoreLegacyNames()` при старте один раз возвращает настоящее имя тем, кому прошлая версия дописала «· 🚗 …».

### Было (t505–t507)

- Ряд плиток под баннером на главной: 🚗 В дороге, 🎮 Играю, 😴 Сплю, 💼 Работаю, недавние свои, «＋ Свой». Касание — поставить, повторное касание / долгое нажатие / «Снять» — снять. Под рядом — чипы таймера.
- «Свой»: эмодзи-сетка, поле, превью «Имя · 🚗 …», счётчик до 64 символов (last_name), таймер, недавние (✕ — убрать).
- Сервер: `server/bot/status.ts`, `setBusinessAccountName` (право «Изменение имени»), оригинальное имя хранится и возвращается при снятии, по таймеру, при отключении или «Удалить всё». Активный статус задаёт текст автоответа.

## Мои отзывы (t527)

- Услуги владельца, рейтинг «4.9 · 37 отзывов», публичная страница (`/api/reviews/:uid`, `t.me/<bot>?start=reviews_<uid>`, мини-апп `?reviews=<uid>`).
- Отзыв только через карточку «Оцени работу»: `.отзыв [услуга]` в личке, `@bot отзыв`, «Попросить отзыв» в приложении (prepared message), звёзды на сданном заказе. Одна карточка — один отзыв; владелец оценить себя не может.
- Комментарий: `start=review_<id>` → оценка → одно сообщение до 300 символов (ожидание 15 мин, в памяти).
- Счётчик нажатий `db.taps`: ключ функции → число, без пользователей и текста.
