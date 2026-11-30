# Reshaps · деплой на Cloudflare Pages через GitHub

## 1. Что уже готово

- Supabase URL: `https://yffehaxxyvlttlmajttu.supabase.co`
- Publishable key уже вставлен в `public/findmy.html`.
- Таблицы `players` и `signals` отвечают (`200`).
- Реальный upsert игрока проверен.
- Realtime двух клиентов проверен: второй клиент увидел первого на карте.
- Realtime-сигнал проверен: получатель получил `wave` и Dynamic Toast.

## 2. Почему текущий `trycloudflare.com` — не Pages

`https://themes-distance-once-legacy.trycloudflare.com` — это временный quick tunnel
с локального сервера, а не Cloudflare Pages. Он:

- живёт, пока запущен локальный сервер/туннель;
- не связан с GitHub;
- не обновляется от `git push`;
- меняет URL после перезапуска.

Поэтому для постоянного адреса нужен Cloudflare Pages (или Worker).

## 3. GitHub → Cloudflare Pages

Если репозиторий уже есть, а Cloudflare Pages уже подключён к нему:

1. Открой локальный клон репозитория.
2. Перенеси в него изменённые файлы:
   - `public/findmy.html`;
   - при необходимости `supabase-schema.sql`.
3. Закоммить и запушь:
   ```bash
   git add public/findmy.html supabase-schema.sql
   git commit -m "Add Supabase Realtime multiplayer"
   git push origin main
   ```
4. Cloudflare Pages сам запустит новый деплой.

### Настройки Cloudflare Pages

- Framework preset: `Vite`
- Build command: `npm run build`
- Build output directory: `dist`
- Root directory: `/` (если `package.json` в корне репозитория)
- Node.js: `22` или новее

После сборки приложение будет доступно по адресу:

```text
https://<project-name>.pages.dev/findmy.html
```

или на твоём домене.

## 4. Если Cloudflare Pages ещё не подключён

1. Зайди в Cloudflare Dashboard.
2. **Workers & Pages → Create → Pages → Connect to Git**.
3. Выбери GitHub-аккаунт и репозиторий.
4. Выбери ветку `main`.
5. Укажи build settings из раздела выше.
6. Нажми **Save and Deploy**.
7. Дальше каждый `git push` в `main` будет деплоить автоматически.
8. В **Custom domains** добавь свой домен, если нужен.

## 5. Важно: Telegram-бот не живёт на Cloudflare Pages

Cloudflare Pages — только статика. Эндпоинт `/bot/webhook` обслуживает
`server/index.ts`, поэтому:

- либо сервер бота остаётся на Node-хостинге (VPS, Render, Railway и т.п.);
- либо webhook переносится в отдельный Cloudflare Worker.

После получения постоянного URL приложения:

1. Обнови `PUBLIC_APP_URL` в `.env` сервера.
2. Перезапусти сервер.
3. Переустанови webhook Telegram на адрес сервера, а не Pages.

Если сервер остаётся на текущем туннеле, бот продолжит работать только пока
туннель запущен.

## 6. Очистка тестовых записей

Тестовые строки скрыты с карты (`lng/lat = null`), но их лучше удалить в SQL Editor:

```sql
delete from public.players
where id like 'qa_%';

delete from public.signals
where from_id like 'qa_%'
   or to_id like 'qa_%';
```

Publishable/anon key не удаляет строки из-за RLS — очистку делай в Supabase SQL Editor
или через service role.

## 7. Проверка после деплоя

1. Открой Pages URL в Telegram.
2. Выбери Дом.
3. Открой `players` в Supabase — должна появиться твоя строка.
4. Открой приложение у подруги/друга с их Telegram-аккаунтами.
5. Они должны появиться в кластере своего города.
6. Отправь сигнал из карточки — у получателя должен появиться Toast/заморозка.
