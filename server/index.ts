/* eslint-disable @typescript-eslint/no-explicit-any */
import { loadBoxEnv, loadEnv } from './env.ts'
import { startPayloadReply } from './ether/share.ts'
loadBoxEnv()
loadEnv()

const { flush } = await import('./db.ts')
const { flush: flushPulse } = await import('./pulse/store.ts')
const { flushEther } = await import('./ether/store.ts')
const { tg } = await import('./tg.ts')
const { state } = await import('./bot/core.ts')
const { handleUpdate } = await import('./bot/handlers.ts')
const { tick } = await import('./bot/scheduler.ts')
const { startHttp } = await import('./http.ts')
const { handleSwipeUpdate } = await import('./swipe/bot.ts')
const { handlePulseUpdate, installPulseNotify } = await import('./pulse/bot.ts')
const { handleEtherUpdate, installEtherHooks } = await import('./ether/bot.ts')
const { channelsEnabled } = await import('./pulse/flag.ts')
const { handleFlameUpdate, installFlameHooks } = await import('./flame/bot.ts')
const { flushFlame } = await import('./flame/store.ts')
const { handlePostInline } = await import('./ether/inline.ts')
const { baseUrl } = await import('./ether/share.ts')

const PORT = Number(process.env.PORT ?? 3100)
state.webappUrl = process.env.WEBAPP_URL ?? ''

// Режим «макет дизайна» (по умолчанию): бот отвечает только на /start кнопкой «Открыть»,
// без инлайна, напоминаний, таймеров стриков и рисования карточек. Полная версия: RESHAPS_FULL=1
const DESIGN = process.env.RESHAPS_FULL !== '1'
// Свайп живой всегда: my_chat_member + channel_post + пересланные посты. Остальные функции — макет, пока нет RESHAPS_FULL=1.
const ALLOWED = DESIGN
  ? ['message', 'edited_message', 'my_chat_member', 'channel_post', 'pre_checkout_query', 'inline_query', 'callback_query', 'widget_query']
  : ['message', 'edited_message', 'callback_query', 'inline_query', 'chosen_inline_result', 'my_chat_member', 'channel_post', 'pre_checkout_query', 'widget_query']
// Общий огонёк: callback_query (кнопки fl:*) и widget_query (виджет в личке) обрабатывает только flame/bot.ts

async function designUpdate(u: any) {
  const msg = u.message
  if (!msg || msg.chat?.type !== 'private') return
  if (msg.forward_origin || msg.forward_from_chat || msg.forward_date) return
  if (!/^\/start\b/.test(String(msg.text ?? ''))) return
  const url = state.webappUrl
  const payload = String(msg.text ?? '').split(/\s+/)[1] ?? ''
  const share = startPayloadReply(payload)
  if (share) {
    const markup = { inline_keyboard: [[share.button]] }
    if (share.photo) {
      const sent = await tg('sendPhoto', { chat_id: msg.chat.id, photo: share.photo, caption: share.text, parse_mode: 'HTML', reply_markup: markup }).catch(() => null)
      if (sent) return
    }
    await tg('sendMessage', { chat_id: msg.chat.id, text: share.text, parse_mode: 'HTML', reply_markup: markup })
    return
  }
  await tg('sendMessage', {
    chat_id: msg.chat.id,
    text: '👋 <b>Reshaps</b> — Рестайм в Telegram.\n\nКороткие посты, которые появляются и исчезают: на час или на сутки, потом их нет. Можно написать от себя, анонимно или от канала.',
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
  installPulseNotify()
  installEtherHooks()
  installFlameHooks()
  if (state.webappUrl) {
    await tg('setChatMenuButton', {
      menu_button: { type: 'web_app', text: 'Reshaps', web_app: { url: state.webappUrl } },
    }).catch((e) => console.warn('[bot] menu', (e as Error).message))
  }
  await tg('deleteWebhook', { drop_pending_updates: false }).catch(() => {})
  await tg('setMyCommands', {
    commands: DESIGN ? [{ command: 'start', description: 'Открыть Reshaps' }, { command: 'flame', description: 'Общий огонёк' }] : [
      { command: 'start', description: 'Что умеет Reshaps' },
      { command: 'app', description: 'Открыть приложение' },
      { command: 'space', description: 'Общее пространство — ссылка для друга или группы' },
      { command: 'flame', description: 'Общий огонёк' },
    ],
  }).catch(() => {})
  await tg('setMyDescription', {
    description:
      'Рестайм: короткие посты, которые живут от часа до суток и исчезают. Пиши анонимно или от своего канала, продлевай понравившиеся посты звёздами.',
  }).catch(() => {})
  await tg('setMyShortDescription', { short_description: 'Короткие посты, которые исчезают' }).catch(() => {})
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
          if (await handleFlameUpdate(u as any)) {
            console.log(`[upd] ${kind} flame ${Date.now() - t0}ms`)
            continue
          }
          // инлайн-запрос p_/pt_/ps_<id>: карточка поста Рестайма via @бот (остальные запросы — как раньше)
          if ((u as any).inline_query && (await handlePostInline((u as any).inline_query, baseUrl()))) continue
          // в макете чужие кнопки по-прежнему не обрабатываем (раньше их апдейты вообще не приходили)
          if (DESIGN && (u as any).callback_query) continue
          if (channelsEnabled()) await handleSwipeUpdate(u as any)
          const etherDone = await handleEtherUpdate(u as any)
          const pulseDone = await handlePulseUpdate(u as any)
          if (!etherDone && !pulseDone) await (DESIGN ? designUpdate(u) : handleUpdate(u))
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
console.log(DESIGN ? '[mode] пульс живой; свайп каналов скрыт (RESHAPS_CHANNELS=1 чтобы показать)' : '[mode] полная версия')
process.on('SIGINT', () => {
  flush(); flushPulse(); flushEther(); flushFlame()
  process.exit(0)
})
process.on('SIGTERM', () => {
  flush(); flushPulse(); flushEther(); flushFlame()
  process.exit(0)
})
console.log('[poll] started')
void poll()
