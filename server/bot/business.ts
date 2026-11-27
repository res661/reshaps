/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Reshaps · обработка личек владельца («Автоматизация чатов», business_message).
 *
 * Этот модуль — единственное место, куда приходят сообщения из личных переписок
 * пользователя. Правила, которые здесь соблюдаются:
 *
 *  1. Текст чужих сообщений НЕ сохраняется. Сообщение обрабатывается в памяти и
 *     сразу отбрасывается. В базу попадают только метаданные для «Неотвеченных»:
 *     id чата, имя собеседника, время последнего входящего/исходящего.
 *  2. Обычные сообщения владельца тоже не сохраняются — только время ответа.
 *  3. Реагируем только на команды владельца, начинающиеся с точки (или /reshaps):
 *     .2ч / .30м / .завтра — напоминание; .заказ / .дело / .договор / .проект / .отзыв — карточка.
 *     Команда удаляется из чата (если есть право удалять).
 *     Единственный случай, когда сохраняется текст: владелец сам ответил «.2ч» на
 *     сообщение — цитата нужна для напоминания и удаляется через сутки после срабатывания.
 *  4. Собеседникам бот сам ничего не пишет. Исключение — автоответ, который владелец
 *     явно включил в приложении (по умолчанию выключен).
 *  5. Изменённые и удалённые сообщения (edited/deleted_business_message) игнорируются.
 */
import type { Deal, Order, Owner, Project } from '../db.ts'
import { countTap, db, getOwner, newId, save } from '../db.ts'
import { extractDeadline, formatWhen, parseOrder, parseProject, parseReminderCommand } from '../parse.ts'
import { esc, tgSafe } from '../tg.ts'
import { installFallback, recipientHasReshaps } from './fallback.ts'
import { newRequest, renderReview, reviewScreen, sendReviewPhoto } from './reviews.ts'
import { matchLiveCommand, newLive, onLiveStart, sendLiveBusiness, sendProfile } from './live.ts'
import {
  HOUR,
  MIN,
  addReminder,
  appRow,
  autoreplyText,
  describe,
  getThread,
  inSchedule,
  mention,
  nameOf,
  openChatRow,
  renderDeal,
  renderOrder,
  renderProject,
  rows,
  sendOwner,
  short,
  state,
} from './core.ts'


installFallback()

/** Бонус: если собеседник сам пользуется Reshaps — дублируем просьбу в его чат с ботом (там кнопки работают) */
async function pushToBotChat(userId: number, title: string, r: { text: string; markup: unknown }) {
  if (!recipientHasReshaps(userId)) return
  const ok = await tgSafe('sendMessage', { chat_id: userId, text: `${title}\n\n${r.text}`, parse_mode: 'HTML', reply_markup: r.markup, link_preview_options: { is_disabled: true } })
  console.log(`[push] review request to bot chat: ${ok ? 'ok' : 'failed'}`)
}

// ---------- Подключение ----------

function applyConnection(bc: any): Owner {
  const owner = getOwner(bc.user.id, nameOf(bc.user), bc.user.username)
  owner.connectionId = bc.id
  owner.userChatId = bc.user_chat_id
  owner.connected = Boolean(bc.is_enabled)
  const r = bc.rights ?? {}
  owner.rights = {
    canReply: Boolean(r.can_reply ?? bc.can_reply),
    canDeleteAll: Boolean(r.can_delete_all_messages),
    canRead: Boolean(r.can_read_messages),
    canDeleteSent: Boolean(r.can_delete_sent_messages || r.can_delete_all_messages),
    canEditName: Boolean(r.can_edit_name),
  }
  db.connections[bc.id] = owner.id
  save()
  return owner
}

/** При старте перечитываем права подключений: новые права (например «Изменение имени») видны сразу */
export async function refreshConnections() {
  for (const id of Object.keys(db.connections)) {
    const bc = await tgSafe<any>('getBusinessConnection', { business_connection_id: id })
    if (bc) applyConnection(bc)
  }
}

export async function onConnection(bc: any) {
  const owner = applyConnection(bc)
  if (!owner.connected) {
    await sendOwner(owner, 'Reshaps отключён от личек')
    return
  }
  const need = [!owner.rights.canReply ? '«Отвечать»' : '', !owner.rights.canDeleteAll ? '«Удалять»' : ''].filter(Boolean)
  await sendOwner(
    owner,
    `✅ Reshaps в твоих личках. Ответь на сообщение <code>.2м</code> — напомню${need.length ? `\n<i>Включи право ${need.join(' и ')}</i>` : ''}`,
    rows(appRow()),
  )
}

