/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Deal, Order, Owner, Project } from '../db.ts'
import { db, getOwner, newId, save, stepsOf, touchUser } from '../db.ts'
import { extractDeadline, formatWhen, parseInlineReminder, parseNatural, parseOrder, parseProject, parseReminderCommand, parseWhen } from '../parse.ts'
import { esc, tg, tgSafe } from '../tg.ts'
import { onWidgetQuery, refreshWidget, sendDayWidget, widgetAction } from './widget.ts'
import {
  HOUR,
  MIN,
  addReminder,
  appRow,
  autoreplyText,
  describe,
  drafts,
  editDealCard,
  editProjectCard,
  editOrderCard,
  renderProject,
  dealControlMarkup,
  ensureDraft,
  setOrderNote,

  getThread,
  inlineReminders,
  isStarted,
  messageLink,
  inSchedule,
  mention,
  moveOrder,
  nameOf,
  openChatRow,
  renderDeal,
  renderOrder,
  rows,
  sendOwner,
  short,
  snoozeTarget,
  state,
} from './core.ts'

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
  }
  db.connections[bc.id] = owner.id
  save()
  return owner
}

async function onConnection(bc: any) {
  const owner = applyConnection(bc)
  if (!owner.connected) {
    await sendOwner(owner, 'Reshaps отключён от твоих личек. Подключить снова можно в настройках Telegram → Чат-боты')
    return
  }
  const warn: string[] = []
  if (!owner.rights.canReply) warn.push('• Нет права «Отвечать на сообщения» — автоответ и карточки заказов не будут работать')
  if (!owner.rights.canDeleteAll) warn.push('• Нет права «Удалять сообщения» — команды вроде «.2ч» останутся в чате')
  await sendOwner(
    owner,
    [
      '✅ <b>Reshaps подключён к твоим личкам</b>',
      '',
      'Попробуй прямо сейчас: в любой личке ответь на сообщение собеседника <code>.2м</code> — через 2 минуты я напомню о нём здесь',
      'Меню в любой личке: <code>/reshaps</code>',
      warn.length ? `\nЧтобы всё работало, включи права:\n${warn.join('\n')}` : '',
    ].join('\n'),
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

function businessMenu(owner: Owner, chatId: number) {
  const on = owner.settings.autoreply.enabled
  return {
    text: '<b>Reshaps</b> · что сделать?',
    markup: rows(
      [
        { text: '⏰ Напомнить через 2 ч', callback_data: `m:r:${chatId}` },
        { text: on ? '🌙 Автоответ: выкл' : '🌙 Автоответ: вкл', callback_data: 'm:a' },
      ],
      [
        { text: '🤝 Договорились', switch_inline_query_current_chat: 'договор ' },
        { text: '📦 Заказ', switch_inline_query_current_chat: 'заказ ' },
      ],
      [{ text: '✕ Закрыть', callback_data: 'm:x' }],
    ),
  }
}

function publicMenu() {
  return {
    text: '<b>Reshaps</b> · выбери функцию',
    markup: rows(
      [
        { text: '⏰ Напомнить', switch_inline_query_current_chat: 'напомни 2ч ' },
        { text: '🤝 Договорились', switch_inline_query_current_chat: 'договор ' },
      ],
      [
        { text: '📦 Заказ', switch_inline_query_current_chat: 'заказ ' },
        { text: '✅ Дело', switch_inline_query_current_chat: 'дело ' },
      ],
      [{ text: '📌 Сохранить в Reshaps', url: `https://t.me/${state.botUsername}?start=save` }],
    ),
  }
}

// ---------- Сообщения в личках владельца ----------

async function onBusinessMessage(msg: any) {
  if (msg.chat?.type !== 'private') return
  const owner = await ownerByConnection(msg.business_connection_id)
  if (!owner) return
  const now = Date.now()
  const thread = getThread(owner, msg.chat)
  const fromOwner = msg.from?.id === owner.id
  const text: string = (msg.text ?? '').trim()

  // Сообщения, отправленные ботом от имени владельца (автоответ, карточки), не считаются ответом
  if (msg.sender_business_bot || msg.is_from_offline) return

  if (fromOwner) {
    if (/^\/reshaps(@\w+)?$/i.test(text) || text === '.меню') {
      await deleteCommand(owner, msg)
      if (!owner.rights.canReply) {
        await sendOwner(owner, 'Чтобы меню появлялось в личке, включи боту право «Отвечать на сообщения»')
        return
      }
      const menu = businessMenu(owner, msg.chat.id)
      await tgSafe('sendMessage', {
        business_connection_id: msg.business_connection_id,
        chat_id: msg.chat.id,
        text: menu.text,
        parse_mode: 'HTML',
        reply_markup: menu.markup,
      })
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
      let quoted = target ? describe(target) : thread.lastIncomingText
      if (!quoted) quoted = 'Без текста'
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
        `⏰ Напомню ${formatWhen(due)}\n${mention(rem.contactId, rem.contactName)}: «${esc(short(quoted, 120))}»`,
        rows([{ text: 'Отменить', callback_data: `r:done:${rem.id}` }], openChatRow(rem.contactUsername)),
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
  thread.lastIncomingText = describe(msg)
  thread.nudged = false
  save()

  const a = owner.settings.autoreply
  if (!a.enabled || !owner.rights.canReply || !owner.connected || !inSchedule(owner)) return
  const cooldown = a.cooldownHours * (owner.settings.testMode ? MIN : HOUR)
  const last = owner.autoreplySent[String(msg.chat.id)] ?? 0
  if (now - last < cooldown) return
  owner.autoreplySent[String(msg.chat.id)] = now
  save()
  await tgSafe('sendMessage', {
    business_connection_id: msg.business_connection_id,
    chat_id: msg.chat.id,
    text: autoreplyText(owner),
    parse_mode: 'HTML',
    reply_markup: rows([{ text: '🔴 Срочно', callback_data: `u:${owner.id}` }]),
  })
}

/** Отправить карточку в личку от имени владельца и запомнить, где она, для живых правок */
async function sendBusinessCard(owner: Owner, msg: any, r: { text: string; markup: unknown }) {
  if (!owner.rights.canReply) {
    await sendOwner(owner, 'Чтобы карточки появлялись в личке, включи боту право «Отвечать на сообщения» в настройках автоматизации чатов')
    return null
  }
  const sent = await tgSafe<any>('sendMessage', {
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
  const sent = await tgSafe<any>('sendMessage', {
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

// ---------- Чат с ботом и группы ----------

function onboardingText() {
  const u = state.botUsername
  return [
    '<b>Reshaps</b> — живые карточки и напоминания прямо в Telegram',
    '',
    `В любом чате набери <code>@${u}</code> и пробел — откроется меню:`,
    `<code>@${u} напомни 2ч купить билеты</code>`,
    `<code>@${u} договор 500 грн до пт</code>`,
    `<code>@${u} заказ Логотип до пт 3000 грн</code>`,
    `<code>@${u} дело Забрать посылку</code>`,
    '',
    'Или перешли сюда любое сообщение — выберешь: напомнить, договорились, заказ, дело, сохранить',
    '',
    'Заказы и дела — живые: отправил в чат, меняешь статус — у человека обновляется сам',
    '',
    '<b>В твоих личках</b> (бесплатно): Настройки → «Автоматизация чатов» → @' + u,
    'Потом в любой личке: ответь <code>.2ч</code> — напомню, <code>.заказ</code> / <code>.договор</code> / <code>.проект</code> — живая карточка',
    '',
    '<i>Ещё: в группах ответ <code>.2ч</code> или /remind, меню /reshaps</i>',
  ].join('\n')
}

type Fwd = { text: string; name: string; id: number; username?: string; link?: string; at?: number }
/** Хранится в db.json — кнопки под сообщением работают и после перезапуска */
const forwards = {
  get: (k: string): Fwd | undefined => db.forwards[k],
  set(k: string, v: Fwd) {
    db.forwards[k] = { ...v, at: Date.now() }
    const keys = Object.keys(db.forwards)
    if (keys.length > 300) for (const old of keys.sort((a, b) => (db.forwards[a].at ?? 0) - (db.forwards[b].at ?? 0)).slice(0, 100)) delete db.forwards[old]
    save()
  },
  delete(k: string) {
    delete db.forwards[k]
    save()
  },
}
const awaitingTime = new Map<number, string>()
const awaitingNote = new Map<number, string>()

/** Одна строка быстрых времён — напоминание в одно касание */
function quickRow(key: string) {
  return [
    { text: '15м', callback_data: `f:15:${key}` },
    { text: '1ч', callback_data: `f:60:${key}` },
    { text: '3ч', callback_data: `f:180:${key}` },
    { text: 'Вечер', callback_data: `f:ev:${key}` },
    { text: 'Завтра', callback_data: `f:tm:${key}` },
  ]
}

/** Под любым сообщением: быстрые времена + остальные действия */
function quickMenu(key: string): ReturnType<typeof rows> {
  return rows(
    quickRow(key),
    [
      { text: '✏️ Своё время', callback_data: `f:c:${key}` },
      { text: '📌 Сохранить', callback_data: `fm:s:${key}` },
    ],
    [
      { text: '🤝 Договор', callback_data: `fm:d:${key}` },
      { text: '📦 Заказ', callback_data: `fm:o:${key}` },
      { text: '✅ Дело', callback_data: `fm:t:${key}` },
    ],
  )
}

/** Подтверждение напоминания: отменить или поменять время */
function reminderSetMarkup(remId: string): ReturnType<typeof rows> {
  return rows([
    { text: '↩ Отменить', callback_data: `ru:x:${remId}` },
    { text: '🕐 Другое время', callback_data: `ru:c:${remId}` },
  ])
}

function reminderSetText(due: number, text: string) {
  return `⏰ Напомню <b>${formatWhen(due)}</b>\n<blockquote>${esc(short(text, 200))}</blockquote>`
}

const TAGS: Array<[string, string]> = [
  ['важное', '⭐ Важное'],
  ['идеи', '💡 Идеи'],
  ['ссылки', '🔗 Ссылки'],
  ['покупки', '🛒 Покупки'],
]

function pickerMarkup(key: string): ReturnType<typeof rows> {
  return rows(quickRow(key), [{ text: '✏️ Своё время', callback_data: `f:c:${key}` }])
}

async function confirmReminder(chatId: number, due: number, text: string, remId?: string) {
  await tg('sendMessage', {
    chat_id: chatId,
    text: reminderSetText(due, text),
    parse_mode: 'HTML',
    reply_markup: remId ? reminderSetMarkup(remId) : undefined,
  })
}

async function onGroupMessage(msg: any) {
  const text: string = (msg.text ?? '').trim()
  const chat = msg.chat
  if (/^\/reshaps(@\w+)?(\s|$)/i.test(text)) {
    const menu = publicMenu()
    await tgSafe('sendMessage', { chat_id: chat.id, text: menu.text, parse_mode: 'HTML', reply_markup: menu.markup })
    await tgSafe('deleteMessage', { chat_id: chat.id, message_id: msg.message_id })
    return
  }
  const cmd = text.match(/^\/(?:remind|r)(?:@\w+)?\s+(.+)$/i)
  const due = cmd ? parseWhen(cmd[1]) : parseReminderCommand(text)
  if (!due || !msg.reply_to_message || !msg.from) return
  const target = msg.reply_to_message
  const author = target.from ? nameOf(target.from) : chat.title
  const owner = getOwner(msg.from.id, nameOf(msg.from), msg.from.username)
  const rem = addReminder({
    ownerId: owner.id,
    contactId: target.from?.id ?? 0,
    contactName: author,
    contactUsername: target.from?.username,
    text: describe(target),
    dueAt: due,
    source: 'group',
    link: messageLink(chat, target.message_id),
    where: chat.title,
  })
  const deleted = await tgSafe('deleteMessage', { chat_id: chat.id, message_id: msg.message_id })
  if (isStarted(owner.id)) {
    await tgSafe('sendMessage', {
      chat_id: owner.id,
      text: `⏰ Напомню ${formatWhen(due)}\n${esc(author)} · ${esc(chat.title ?? '')}: «${esc(short(rem.text, 120))}»`,
      parse_mode: 'HTML',
      disable_notification: true,
      reply_markup: rows([{ text: 'Отменить', callback_data: `r:done:${rem.id}` }]),
    })
    if (!deleted)
      await tgSafe('setMessageReaction', { chat_id: chat.id, message_id: msg.message_id, reaction: [{ type: 'emoji', emoji: '👌' }] })
  } else {
    await tgSafe('sendMessage', {
      chat_id: chat.id,
      text: `${esc(nameOf(msg.from))}, напомню ${formatWhen(due)} в личке — только сначала включи напоминания 👇`,
      parse_mode: 'HTML',
      reply_parameters: deleted ? undefined : { message_id: msg.message_id },
      reply_markup: rows([{ text: '🔔 Включить напоминания', url: `https://t.me/${state.botUsername}?start=r_${rem.id}` }]),
    })
  }
}

async function onMessage(msg: any) {
  const text: string = msg.text ?? ''
  const chat = msg.chat
  if (chat.type === 'group' || chat.type === 'supergroup') return onGroupMessage(msg)
  if (chat.type !== 'private') return
  touchUser(msg.from.id, nameOf(msg.from), true)
  getOwner(msg.from.id, nameOf(msg.from), msg.from.username)

  const start = text.match(/^\/start(?:\s+(\S+))?/)
  if (start) {
    awaitingTime.delete(chat.id)
    const param = start[1] ?? ''
    if (param.startsWith('d_')) {
      const deal = db.deals[param.slice(2)]
      await tg('sendMessage', { chat_id: chat.id, text: '🔔 Напоминания включены. Напомню о договорённости в срок' })
      if (deal) await editDealCard(deal)
      return
    }
    if (param.startsWith('r_')) {
      const rem = db.reminders.find((r) => r.id === param.slice(2) && r.ownerId === msg.from.id && r.status === 'active')
      await tg('sendMessage', {
        chat_id: chat.id,
        text: rem ? `🔔 Готово. Напомню ${formatWhen(rem.dueAt)}\n<blockquote>${esc(short(rem.text, 200))}</blockquote>` : '🔔 Напоминания включены',
        parse_mode: 'HTML',
      })
      return
    }
    if (param.startsWith('c_')) {
      const id = param.slice(2)
      const order = db.orders[id]
      const deal = db.deals[id]
      if (order) {
        if (order.ownerId !== msg.from.id) {
          order.watchers = [...new Set([...(order.watchers ?? []), msg.from.id])]
          save()
        }
        const own = order.ownerId === msg.from.id
        const r = renderOrder(order, own ? 'control' : 'share')
        await tg('sendMessage', {
          chat_id: chat.id,
          text: r.text + (own ? '' : '\n\n🔔 Пришлю, когда статус изменится'),
          parse_mode: 'HTML',
          reply_markup: own ? r.markup : rows(appRow('Открыть в Reshaps', `card=${id}`)),
        })
        return
      }
      const project = db.projects[id]
      if (project) {
        const r = renderProject(project, false)
        await tg('sendMessage', { chat_id: chat.id, text: r.text, parse_mode: 'HTML', reply_markup: rows(appRow('Открыть в Reshaps', `card=${id}`)) })
        return
      }
      if (deal) {
        const r = renderDeal(deal)
        await tg('sendMessage', { chat_id: chat.id, text: r.text, parse_mode: 'HTML', reply_markup: rows(appRow('Открыть в Reshaps', `card=${id}`)) })
        return
      }
    }
    if (param === 'save') {
      await tg('sendMessage', { chat_id: chat.id, text: '📌 Перешли сюда сообщение и нажми «Сохранить»' })
      return
    }
    if (param.startsWith('rt_')) {
      const tpl = inlineReminders.get(param.slice(3))
      if (tpl) {
        const rem = addReminder({
          ownerId: msg.from.id,
          contactId: 0,
          contactName: tpl.creatorName,
          text: tpl.text,
          dueAt: Math.max(tpl.dueAt, Date.now() + MIN),
          source: 'inline',
        })
        await confirmReminder(chat.id, rem.dueAt, rem.text)
        return
      }
    }
    await tg('sendMessage', {
      chat_id: chat.id,
      text: onboardingText(),
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: rows(appRow()),
    })
    await sendDayWidget(getOwner(msg.from.id, nameOf(msg.from), msg.from.username), chat.id).catch((e) => console.error('[widget]', (e as Error).message))
    return
  }
  if (/^\/widget/.test(text)) {
    const r = await sendDayWidget(getOwner(msg.from.id, nameOf(msg.from), msg.from.username), chat.id)
    if (r.error) console.error('[widget] fallback to message:', r.error)
    return
  }
  if (/^\/(help|reshaps)/.test(text)) {
    await tg('sendMessage', { chat_id: chat.id, text: onboardingText(), parse_mode: 'HTML', reply_markup: rows(appRow()) })
    return
  }
  if (/^\/app/.test(text)) {
    await tg('sendMessage', { chat_id: chat.id, text: 'Открой Reshaps', reply_markup: rows(appRow()) })
    return
  }

  // Ждём заметку к карточке
  const noteFor = awaitingNote.get(chat.id)
  if (noteFor && text && !msg.forward_origin && !text.startsWith('/')) {
    awaitingNote.delete(chat.id)
    const order = db.orders[noteFor]
    if (order && order.ownerId === msg.from.id) {
      await setOrderNote(order, text)
      await tg('sendMessage', { chat_id: chat.id, text: '📝 Заметка обновлена во всех копиях карточки' })
      return
    }
  }
  awaitingNote.delete(chat.id)

  // Ждём «своё время» для предыдущего сообщения
  const waitingKey = awaitingTime.get(chat.id)
  if (waitingKey && text && !msg.forward_origin) {
    const f = forwards.get(waitingKey)
    const due = parseWhen(text)
    if (!f) awaitingTime.delete(chat.id)
    else if (!due || due <= Date.now()) {
      await tg('sendMessage', {
        chat_id: chat.id,
        text: 'Не понял время. Примеры: <code>18:30</code>, <code>45м</code>, <code>3ч</code>, <code>завтра 9:00</code>, <code>пт 12:00</code>',
        parse_mode: 'HTML',
      })
      return
    } else {
      awaitingTime.delete(chat.id)
      forwards.delete(waitingKey)
      const rem = addReminder({
        ownerId: msg.from.id,
        contactId: f.id,
        contactName: f.name,
        contactUsername: f.username,
        text: f.text,
        dueAt: due,
        source: 'forward',
      })
      await confirmReminder(chat.id, rem.dueAt, rem.text, rem.id)
      return
    }
  }
  awaitingTime.delete(chat.id)

  // Пересланное или любое своё сообщение — меню действий для него
  if (text.startsWith('/') && !msg.forward_origin) return
  const origin = msg.forward_origin
  const fromUser = origin?.sender_user
  const key = String(msg.message_id)
  forwards.set(`${chat.id}:${key}`, {
    text: describe(msg),
    name: fromUser ? nameOf(fromUser) : origin?.sender_user_name ?? origin?.chat?.title ?? 'Заметка',
    id: fromUser?.id ?? 0,
    username: fromUser?.username ?? origin?.chat?.username,
  })
  const f = forwards.get(`${chat.id}:${key}`)!
  // Время прямо в тексте — ставим сразу, с кнопкой отмены
  const natural = parseNatural(f.text)
  if (natural) {
    const rem = addReminder({
      ownerId: msg.from.id,
      contactId: f.id,
      contactName: f.name,
      contactUsername: f.username,
      text: natural.text,
      dueAt: natural.when,
      source: 'forward',
    })
    await tg('sendMessage', {
      chat_id: chat.id,
      text: reminderSetText(rem.dueAt, rem.text),
      parse_mode: 'HTML',
      reply_parameters: { message_id: msg.message_id },
      reply_markup: rows(
        [
          { text: '↩ Отменить', callback_data: `ru:x:${rem.id}` },
          { text: '🕐 Другое время', callback_data: `ru:c:${rem.id}` },
        ],
        [{ text: '⋯ Другое действие', callback_data: `ru:m:${rem.id}:${key}` }],
      ),
    })
    return
  }
  await tg('sendMessage', {
    chat_id: chat.id,
    text: '⏰ Напомнить через…',
    reply_parameters: { message_id: msg.message_id },
    reply_markup: quickMenu(key),
  })
}

// ---------- Инлайн ----------


function reminderResult(q: any, when: number, text: string, title?: string) {
  const id = newId()
  const body = text.trim() || 'Напоминание'
  inlineReminders.set(id, { id, text: body, dueAt: when, creatorId: q.from.id, creatorName: nameOf(q.from), created: false })
  const started = isStarted(q.from.id)
  return {
    type: 'article',
    id,
    title: title ?? `⏰ Напомнить ${formatWhen(when)}`,
    description: started ? short(body, 80) : '⚠️ Сначала нажми «Включить напоминания» вверху',
    input_message_content: {
      message_text: `⏰ <b>${esc(short(body, 300))}</b>\n<i>Напомню ${esc(nameOf(q.from))} · ${formatWhen(when)}</i>`,
      parse_mode: 'HTML',
    },
    reply_markup: rows([{ text: '🔔 Мне тоже напомнить', callback_data: `ri:${id}` }]),
  }
}

function reminderResults(q: any, body: string, explicit: boolean): any[] {
  const parsed = parseInlineReminder(body)
  if (parsed) return [reminderResult(q, parsed.when, parsed.text)]
  if (!explicit) return []
  if (!body.trim()) return []
  const now = Date.now()
  const evening = new Date()
  evening.setHours(19, 0, 0, 0)
  if (evening.getTime() <= now + 5 * MIN) evening.setDate(evening.getDate() + 1)
  const tomorrow = new Date(now + 24 * HOUR)
  tomorrow.setHours(10, 0, 0, 0)
  return [
    reminderResult(q, now + 2 * HOUR, body, '⏰ Через 2 часа'),
    reminderResult(q, evening.getTime(), body, `⏰ Вечером, ${formatWhen(evening.getTime())}`),
    reminderResult(q, tomorrow.getTime(), body, '⏰ Завтра в 10:00'),
  ]
}

function inlineButton(userId: number, raw: string) {
  if (!isStarted(userId)) return { text: '🔔 Включи напоминания — нажми здесь', start_parameter: 'inline' }
  const hint = /^заказ\s*$/i.test(raw)
    ? 'Допиши: заказ Логотип до пт 3000 грн'
    : /^(дело|задача)\s*$/i.test(raw)
      ? 'Допиши: дело Забрать посылку до сб'
      : /^договор\S*\s*$/i.test(raw)
        ? 'Допиши: договор 500 грн до пт'
        : /^проект/i.test(raw) && !/:.+/.test(raw)
          ? 'Допиши: проект Ремонт: обои; плитка; свет'
          : /^напомни\S*\s*$/i.test(raw)
          ? 'Допиши: напомни 2ч купить билеты'
          : !raw
            ? 'Пиши: напомни · договор · заказ · дело · проект'
            : 'Открыть Reshaps'
  return { text: hint, start_parameter: 'inline' }
}

function shareArticle(item: Deal | Order | Project, title: string, description: string) {
  const r = 'creator' in item ? renderDeal(item as Deal) : 'items' in item ? renderProject(item as Project) : renderOrder(item as Order, 'share')
  return {
    type: 'article',
    id: `s_${item.id}_${newId().slice(0, 4)}`,
    title,
    description,
    input_message_content: { message_text: r.text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } },
    reply_markup: r.markup,
  }
}

function shareResults(userId: number, id: string): any[] {
  const order = db.orders[id]
  if (order && order.ownerId === userId) {
    const steps = stepsOf(order)
    return [shareArticle(order, `📤 ${order.kind === 'task' ? 'Дело' : 'Заказ'}: ${order.title}`, `Лайв-карточка · сейчас «${steps[order.step]}»`)]
  }
  const project = db.projects[id]
  if (project && project.ownerId === userId) {
    const done = project.items.filter((i) => i.doneBy).length
    return [shareArticle(project, `📤 Проект: ${project.title}`, `${done}/${project.items.length} · отмечают все участники`)]
  }
  const deal = db.deals[id]
  if (deal && (deal.creator.id === userId || deal.partner?.id === userId))
    return [shareArticle(deal, `📤 Договорились: ${short(deal.text, 50)}`, 'Вторая сторона жмёт ✅')]
  return []
}

/** Готовый InlineQueryResult (с кнопками) для savePreparedInlineMessage */
export function shareResultFor(userId: number, id: string): any | null {
  return shareResults(userId, id)[0] ?? null
}

function liveCardResults(userId: number): any[] {
  const orders = Object.values(db.orders)
    .filter((o) => o.ownerId === userId && o.step < stepsOf(o).length - 1)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 5)
  return orders.map((o) =>
    shareArticle(o, `📤 ${o.kind === 'task' ? 'Дело' : 'Заказ'}: ${o.title}`, `Лайв · ${stepsOf(o)[o.step]} · обновится у получателя сам`),
  )
}

async function onInline(q: any) {
  touchUser(q.from.id, nameOf(q.from))
  const raw: string = (q.query ?? '').trim()
  let results: any[] = []
  const orderMatch = raw.match(/^(заказ|дело|задача)\s*(.*)$/is)
  const projectMatch = raw.match(/^проект\s*(.*)$/is)
  const shareMatch = raw.match(/^#(\w{4,12})$/)
  const remindMatch = raw.match(/^(напомни(?:ть)?|remind)(?:\s+(.*))?$/is)
  if (!raw) results = [...liveCardResults(q.from.id), reminderResult(q, Date.now() + 2 * HOUR, 'Вернуться к этому чату', '⏰ Напомнить мне через 2 часа')]
  else if (shareMatch) results = shareResults(q.from.id, shareMatch[1])
  else if (projectMatch) {
    const parsed = parseProject(projectMatch[1])
    if (parsed.title && parsed.items.length) {
      const project: Project = {
        id: newId(),
        ownerId: q.from.id,
        ownerName: nameOf(q.from),
        title: parsed.title,
        items: parsed.items.map((text) => ({ text })),
        shares: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }
      drafts.set(project.id, { kind: 'project', project })
      const r = renderProject(project)
      results = [
        {
          type: 'article',
          id: project.id,
          title: `🗂 Проект: ${parsed.title}`,
          description: `${parsed.items.length} ${((n) => (n % 10 === 1 && n % 100 !== 11 ? 'пункт' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'пункта' : 'пунктов'))(parsed.items.length)} · каждый жмёт «Беру» и «Сделал»`,
          input_message_content: { message_text: r.text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } },
          reply_markup: r.markup,
        },
      ]
    }
  }
  else if (remindMatch) results = reminderResults(q, remindMatch[2] ?? '', true)
  else if (orderMatch) {
    const isTask = !/^заказ/i.test(orderMatch[1])
    const parsed = parseOrder(orderMatch[2])
    if (!parsed.title) results = []
    else {
      const order: Order = {
        id: newId(),
        kind: isTask ? 'task' : 'order',
        ownerId: q.from.id,
        ownerName: nameOf(q.from),
        title: parsed.title,
        price: parsed.price,
        deadline: parsed.deadline,
        deadlineLabel: parsed.deadlineLabel,
        step: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }
      drafts.set(order.id, { kind: 'order', order })
      const { text, markup } = renderOrder(order)
      results = [
        {
          type: 'article',
          id: order.id,
          title: `${isTask ? '✅ Дело' : '📦 Заказ'}: ${parsed.title}`,
          description:
            [parsed.price, parsed.deadlineLabel ? `срок ${parsed.deadlineLabel}` : ''].filter(Boolean).join(' · ') ||
            `Статус: ${isTask ? 'Новое' : 'Принят'} · меняешь только ты`,
          input_message_content: { message_text: text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } },
          reply_markup: markup,
        },
      ]
    }
  } else {
    const explicitDeal = /^(договор(?:ились)?|уговор)/i.test(raw)
    const body = raw.replace(/^(договор(?:ились)?|уговор)\s*/i, '').trim()
    if (!body) results = []
    else {
      const dl = extractDeadline(body)
      const deal: Deal = {
        id: newId(),
        text: body,
        deadline: dl.deadline,
        deadlineLabel: dl.label,
        creator: { id: q.from.id, name: nameOf(q.from), confirmed: false },
        status: 'pending',
        createdAt: Date.now(),
      }
      drafts.set(deal.id, { kind: 'deal', deal })
      const { text, markup } = renderDeal(deal)
      results = [
        ...(explicitDeal ? [] : reminderResults(q, body, false)),
        {
          type: 'article',
          id: deal.id,
          title: `🤝 Договорились: ${short(body, 60)}`,
          description: dl.label ? `Срок ${dl.label} · оба жмут ✅` : 'Оба жмут ✅ · можно добавить «до пт»',
          input_message_content: { message_text: text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } },
          reply_markup: markup,
        },
      ]
    }
  }
  // чистим старые черновики
  await tgSafe('answerInlineQuery', {
    inline_query_id: q.id,
    results,
    cache_time: 0,
    is_personal: true,
    button: inlineButton(q.from.id, raw),
  })
}

function onChosen(r: any) {
  console.log('[chosen]', String(r.result_id).slice(0, 24), r.inline_message_id ? 'inline_message_id=yes' : 'inline_message_id=no')
  const share = String(r.result_id).match(/^s_(\w+)_\w+$/)
  if (share && r.inline_message_id) {
    const item = db.orders[share[1]] ?? db.deals[share[1]] ?? db.projects[share[1]]
    if (item) {
      item.shares = [...new Set([...(item.shares ?? []), r.inline_message_id])].slice(-50)
      save()
      void refreshCopies(item)
    }
    return
  }
  const tpl = inlineReminders.get(r.result_id)
  if (tpl) {
    if (tpl.created) return
    tpl.created = true
    addReminder({
      ownerId: r.from.id,
      contactId: 0,
      contactName: nameOf(r.from),
      text: tpl.text,
      dueAt: tpl.dueAt,
      source: 'inline',
    })
    return
  }
  if (r.inline_message_id) {
    const item = ensureDraft(r.result_id, r.inline_message_id)
    if (item) void refreshCopies(item)
  }
}

/** Сразу после отправки правим карточку с полным reply_markup: клиенты получают свежую версию с кнопками */
async function refreshCopies(item: Deal | Order | Project) {
  await new Promise((res) => setTimeout(res, 1200))
  if ('items' in item) await editProjectCard(item as Project)
  else if ('step' in item) await editOrderCard(item as Order)
  else await editDealCard(item as Deal)
}

// ---------- Кнопки ----------

async function answer(id: string, text = '', alert = false) {
  await tgSafe('answerCallbackQuery', { callback_query_id: id, text, show_alert: alert })
}

async function closeMenu(owner: Owner, m: any) {
  if (!m?.business_connection_id) return
  const ok = owner.rights.canDeleteSent
    ? await tgSafe('deleteBusinessMessages', { business_connection_id: m.business_connection_id, message_ids: [m.message_id] })
    : null
  if (!ok)
    await tgSafe('editMessageText', {
      business_connection_id: m.business_connection_id,
      chat_id: m.chat.id,
      message_id: m.message_id,
      text: '✓',
    })
}

async function onCallback(cq: any) {
  const data: string = cq.data ?? ''
  const from = cq.from
  const [kind, a, b, c] = data.split(':')

  if (kind === 'd') {
    const item = ensureDraft(b, cq.inline_message_id)
    const deal = item && 'creator' in item ? (item as Deal) : null
    if (!deal) return answer(cq.id, 'Карточка устарела, создай новую', true)
    if (cq.inline_message_id && !deal.inlineMessageId) deal.inlineMessageId = cq.inline_message_id
    touchUser(from.id, nameOf(from))
    if (a === 'ok') {
      if (from.id === deal.creator.id) {
        if (deal.creator.confirmed) return answer(cq.id, 'Ты уже подтвердил')
        deal.creator.confirmed = true
      } else if (!deal.partner) deal.partner = { id: from.id, name: nameOf(from), confirmed: true }
      else if (deal.partner.id === from.id) return answer(cq.id, 'Ты уже подтвердил')
      else return answer(cq.id, 'Здесь уже две стороны', true)
      const both = deal.creator.confirmed && deal.partner?.confirmed
      if (both) deal.status = 'agreed'
      save()
      await editDealCard(deal)
      return answer(cq.id, both ? 'Договорились ✅' : 'Подтверждено, ждём вторую сторону')
    }
    if (a === 'done') {
      if (from.id !== deal.creator.id && from.id !== deal.partner?.id) return answer(cq.id, 'Это не твоя договорённость')
      deal.status = 'done'
      save()
      await editDealCard(deal)
      return answer(cq.id, 'Отмечено как выполненное')
    }
  }

  if (kind === 'p') {
    const item = ensureDraft(b, cq.inline_message_id)
    const project = item && 'items' in item ? (item as Project) : null
    if (!project) return answer(cq.id, 'Карточка устарела', true)
    if (cq.inline_message_id && cq.inline_message_id !== project.inlineMessageId && !(project.shares ?? []).includes(cq.inline_message_id))
      project.shares = [...(project.shares ?? []), cq.inline_message_id]
    const it = project.items[Number(c)]
    if (!it) return answer(cq.id)
    const me = { id: from.id, name: from.first_name ?? nameOf(from) }
    touchUser(from.id, nameOf(from))
    let msg = ''
    if (a === 't') {
      if (it.doneBy) return answer(cq.id, 'Уже сделано')
      if (it.takenBy?.id === from.id) {
        it.takenBy = undefined
        msg = 'Снял с себя'
      } else if (it.takenBy) return answer(cq.id, `Уже взял ${it.takenBy.name}`)
      else {
        it.takenBy = me
        msg = `Ты берёшь: ${short(it.text, 40)}`
      }
    } else if (a === 'u') {
      if (!it.doneBy) return answer(cq.id)
      if (it.doneBy.id !== from.id && from.id !== project.ownerId) return answer(cq.id, `Вернуть может ${it.doneBy.name} или ${project.ownerName}`, true)
      it.doneBy = undefined
      msg = 'Вернул в работу'
    } else if (a === 'd') {
      if (it.doneBy) return answer(cq.id, 'Уже сделано')
      it.doneBy = me
      if (!it.takenBy) it.takenBy = me
      msg = 'Отмечено ✅'
    }
    project.updatedAt = Date.now()
    save()
    await editProjectCard(project)
    return answer(cq.id, msg)
  }

  if (kind === 'w') {
    const order = db.orders[a]
    if (!order) return answer(cq.id, 'Карточка устарела', true)
    if (cq.inline_message_id && cq.inline_message_id !== order.inlineMessageId && !(order.shares ?? []).includes(cq.inline_message_id)) {
      order.shares = [...(order.shares ?? []), cq.inline_message_id].slice(-50)
      save()
    }
    if (from.id === order.ownerId) return answer(cq.id, 'Это твоя карточка — статус меняй в Reshaps')
    if (isStarted(from.id)) {
      order.watchers = [...new Set([...(order.watchers ?? []), from.id])]
      save()
      return answer(cq.id, '🔔 Пришлю, когда статус изменится')
    }
    return tgSafe('answerCallbackQuery', { callback_query_id: cq.id, url: `https://t.me/${state.botUsername}?start=c_${order.id}` })
  }

  if (kind === 'o') {
    const item = ensureDraft(b, cq.inline_message_id)
    const order = item && 'step' in item ? (item as Order) : null
    if (!order) return answer(cq.id, 'Карточка устарела', true)
    if (cq.inline_message_id && !order.inlineMessageId && !order.business) order.inlineMessageId = cq.inline_message_id
    if (from.id !== order.ownerId) return answer(cq.id, `Статус меняет только ${order.ownerName}`, true)
    if (cq.message?.chat?.type === 'private' && !cq.message.business_connection_id)
      order.control = { chatId: cq.message.chat.id, messageId: cq.message.message_id }
    if (a === 'note') {
      awaitingNote.set(from.id, order.id)
      await tgSafe('sendMessage', {
        chat_id: from.id,
        text: `📝 Напиши заметку к «${esc(order.title)}». Её увидят все, кому ты отправил карточку`,
        parse_mode: 'HTML',
      })
      return answer(cq.id)
    }
    const ok = await moveOrder(order, a === 'b' ? -1 : 1)
    return answer(cq.id, ok ? 'Статус обновлён' : '')
  }

  if (kind === 'u') {
    const owner = db.owners[a]
    if (!owner) return answer(cq.id)
    if (from.id === owner.id) return answer(cq.id, 'Эта кнопка для собеседника')
    const key = String(from.id)
    const last = owner.urgentSent[key] ?? 0
    const gap = owner.settings.testMode ? MIN : 10 * MIN
    if (Date.now() - last < gap) return answer(cq.id, 'Уже позвал, подожди немного')
    owner.urgentSent[key] = Date.now()
    save()
    const t = db.threads[`${owner.id}:${from.id}`]
    await tgSafe('sendMessage', {
      chat_id: owner.userChatId ?? owner.id,
      text: `🔴 <b>Срочно!</b> ${mention(from.id, nameOf(from))} просит ответить${t?.lastIncomingText ? `\n<blockquote>${esc(short(t.lastIncomingText, 300))}</blockquote>` : ''}`,
      parse_mode: 'HTML',
      reply_markup: rows(openChatRow(from.username)),
    })
    return answer(cq.id, 'Готово, я позвал. Скоро ответит', true)
  }

  if (kind === 'm') {
    const m = cq.message
    const ownerId = m?.business_connection_id ? db.connections[m.business_connection_id] : undefined
    const owner = ownerId ? db.owners[String(ownerId)] : undefined
    if (!owner || from.id !== owner.id) return answer(cq.id, 'Это меню владельца чата')
    if (a === 'x') {
      await closeMenu(owner, m)
      return answer(cq.id)
    }
    if (a === 'a') {
      owner.settings.autoreply.enabled = !owner.settings.autoreply.enabled
      save()
      await closeMenu(owner, m)
      return answer(cq.id, owner.settings.autoreply.enabled ? '🌙 Автоответ включён' : 'Автоответ выключен')
    }
    if (a === 'r') {
      const chatId = Number(b)
      const t = db.threads[`${owner.id}:${chatId}`]
      const rem = addReminder({
        ownerId: owner.id,
        contactId: chatId,
        contactName: t?.name ?? m.chat?.first_name ?? 'Собеседник',
        contactUsername: t?.username ?? m.chat?.username,
        text: t?.lastIncomingText || 'Вернуться к переписке',
        dueAt: Date.now() + 2 * HOUR,
        source: 'business',
      })
      void rem
      await closeMenu(owner, m)
      return answer(cq.id, '⏰ Напомню через 2 часа')
    }
  }

  if (kind === 'wg') {
    const msg = await widgetAction(from.id, `${a}:${b}`)
    const owner = db.owners[String(from.id)]
    if (owner) await refreshWidget(owner)
    return answer(cq.id, msg)
  }

  if (kind === 'ru' || kind === 'rt') {
    const remId = b
    const rem = db.reminders.find((r) => r.id === remId && r.ownerId === from.id)
    if (!rem) return answer(cq.id, 'Не нашёл напоминание')
    const edit = (text: string, markup: ReturnType<typeof rows>) =>
      tgSafe('editMessageText', { chat_id: cq.message.chat.id, message_id: cq.message.message_id, text, parse_mode: 'HTML', reply_markup: markup })
    if (kind === 'rt') {
      rem.dueAt = snoozeTarget(a)
      rem.status = 'active'
      save()
      await edit(reminderSetText(rem.dueAt, rem.text), reminderSetMarkup(rem.id))
      return answer(cq.id, `Напомню ${formatWhen(rem.dueAt)}`)
    }
    if (a === 'x') {
      rem.status = 'done'
      save()
      await edit(`↩ Отменено\n<blockquote>${esc(short(rem.text, 200))}</blockquote>`, rows())
      return answer(cq.id, 'Отменено')
    }
    if (a === 'c') {
      const q = (v: string, t: string) => ({ text: t, callback_data: `rt:${v}:${rem.id}` })
      await edit(
        `🕐 Когда напомнить?\n<blockquote>${esc(short(rem.text, 200))}</blockquote>`,
        rows([q('15', '15м'), q('60', '1ч'), q('180', '3ч'), q('ev', 'Вечер'), q('tm', 'Завтра')], [{ text: '↩ Отменить', callback_data: `ru:x:${rem.id}` }]),
      )
      return answer(cq.id)
    }
    if (a === 'm') {
      rem.status = 'done'
      save()
      const key = data.split(':')[3]
      if (!forwards.get(`${cq.message.chat.id}:${key}`)) return answer(cq.id, 'Перешли сообщение ещё раз', true)
      await edit('Что сделать с сообщением?', quickMenu(key))
      return answer(cq.id, 'Напоминание снято')
    }
    return answer(cq.id)
  }

  const owner = db.owners[String(from.id)]
  if (kind === 'r' && owner) {
    const rem = db.reminders.find((r) => r.id === b && r.ownerId === owner.id)
    if (!rem) return answer(cq.id, 'Не нашёл напоминание')
    if (a === 'done') {
      rem.status = 'done'
      save()
      await tgSafe('editMessageReplyMarkup', { chat_id: cq.message.chat.id, message_id: cq.message.message_id, reply_markup: rows() })
      return answer(cq.id, cq.message.text?.startsWith('⏰ Напомню') ? 'Отменено' : '✓ Готово')
    }
    if (a === 's') {
      rem.dueAt = snoozeTarget(c)
      rem.status = 'active'
      save()
      await tgSafe('editMessageReplyMarkup', { chat_id: cq.message.chat.id, message_id: cq.message.message_id, reply_markup: rows() })
      return answer(cq.id, `Напомню ${formatWhen(rem.dueAt)}`)
    }
  }

  if (kind === 'un' && owner) {
    const t = db.threads[`${owner.id}:${b}`]
    if (!t) return answer(cq.id)
    if (a === 'm') {
      t.muted = true
      save()
      await tgSafe('editMessageReplyMarkup', { chat_id: cq.message.chat.id, message_id: cq.message.message_id, reply_markup: rows() })
      return answer(cq.id, 'Больше не напомню про этот чат')
    }
    if (a === 'r') {
      addReminder({
        ownerId: owner.id,
        contactId: t.contactId,
        contactName: t.name,
        contactUsername: t.username,
        text: t.lastIncomingText,
        dueAt: Date.now() + 2 * HOUR,
        source: 'unanswered',
      })
      await tgSafe('editMessageReplyMarkup', { chat_id: cq.message.chat.id, message_id: cq.message.message_id, reply_markup: rows() })
      return answer(cq.id, 'Напомню через 2 часа')
    }
  }

  if (kind === 'ri') {
    const tpl = inlineReminders.get(a)
    if (!tpl) return answer(cq.id, 'Это напоминание устарело', true)
    if (!isStarted(from.id)) {
      await tgSafe('answerCallbackQuery', { callback_query_id: cq.id, url: `https://t.me/${state.botUsername}?start=rt_${tpl.id}` })
      return
    }
    if (from.id === tpl.creatorId && tpl.created) return answer(cq.id, 'Уже напомню тебе')
    if (from.id === tpl.creatorId) tpl.created = true
    const rem = addReminder({
      ownerId: from.id,
      contactId: 0,
      contactName: tpl.creatorName,
      text: tpl.text,
      dueAt: Math.max(tpl.dueAt, Date.now() + MIN),
      source: 'inline',
    })
    return answer(cq.id, `Напомню ${formatWhen(rem.dueAt)}`)
  }

  if (kind === 'fm' || kind === 'fs') {
    const chatId = cq.message.chat.id
    const key = `${chatId}:${b}`
    const f = forwards.get(key)
    if (!f) return answer(cq.id, 'Перешли сообщение ещё раз', true)
    const edit = (text: string, markup: ReturnType<typeof rows>) =>
      tgSafe('editMessageText', { chat_id: chatId, message_id: cq.message.message_id, text, parse_mode: 'HTML', reply_markup: markup, link_preview_options: { is_disabled: true } })
    const now = Date.now()
    if (kind === 'fs') {
      const tag = a === 'none' ? '' : a
      const note = { id: newId(), ownerId: from.id, text: f.text, tag, from: f.name !== 'Заметка' ? f.name : undefined, createdAt: now }
      db.notes[note.id] = note
      save()
      forwards.delete(key)
      await edit(`📌 Сохранено${tag ? ` · ${TAGS.find((t) => t[0] === tag)?.[1] ?? '#' + esc(tag)}` : ''}`, rows(appRow('Сохранённое', 'screen=notes')))
      return answer(cq.id, 'Сохранено')
    }
    if (a === 'r') {
      await edit('⏰ Когда напомнить?', pickerMarkup(b))
      return answer(cq.id)
    }
    if (a === 's') {
      const hash = f.text.match(/#([\p{L}\d_]{2,30})/u)?.[1]?.toLowerCase()
      const tagRow = TAGS.map(([id, label]) => ({ text: label, callback_data: `fs:${id}:${b}` }))
      await edit(
        '📌 В какую папку?',
        rows(
          tagRow.slice(0, 2),
          tagRow.slice(2),
          hash && hash.length <= 20 ? [{ text: `#${hash}`, callback_data: `fs:${hash}:${b}` }] : [],
          [{ text: 'Без папки', callback_data: `fs:none:${b}` }],
        ),
      )
      return answer(cq.id)
    }
    forwards.delete(key)
    const owner = getOwner(from.id, nameOf(from), from.username)
    if (a === 'd') {
      const dl = extractDeadline(short(f.text, 300))
      const deal: Deal = {
        id: newId(),
        text: dl.rest || short(f.text, 300),
        deadline: dl.deadline,
        deadlineLabel: dl.label,
        creator: { id: from.id, name: owner.name, confirmed: true },
        status: 'pending',
        createdAt: now,
        shares: [],
      }
      db.deals[deal.id] = deal
      save()
      await edit(renderDeal(deal).text, dealControlMarkup(deal))
      return answer(cq.id, 'Отправь карточку второй стороне')
    }
    if (a === 'o' || a === 't') {
      const parsed = parseOrder(short(f.text, 200))
      const order: Order = {
        id: newId(),
        kind: a === 't' ? 'task' : 'order',
        ownerId: from.id,
        ownerName: owner.name,
        title: short(parsed.title || f.text, 80),
        price: a === 'o' ? parsed.price : undefined,
        deadline: parsed.deadline,
        deadlineLabel: parsed.deadlineLabel,
        step: 0,
        clientName: a === 'o' && f.id ? f.name : undefined,
        shares: [],
        createdAt: now,
        updatedAt: now,
        control: { chatId, messageId: cq.message.message_id },
      }
      db.orders[order.id] = order
      save()
      const r = renderOrder(order, 'control')
      await edit(r.text, r.markup)
      return answer(cq.id, 'Карточка готова. «Отправить в чат» — и человек увидит прогресс')
    }
    return answer(cq.id)
  }

  if (kind === 'f') {
    const key = `${cq.message.chat.id}:${b}`
    const f = forwards.get(key)
    if (!f) return answer(cq.id, 'Перешли сообщение ещё раз', true)
    if (a === 'c') {
      awaitingTime.set(cq.message.chat.id, key)
      await tgSafe('editMessageText', {
        chat_id: cq.message.chat.id,
        message_id: cq.message.message_id,
        text: 'Напиши время: <code>18:30</code>, <code>45м</code>, <code>3ч</code>, <code>завтра 9:00</code>, <code>пт 12:00</code>',
        parse_mode: 'HTML',
      })
      return answer(cq.id)
    }
    const own = getOwner(from.id, nameOf(from), from.username)
    const rem = addReminder({
      ownerId: own.id,
      contactId: f.id,
      contactName: f.name,
      contactUsername: f.username,
      text: f.text,
      dueAt: snoozeTarget(a),
      source: 'forward',
    })
    await tgSafe('editMessageText', {
      chat_id: cq.message.chat.id,
      message_id: cq.message.message_id,
      text: reminderSetText(rem.dueAt, rem.text),
      parse_mode: 'HTML',
      reply_markup: reminderSetMarkup(rem.id),
    })
    return answer(cq.id, 'Поставил')
  }

  return answer(cq.id)
}

export async function handleUpdate(u: any) {
  try {
    if (u.business_connection) await onConnection(u.business_connection)
    else if (u.business_message) await onBusinessMessage(u.business_message)
    else if (u.message) await onMessage(u.message)
    else if (u.inline_query) await onInline(u.inline_query)
    else if (u.chosen_inline_result) onChosen(u.chosen_inline_result)
    else if (u.callback_query) await onCallback(u.callback_query)
    else if (u.widget_query) await onWidgetQuery(u.widget_query)
  } catch (err) {
    console.error('[update]', (err as Error).message)
  }
}

export { tg }
