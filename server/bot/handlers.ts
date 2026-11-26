/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Deal, Order, Owner } from '../db.ts'
import { db, getOwner, newId, save, touchUser } from '../db.ts'
import { extractDeadline, formatWhen, parseOrder, parseReminderCommand } from '../parse.ts'
import { esc, tg, tgSafe } from '../tg.ts'
import {
  HOUR,
  MIN,
  addReminder,
  appRow,
  autoreplyText,
  describe,
  drafts,
  editDealCard,
  ensureDraft,
  getThread,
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
        { text: '🤝 Договорились', switch_inline_query_current_chat: 'договор ' },
        { text: '📦 Заказ', switch_inline_query_current_chat: 'заказ ' },
      ],
      [
        { text: '⏰ Напомнить', url: `https://t.me/${state.botUsername}?start=remind` },
        { text: '🌙 Автоответ', url: `https://t.me/${state.botUsername}?start=autoreply` },
      ],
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
    const orderCmd = text.match(/^[./]заказ\s+(.+)$/is)
    if (orderCmd) {
      await deleteCommand(owner, msg)
      await createBusinessOrder(owner, msg, orderCmd[1])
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
        rows([{ text: 'Отменить', callback_data: `r:done:${rem.id}` }]),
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

async function createBusinessOrder(owner: Owner, msg: any, raw: string) {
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
    clientName: nameOf(msg.chat),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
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
    'Привет! Я <b>Reshaps</b> — умная личка 👋',
    '',
    '⏰ <b>Напомни про это</b> — в любой личке ответь на сообщение <code>.2ч</code>, <code>.30м</code> или <code>.завтра 10:00</code>. Я напомню здесь, а команда исчезнет из чата',
    '💬 <b>Неотвеченные</b> — скажу, если кому-то не ответил сутки',
    '🌙 <b>Автоответ</b> — «Занят», «Сплю», «В дороге» без Premium, с кнопкой «Срочно»',
    `🤝 <b>Договорились</b> — в любом чате напиши <code>@${u} договор 500 грн до пт</code>, оба жмут ✅`,
    `📦 <b>Заказ</b> — <code>@${u} заказ Логотип до пт 3000 грн</code>: клиент видит статус в той же переписке`,
    '📋 Меню в любой личке или группе: <code>/reshaps</code>',
    '',
    '<b>Как подключить к личкам</b> (Premium не нужен):',
    '1. Настройки Telegram → <b>Telegram для бизнеса</b> → <b>Чат-боты</b>',
    `2. Введи <code>@${u}</code> и выбери «Все личные чаты» (можно исключить кого-то)`,
    '3. Включи права «Отвечать на сообщения» и «Удалять сообщения»',
    '',
    'Пересланное мне сообщение тоже можно поставить на напоминание',
  ].join('\n')
}

const forwards = new Map<string, { text: string; name: string; id: number; username?: string }>()