async function ownerByConnection(connId: string): Promise<Owner | null> {
  const id = db.connections[connId]
  if (id) return db.owners[String(id)] ?? null
  const bc = await tgSafe<any>('getBusinessConnection', { business_connection_id: connId })
  return bc ? applyConnection(bc) : null
}

async function deleteCommand(owner: Owner, msg: any) {
  if (!owner.rights.canDeleteAll) return
  await tgSafe('deleteBusinessMessages', {
    business_connection_id: msg.business_connection_id,
    message_ids: [msg.message_id],
  })
}

// ---------- Меню /reshaps ----------

/** Меню /reshaps приходит владельцу в чат с ботом — собеседник его не видит */
function businessMenu(owner: Owner, chat: { id: number; first_name?: string; last_name?: string; title?: string }) {
  const on = owner.settings.autoreply.enabled
  return {
    text: `Личка с <b>${esc(nameOf(chat))}</b>\n<i>Карточки прямо в чате: .заказ · .договор · .проект · .дело</i>`,
    markup: rows([
      { text: '⏰ Через 2 ч', callback_data: `m:r:${chat.id}` },
      { text: on ? '🌙 Автоответ: выкл' : '🌙 Автоответ: вкл', callback_data: 'm:a' },
    ]),
  }
}

/** Кнопки, которые Telegram не поддерживает в сообщениях от имени аккаунта (web_app, switch_inline_*) */
const BUSINESS_BAD = ['web_app', 'switch_inline_query', 'switch_inline_query_current_chat', 'switch_inline_query_chosen_chat', 'login_url', 'pay', 'callback_game']

function businessSafe(markup: any) {
  if (!markup?.inline_keyboard) return markup
  const clean = markup.inline_keyboard
    .map((row: any[]) => row.filter((btn) => !BUSINESS_BAD.some((k) => k in btn)))
    .filter((row: any[]) => row.length)
  return { inline_keyboard: clean }
}

function countButtons(markup: any): number {
  return (markup?.inline_keyboard ?? []).reduce((a: number, r: any[]) => a + r.length, 0)
}

/**
 * Отправка от имени владельца. Проверяем, что Telegram вернул сообщение с кнопками
 * (Message.reply_markup), и если нет — досылаем их через editMessageReplyMarkup
 */
export async function sendAsOwner(kind: string, params: Record<string, unknown>) {
  const markup = businessSafe(params.reply_markup)
  const sent = await tgSafe<any>('sendMessage', { ...params, reply_markup: markup })
  if (!sent) return null
  const want = recipientHasReshaps(params.chat_id) ? 0 : countButtons(markup)
  const got = countButtons(sent.reply_markup)
  console.log(`[business] ${kind} buttons sent=${want} returned=${got}`)
  if (want && !got) {
    const fixed = await tgSafe('editMessageReplyMarkup', {
      business_connection_id: params.business_connection_id,
      chat_id: params.chat_id,
      message_id: sent.message_id,
      reply_markup: markup,
    })
    console.log(`[business] ${kind} markup re-sent: ${fixed ? 'ok' : 'failed'}`)
  }
  return sent
}


// ---------- Сообщения в личках владельца ----------

