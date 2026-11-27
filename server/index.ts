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

// Только свой чат с ботом и кнопки в нём: без инлайна, групп и бизнес-подключений
const ALLOWED = ['message', 'callback_query']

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
    description: 'Reshaps — отзывы о твоей работе в одной ссылке. Создай ссылку «Оценить» в приложении и отправь клиенту: звёзды и пара слов за 10 секунд. А ещё напоминания и сохранённое.',
  }).catch(() => {})
  await tg('setMyShortDescription', { short_description: 'Отзывы о твоей работе в одной ссылке' }).catch(() => {})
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