async function onMessage(msg: any) {
  const text: string = msg.text ?? ''
  const chat = msg.chat
  if (chat.type === 'group' || chat.type === 'supergroup') {
    if (/^\/reshaps(@\w+)?(\s|$)/i.test(text)) {
      const menu = publicMenu()
      await tgSafe('sendMessage', { chat_id: chat.id, text: menu.text, parse_mode: 'HTML', reply_markup: menu.markup })
      await tgSafe('deleteMessage', { chat_id: chat.id, message_id: msg.message_id })
    }
    return
  }
  if (chat.type !== 'private') return
  touchUser(msg.from.id, nameOf(msg.from), true)
  const owner = getOwner(msg.from.id, nameOf(msg.from), msg.from.username)

  const start = text.match(/^\/start(?:\s+(\S+))?/)
  if (start) {
    const param = start[1] ?? ''
    if (param.startsWith('d_')) {
      const deal = db.deals[param.slice(2)]
      await tg('sendMessage', { chat_id: chat.id, text: '🔔 Напоминания включены. Напомню о договорённости в срок', parse_mode: 'HTML' })
      if (deal) await editDealCard(deal)
      return
    }
    await tg('sendMessage', {
      chat_id: chat.id,
      text: onboardingText(),
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: rows(appRow()),
    })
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
  // Любое другое сообщение или пересылка — предложить напоминание
  const origin = msg.forward_origin
  const fromUser = origin?.sender_user
  const key = `${chat.id}:${msg.message_id}`
  forwards.set(key, {
    text: describe(msg),
    name: fromUser ? nameOf(fromUser) : origin?.sender_user_name ?? origin?.chat?.title ?? 'Заметка',
    id: fromUser?.id ?? 0,
    username: fromUser?.username,
  })
  void owner
  await tg('sendMessage', {
    chat_id: chat.id,
    text: 'Напомнить об этом?',
    reply_parameters: { message_id: msg.message_id },
    reply_markup: rows(
      [
        { text: '30 мин', callback_data: `f:30:${msg.message_id}` },
        { text: '2 часа', callback_data: `f:120:${msg.message_id}` },
        { text: 'Завтра 10:00', callback_data: `f:tm:${msg.message_id}` },
      ],
    ),
  })
}

// ---------- Инлайн ----------

function menuArticles() {
  const menu = publicMenu()
  const content = { message_text: menu.text, parse_mode: 'HTML' }
  return [
    {
      type: 'article',
      id: 'menu',
      title: '📋 Меню Reshaps',
      description: 'Договорились, Заказ, Напоминания, Автоответ',
      input_message_content: content,
      reply_markup: menu.markup,
    },
    {
      type: 'article',
      id: 'hint-deal',
      title: '🤝 Договорились',
      description: 'Допиши: договор 500 грн до пт',
      input_message_content: content,
      reply_markup: menu.markup,
    },
    {
      type: 'article',
      id: 'hint-order',
      title: '📦 Заказ',
      description: 'Допиши: заказ Логотип до пт 3000 грн',
      input_message_content: content,
      reply_markup: menu.markup,
    },
  ]
}

async function onInline(q: any) {
  touchUser(q.from.id, nameOf(q.from))
  const raw: string = (q.query ?? '').trim()
  let results: any[] = []
  const orderMatch = raw.match(/^заказ\s*(.*)$/is)
  if (!raw) results = menuArticles()
  else if (orderMatch) {
    const parsed = parseOrder(orderMatch[1])
    if (!parsed.title) results = menuArticles().filter((r) => r.id === 'hint-order')
    else {
      const order: Order = {
        id: newId(),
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
          title: `📦 Заказ: ${parsed.title}`,
          description: [parsed.price, parsed.deadlineLabel ? `срок ${parsed.deadlineLabel}` : ''].filter(Boolean).join(' · ') || 'Статус: Принят',
          input_message_content: { message_text: text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } },
          reply_markup: markup,
        },
      ]
    }
  } else {
    const body = raw.replace(/^(договор(?:ились)?|уговор)\s*/i, '').trim()
    if (!body) results = menuArticles().filter((r) => r.id === 'hint-deal')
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
  if (drafts.size > 2000) for (const k of [...drafts.keys()].slice(0, 1000)) drafts.delete(k)
  await tgSafe('answerInlineQuery', {
    inline_query_id: q.id,
    results,
    cache_time: 0,
    is_personal: true,
    button: { text: 'Открыть Reshaps', start_parameter: 'inline' },
  })
}

function onChosen(r: any) {
  if (r.inline_message_id) ensureDraft(r.result_id, r.inline_message_id)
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

  if (kind === 'o') {
    const item = ensureDraft(b, cq.inline_message_id)
    const order = item && 'step' in item ? (item as Order) : null
    if (!order) return answer(cq.id, 'Карточка устарела', true)
    if (cq.inline_message_id && !order.inlineMessageId && !order.business) order.inlineMessageId = cq.inline_message_id
    if (from.id !== order.ownerId) return answer(cq.id, `Статус меняет только ${order.ownerName}`, true)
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

  if (kind === 'f') {
    const key = `${cq.message.chat.id}:${b}`
    const f = forwards.get(key)
    if (!f) return answer(cq.id, 'Перешли сообщение ещё раз', true)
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
    forwards.delete(key)
    await tgSafe('editMessageText', {
      chat_id: cq.message.chat.id,
      message_id: cq.message.message_id,
      text: `⏰ Напомню ${formatWhen(rem.dueAt)}`,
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
  } catch (err) {
    console.error('[update]', (err as Error).message)
  }
}

export { tg }