export async function onBusinessMessage(msg: any) {
  if (msg.chat?.type !== 'private') return
  const owner = await ownerByConnection(msg.business_connection_id)
  if (!owner) return
  const now = Date.now()
  // Метаданные для «Неотвеченных»: id чата, имя, время. Текст сюда не пишется никогда
  const thread = getThread(owner, msg.chat)
  const fromOwner = msg.from?.id === owner.id
  const text: string = (msg.text ?? '').trim()

  if (msg.via_bot || msg.sender_business_bot) console.log(`[biz-msg] via_bot=${msg.via_bot ? 'yes' : 'no'} sender_business_bot=${msg.sender_business_bot ? 'yes' : 'no'} from_owner=${fromOwner} buttons=${countButtons(msg.reply_markup)}`)
  // Сообщения, отправленные ботом от имени владельца (автоответ, карточки), не считаются ответом
  if (msg.sender_business_bot || msg.is_from_offline) return

  if (fromOwner) {
    if (/^\/reshaps(@\w+)?$/i.test(text) || text === '.меню') {
      await deleteCommand(owner, msg)
      const menu = businessMenu(owner, msg.chat)
      await sendOwner(owner, menu.text, menu.markup, true)
      return
    }
    const liveCmd = matchLiveCommand(text, true)
    if (liveCmd) {
      await deleteCommand(owner, msg)
      if (!owner.rights.canReply) {
        await sendOwner(owner, 'Чтобы карточки появлялись в личке, включи боту право «Отвечать на сообщения» в настройках автоматизации чатов')
        return
      }
      countTap(`dm.live.${liveCmd.kind}`)
      if (liveCmd.kind === 'profile') {
        await sendProfile(owner.id, { chatId: msg.chat.id, connectionId: msg.business_connection_id })
        return
      }
      const card = newLive(liveCmd.kind, owner, liveCmd.body)
      if (!card) {
        await sendOwner(owner, 'Формат: <code>.скинь 500 за билеты до пт</code> или <code>.скинь 2400 на 4 пицца</code>')
        return
      }
      const sentLive = await sendLiveBusiness(card, msg.business_connection_id, msg.chat.id, (r) =>
        sendAsOwner('live', { business_connection_id: msg.business_connection_id, chat_id: msg.chat.id, text: r.text, parse_mode: 'HTML', reply_markup: r.markup }),
      )
      if (sentLive && recipientHasReshaps(msg.chat.id)) await onLiveStart(msg.chat.id, card.id)
      return
    }
    const reviewCmd = text.match(/^[./](отзыв|оцени)(?:\s+(.+))?$/is)
    if (reviewCmd) {
      await deleteCommand(owner, msg)
      countTap('dm.review')
      const req = newRequest(owner, reviewCmd[2])
      req.status = 'open'
      let where = owner.rights.canReply && process.env.CARD_STYLE === 'preview' ? await sendReviewPhoto(req, msg.business_connection_id, msg.chat.id) : null
      if (where) req.preview = true
      else where = await sendBusinessCard(owner, msg, renderReview(req))
      if (where) req.business = where
      save()
      await pushToBotChat(msg.chat.id, `📩 <b>${esc(owner.name)}</b> просит оценить сделку`, reviewScreen(req))
      return
    }
    const orderCmd = text.match(/^[./](заказ|дело|задача)\s+(.+)$/is)
    if (orderCmd) {
      await deleteCommand(owner, msg)
      await createBusinessOrder(owner, msg, orderCmd[2], /^заказ/i.test(orderCmd[1]) ? 'order' : 'task')
      return
    }
    const dealCmd = text.match(/^[./](договор(?:ились)?|уговор)\s+(.+)$/is)
    if (dealCmd) {
      await deleteCommand(owner, msg)
      await createBusinessDeal(owner, msg, dealCmd[2])
      return
    }
    const projectCmd = text.match(/^[./]проект\s+(.+)$/is)
    if (projectCmd) {
      await deleteCommand(owner, msg)
      await createBusinessProject(owner, msg, projectCmd[1])
      return
    }
    const due = parseReminderCommand(text, now)
    if (due) {
      await deleteCommand(owner, msg)
      const target = msg.reply_to_message
      // Текст берём только из сообщения, на которое владелец сам ответил командой
      const quoted = target ? describe(target) : 'Вернуться к переписке'
      const author = target && target.from?.id === owner.id ? 'Ты: ' : ''
      const rem = addReminder({
        ownerId: owner.id,
        contactId: msg.chat.id,
        contactName: nameOf(msg.chat),
        contactUsername: msg.chat.username,
        text: `${author}${quoted}`,
        dueAt: due,
        source: 'business',
      })
      await sendOwner(
        owner,
        `⏰ <b>${formatWhen(due)}</b> · ${mention(rem.contactId, rem.contactName)}\n<blockquote>${esc(short(quoted, 160))}</blockquote>`,
        rows([{ text: '↩ Отменить', callback_data: `r:done:${rem.id}` }, ...openChatRow(rem.contactUsername)]),
        true,
      )
      return
    }
    thread.lastOutgoingAt = now
    save()
    return
  }

  if (msg.from?.is_bot) return
  thread.lastIncomingAt = now
  thread.nudged = false
  save()

  const a = owner.settings.autoreply
  if (!a.enabled || !owner.rights.canReply || !owner.connected || !inSchedule(owner)) return
  const cooldown = a.cooldownHours * (owner.settings.testMode ? MIN : HOUR)
  const last = owner.autoreplySent[String(msg.chat.id)] ?? 0
  if (now - last < cooldown) return
  owner.autoreplySent[String(msg.chat.id)] = now
  save()
  // «Срочно» — url-кнопка: открывает бота, и он зовёт владельца. Работает у любого собеседника
  await sendAsOwner('autoreply', {
    business_connection_id: msg.business_connection_id,
    chat_id: msg.chat.id,
    text: autoreplyText(owner),
    parse_mode: 'HTML',
    reply_markup: rows([{ text: '🔴 Срочно', url: `https://t.me/${state.botUsername}?start=urgent_${owner.id}` }]),
  })
}

