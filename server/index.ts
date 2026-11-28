/* eslint-disable @typescript-eslint/no-explicit-any */
import { loadBoxEnv, loadEnv } from './env.ts'
loadBoxEnv()
loadEnv()

const { flush } = await import('./db.ts')
const { tg } = await import('./tg.ts')
const { state } = await import('./bot/core.ts')
const { handleUpdate } = await import('./bot/handlers.ts')
const { tick } = await import('./bot/scheduler.ts')
const { startHttp } = await import('./http.ts')
const { handleSwipeUpdate } = await import('./swipe/bot.ts')

const PORT = Number(process.env.PORT ?? 3100)
state.webappUrl = process.env.WEBAPP_URL ?? ''

// Режим «макет дизайна» (по умолчанию): бот отвечает только на /start кнопкой «Открыть»,
// без инлайна, напоминаний, таймеров стриков и рисования карточек. Полная версия: RESHAPS_FULL=1
const DESIGN = process.env.RESHAPS_FULL !== '1'
// Свайп живой всегда: my_chat_member + channel_post + пересланные посты. Остальные функции — макет, пока нет RESHAPS_FULL=1.
const ALLOWED = DESIGN
  ? ['message', 'my_chat_member', 'channel_post']
  : ['message', 'callback_query', 'inline_query', 'chosen_inline_result', 'my_chat_member', 'channel_post']

async function designUpdate(u: any) {
  const msg = u.message
  if (!msg || msg.chat?.type !== 'private') return
  if (msg.forward_origin || msg.forward_from_chat || msg.forward_date) return
  if (!/^\/start\b/.test(String(msg.text ?? ''))) return
  const url = state.webappUrl
  await tg('sendMessage', {
    chat_id: msg.chat.id,
    text: '👋 <b>Reshaps</b> — свайп каналов и чатов.\n\n1. Добавь @reshapsbot <b>админом</b> в свой канал или группу\n2. Открой приложение → «Свой канал/чат»\n3. Выбери 1–2 поста (или перешли их сюда) и опубликуй\n\nС другого аккаунта карточка появится в колоде. Остальные разделы приложения пока в виде макета.',
    parse_mode: 'HTML',
    reply_markup: url ? { inline_keyboard: [[{ text: 'Открыть', web_app: { url } }]] } : undefined,
  })
}

async function setup() {
  const me = await tg<{ username: string; has_main_web_app?: boolean }>('getMe')
  state.botUsername = me.username
  state.mainApp = Boolean(me.has_main_web_app)
  console.log(`[links] ${state.shortName ? `t.me/${me.username}/${state.shortName}?startapp=` : state.mainApp ? `t.me/${me.username}?startapp=` : `t.me/${me.username}?start= (Main Mini App выключено)`}`)
  console.log(`[bot] @${me.username}`)
  if (state.webappUrl) {
    await tg('setChatMenuButton', {
      menu_button: { type: 'web_app', text: 'Reshaps', web_app: { url: state.webappUrl } },
    }).catch((e) => console.warn('[bot] menu', (e as Error).message))
  }
  await tg('deleteWebhook', { drop_pending_updates: false }).catch(() => {})
  await tg('setMyCommands', {
    commands: DESIGN ? [{ command: 'start', description: 'Открыть Reshaps' }] : [
      { command: 'start', description: 'Что умеет Reshaps' },
      { command: 'app', description: 'Открыть приложение' },
      { command: 'space', description: 'Общее пространство — ссылка для друга или группы' },
    ],
  }).catch(() => {})
  await tg('setMyDescription', {
    description:
      'Reshaps — второй слой Telegram. Настрой в приложении живую карточку и отправь в любой чат: общий список дел, «Шпион» и викторины, анонимный опрос про друзей, тест «насколько знаешь меня», настроение пары. Кнопки работают у всех, карточка обновляется на глазах. А ещё отзывы, напоминания и сохранённое.',
  }).catch(() => {})
  await tg('setMyShortDescription', { short_description: 'Живые карточки для чатов: списки, игры, опросы, тесты, настроение' }).catch(() => {})
}

// Main Mini App включают в BotFather — подхватываем без перезапуска
setInterval(() => {
  void tg<{ has_main_web_app?: boolean }>('getMe')
    .then((me) => {
      if (Boolean(me.has_main_web_app) !== state.mainApp) console.log(`[links] Main Mini App: ${me.has_main_web_app ? 'вкл' : 'выкл'}`)
      state.mainApp = Boolean(me.has_main_web_app)
    })
    .catch(() => {})
}, 5 * 60_000)

let offset = 0
async function poll() {
  for (;;) {
    try {
      const updates = await tg<Array<{ update_id: number }>>(
        'getUpdates',
        { offset, timeout: 25, allowed_updates: ALLOWED },
        35000,
      )
      for (const u of updates) {
        offset = u.update_id + 1
        // только тип апдейта, без содержимого
        const kind = Object.keys(u).find((k) => k !== 'update_id') ?? '?'
        const t0 = Date.now()
        try {
          await handleSwipeUpdate(u as any)
          await (DESIGN ? designUpdate(u) : handleUpdate(u))
          console.log(`[upd] ${kind} ok ${Date.now() - t0}ms`)
        } catch (e) {
          console.error(`[upd] ${kind} failed:`, (e as Error).message)
        }
      }
    } catch (err) {
      console.warn('[poll]', (err as Error).message)
      await new Promise((r) => setTimeout(r, 3000))
    }
  }
}

startHttp(PORT)
await setup()
// в макете — никаких фоновых задач (напоминания, стрики, перерисовка карточек)
if (!DESIGN) setInterval(() => void tick(), 15_000)
console.log(DESIGN ? '[mode] свайп каналов живой; остальные экраны — макет' : '[mode] полная версия')
process.on('SIGINT', () => {
  flush()
  process.exit(0)
})
process.on('SIGTERM', () => {
  flush()
  process.exit(0)
})
console.log('[poll] started')
void poll()
