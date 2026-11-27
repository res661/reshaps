import { loadEnv } from './env.ts'
loadEnv()

const { flush } = await import('./db.ts')
const { tg } = await import('./tg.ts')
const { state } = await import('./bot/core.ts')
const { handleUpdate } = await import('./bot/handlers.ts')
const { tick } = await import('./bot/scheduler.ts')
const { startHttp } = await import('./http.ts')

const PORT = Number(process.env.PORT ?? 3100)
state.webappUrl = process.env.WEBAPP_URL ?? ''

// Свой чат с ботом + инлайн только для карточек из приложения. Без бизнес-подключений и чтения групп
const ALLOWED = ['message', 'callback_query', 'inline_query', 'chosen_inline_result']

async function setup() {
  const me = await tg<{ username: string }>('getMe')
  state.botUsername = me.username
  console.log(`[bot] @${me.username}`)
  if (state.webappUrl) {
    await tg('setChatMenuButton', {
      menu_button: { type: 'web_app', text: 'Reshaps', web_app: { url: state.webappUrl } },
    }).catch((e) => console.warn('[bot] menu', (e as Error).message))
  }
  await tg('deleteWebhook', { drop_pending_updates: false }).catch(() => {})
  await tg('setMyCommands', {
    commands: [
      { command: 'start', description: 'Что умеет Reshaps' },
      { command: 'app', description: 'Открыть приложение' },
    ],
  }).catch(() => {})
  await tg('setMyDescription', {
    description:
      'Reshaps — второй слой Telegram. Настрой в приложении живую карточку и отправь в любой чат: общий список дел, «Шпион» и викторины, анонимный опрос про друзей, тест «насколько знаешь меня», настроение пары. Кнопки работают у всех, карточка обновляется на глазах. А ещё отзывы, напоминания и сохранённое.',
  }).catch(() => {})
  await tg('setMyShortDescription', { short_description: 'Живые карточки для чатов: списки, игры, опросы, тесты, настроение' }).catch(() => {})
}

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
          await handleUpdate(u)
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
setInterval(() => void tick(), 15_000)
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