/** Отправить карточку в личку от имени владельца и запомнить, где она, для живых правок */
async function sendBusinessCard(owner: Owner, msg: any, r: { text: string; markup: unknown }) {
  if (!owner.rights.canReply) {
    await sendOwner(owner, 'Чтобы карточки появлялись в личке, включи боту право «Отвечать на сообщения» в настройках автоматизации чатов')
    return null
  }
  const sent = await sendAsOwner('card', {
    business_connection_id: msg.business_connection_id,
    chat_id: msg.chat.id,
    text: r.text,
    parse_mode: 'HTML',
    reply_markup: r.markup,
    link_preview_options: { is_disabled: true },
  })
  return sent ? { connectionId: msg.business_connection_id as string, chatId: msg.chat.id as number, messageId: sent.message_id as number } : null
}

async function createBusinessDeal(owner: Owner, msg: any, raw: string) {
  const dl = extractDeadline(raw)
  const deal: Deal = {
    id: newId(),
    text: short(dl.rest || raw, 300),
    deadline: dl.deadline,
    deadlineLabel: dl.label,
    creator: { id: owner.id, name: owner.name, confirmed: true },
    status: 'pending',
    createdAt: Date.now(),
    shares: [],
  }
  const where = await sendBusinessCard(owner, msg, renderDeal(deal))
  if (!where) return
  deal.business = where
  db.deals[deal.id] = deal
  save()
}

async function createBusinessProject(owner: Owner, msg: any, raw: string) {
  const parsed = parseProject(raw)
  if (!parsed.title || !parsed.items.length) {
    await sendOwner(owner, 'Формат: <code>.проект Ремонт: обои; плитка; свет</code>')
    return
  }
  const project: Project = {
    id: newId(),
    ownerId: owner.id,
    ownerName: owner.name,
    title: parsed.title,
    items: parsed.items.map((text) => ({ text })),
    shares: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
  const where = await sendBusinessCard(owner, msg, renderProject(project))
  if (!where) return
  project.business = where
  db.projects[project.id] = project
  save()
}

async function createBusinessOrder(owner: Owner, msg: any, raw: string, kind: 'order' | 'task' = 'order') {
  const parsed = parseOrder(raw)
  if (!parsed.title) return
  if (!owner.rights.canReply) {
    await sendOwner(owner, 'Чтобы отправить карточку заказа в личку, включи боту право «Отвечать на сообщения». Или напиши в чате <code>@' + state.botUsername + ' заказ …</code>')
    return
  }
  const order: Order = {
    id: newId(),
    ownerId: owner.id,
    ownerName: owner.name,
    title: parsed.title,
    price: parsed.price,
    deadline: parsed.deadline,
    deadlineLabel: parsed.deadlineLabel,
    step: 0,
    kind,
    clientName: nameOf(msg.chat),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
  if (kind === 'task') order.price = undefined
  const { text, markup } = renderOrder(order)
  const sent = await sendAsOwner('card', {
    business_connection_id: msg.business_connection_id,
    chat_id: msg.chat.id,
    text,
    parse_mode: 'HTML',
    reply_markup: markup,
  })
  if (!sent) return
  order.business = { connectionId: msg.business_connection_id, chatId: msg.chat.id, messageId: sent.message_id }
  db.orders[order.id] = order
  save()
}

