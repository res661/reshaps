import { loadEnv } from './env.ts'
loadEnv()

const { flush } = await import('./db.ts')
const { tg } = await import('./tg.ts')
const { state } = await import('./bot/core.ts')
const { handleUpdate } = await import('./bot/handlers.ts')
const { refreshConnections } = await import('./bot/business.ts')
const { restoreLegacyNames } = await import('./bot/status.ts')
const { tick } = await import('./bot/scheduler.ts')
const { startHttp } = await import('./http.ts')

const PORT = Number(process.env.PORT ?? 3100)
state.webappUrl = process.env.WEBAPP_URL ?? ''

const ALLOWED = [
  'message',
  'widget_query',
  'callback_query',
  'inline_query',
  'chosen_inline_result',
  'business_connection',
  'business_message',
  'edited_business_message',
  'deleted_business_messages',
]

async function setup() {
  const me = await tg<{ username: string; has_main_web_app?: boolean }>('getMe')
  state.botUsername = me.username
  state.hasMainApp = Boolean(me.has_main_web_app)
  console.log(`[bot] @${me.username}`)
  if (state.webappUrl) {
    await tg('setChatMenuButton', {
      menu_button: { type: 'web_app', text: 'Reshaps', web_app: { url: state.webappUrl } },
    }).catch((e) => console.warn('[bot] menu', (e as Error).message))
  }
  await tg('deleteWebhook', { drop_pending_updates: false }).catch(() => {})
  await refreshConnections().catch((e) => console.warn('[bot] connections', (e as Error).message))
  await restoreLegacyNames().catch((e) => console.warn('[status] restore', (e as Error).message))
  const { repairInlineKeyboards } = await import('./bot/live.ts')
  void repairInlineKeyboards().catch((e) => console.warn('[cards] repair', (e as Error).message))
  await tg('setMySettings', {
    supports_inline_queries: true,
    inline_query_placeholder: 'договор 500 грн до пт',
    inline_feedback_share_denominator: 1,
    can_connect_to_business: true,
    can_join_groups: true,
    // «.2ч» ответом в группе: без этого бот видит в группах только команды
    can_read_all_group_messages: true,
  }).catch((e) => console.warn('[bot] setMySettings', (e as Error).message))
  await tg('setMyCommands', {
    commands: [
      { command: 'start', description: 'Что умеет Reshaps' },
      { command: 'reshaps', description: 'Меню функций' },
      { command: 'app', description: 'Открыть приложение' },
      { command: 'widget', description: 'Виджет дня' },
    ],
  }).catch(() => {})
  await tg('setMyDescription', {
    description: 'Умная личка: напоминания о сообщениях, неотвеченные, автоответ без Premium, договорённости и заказы прямо в чате',
  }).catch(() => {})
  await tg('setMyShortDescription', { short_description: 'Умная личка: напомни, автоответ, договорились' }).catch(() => {})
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
