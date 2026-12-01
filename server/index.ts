import 'dotenv/config';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import type {
  ApiConfig,
  ApiError,
  AuthRequest,
  AuthResponse,
} from '../shared/types.ts';
import { validateInitData, type TelegramUser } from './auth.ts';
import { attachRealtime } from './realtime.ts';
import { serveStatic } from './static.ts';
import {
  addMember,
  createSession,
  getOrCreateObject,
  serializeObject,
} from './store.ts';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '127.0.0.1';
const BOT_TOKEN = process.env.BOT_TOKEN?.trim() ?? '';
const PUBLIC_APP_URL = process.env.PUBLIC_APP_URL?.trim() ?? '';
const BOT_WEBHOOK_SECRET = process.env.BOT_WEBHOOK_SECRET?.trim() ?? '';
const ALLOW_DEMO = process.env.ALLOW_DEMO !== '0';
const OBJECT_TITLE = process.env.OBJECT_TITLE?.trim() || 'Поездка в Варшаву';
const DIST_DIR = resolve(process.cwd(), 'dist');

let botUsername = process.env.BOT_USERNAME?.trim() || null;

const DEMO_USERS: Record<1 | 2, TelegramUser> = {
  1: { id: 900_001, first_name: 'Аня', username: 'demo_anya' },
  2: { id: 900_002, first_name: 'Марк', username: 'demo_mark' },
};

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function sendError(res: ServerResponse, status: number, error: string, message: string): void {
  const payload: ApiError = { error, message };
  sendJson(res, status, payload);
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 256 * 1024) {
      throw new Error('payload_too_large');
    }
    chunks.push(buffer);
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}

async function fetchBotUsername(): Promise<string | null> {
  if (!BOT_TOKEN) return null;
  try {
    const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getMe`, {
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await response.json()) as {
      ok?: boolean;
      result?: { username?: string };
    };
    if (json.ok && json.result?.username) return json.result.username;
    return null;
  } catch (error) {
    console.warn('[build] getMe failed:', error instanceof Error ? error.message : error);
    return null;
  }
}

async function handleAuth(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendError(res, 405, 'method_not_allowed', 'Только POST');
    return;
  }

  let body: AuthRequest;
  try {
    const raw = await readJson(req);
    if (!raw || typeof raw !== 'object') {
      sendError(res, 400, 'bad_request', 'Некорректный запрос');
      return;
    }
    body = raw as AuthRequest;
  } catch {
    sendError(res, 400, 'bad_request', 'Некорректный запрос');
    return;
  }

  let user: TelegramUser | null = null;
  let chatInstance: string | undefined;
  let chatType: string | undefined;
  let startParam: string | undefined;
  let demo = false;

  if (typeof body.initData === 'string' && body.initData.length > 0) {
    if (!BOT_TOKEN) {
      sendError(res, 503, 'no_bot_token', 'На сервере не настроен токен бота');
      return;
    }
    const result = validateInitData(body.initData, BOT_TOKEN);
    if (!result.ok) {
      console.warn('[build] initData rejected:', result.reason);
      sendError(
        res,
        401,
        'invalid_init_data',
        'Не удалось проверить данные Telegram. Откройте приложение из чата.',
      );
      return;
    }
    user = result.identity.user;
    chatInstance = result.identity.chatInstance;
    chatType = result.identity.chatType;
    startParam = result.identity.startParam;
  } else if (ALLOW_DEMO && (body.demoUser === 1 || body.demoUser === 2)) {
    demo = true;
    user = DEMO_USERS[body.demoUser];
    chatInstance = 'demo-chat';
    chatType = 'group';
  } else {
    sendError(res, 400, 'no_identity', 'Нет данных Telegram для входа');
    return;
  }

  const shared = Boolean(chatInstance);
  const key = chatInstance ? `chat:${chatInstance}` : `user:${user.id}`;
  const object = getOrCreateObject(key, {
    shared,
    chatType,
    title: OBJECT_TITLE,
    creator: user,
  });
  addMember(object.id, user);
  const session = createSession(object.id, user.id);
  const state = serializeObject(object.id);
  const me = state?.members.find((member) => member.id === user.id) ?? null;

  if (!state || !me) {
    sendError(res, 500, 'state_failed', 'Не удалось создать объект');
    return;
  }

  console.log(
    `[build] auth user=${user.id} shared=${shared} chat=${chatInstance ?? '-'} start=${startParam ?? '-'} object=${object.id}`,
  );

  const response: AuthResponse = {
    token: session.token,
    me,
    state,
    demo,
    botUsername,
  };
  sendJson(res, 200, response);
}

function handleConfig(res: ServerResponse): void {
  const config: ApiConfig = {
    botUsername,
    botReady: Boolean(BOT_TOKEN),
    demoAllowed: ALLOW_DEMO,
    storage: 'memory',
  };
  sendJson(res, 200, config);
}

interface TelegramWebhookUpdate {
  message?: {
    text?: string;
    chat?: { id?: number; type?: string };
    from?: { id?: number; first_name?: string; username?: string };
  };
}

async function sendMapButton(chatId: number, startPayload?: string): Promise<void> {
  if (!BOT_TOKEN || !PUBLIC_APP_URL) {
    console.warn('[bot] PUBLIC_APP_URL или BOT_TOKEN не заданы');
    return;
  }

  let appUrl = PUBLIC_APP_URL;
  if (startPayload) {
    try {
      const url = new URL(PUBLIC_APP_URL);
      url.searchParams.set(
        'ref',
        startPayload.startsWith('ref_') ? startPayload.slice(4) : startPayload
      );
      appUrl = url.toString();
    } catch {
      appUrl = PUBLIC_APP_URL;
    }
  }

  const api = `https://api.telegram.org/bot${BOT_TOKEN}`;
  try {
    const message = await fetch(`${api}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: 'Локатор готов. Открой и проверь:',
        reply_markup: {
          inline_keyboard: [
            [{ text: 'Открыть Локатор', web_app: { url: appUrl } }],
          ],
        },
      }),
    });
    if (!message.ok) {
      console.warn('[bot] sendMessage failed:', message.status, await message.text());
    }

    const menu = await fetch(`${api}/setChatMenuButton`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        menu_button: { type: 'web_app', text: 'Локатор', web_app: { url: appUrl } },
      }),
    });

    let menuIsWebApp = menu.ok;
    if (menuIsWebApp) {
      const checkResponse = await fetch(`${api}/getChatMenuButton`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId }),
      });
      const check = (await checkResponse.json()) as {
        ok?: boolean;
        result?: { type?: string };
      };
      menuIsWebApp = Boolean(check.ok && check.result?.type === 'web_app');
    }

    // Если Telegram не принимает web_app-кнопку, убираем старую кнопку,
    // чтобы не открывался старый мёртвый туннель. В сообщении остаётся
    // обычная inline-кнопка «Открыть Локатор».
    if (!menuIsWebApp) {
      await fetch(`${api}/setChatMenuButton`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          menu_button: { type: 'commands' },
        }),
      });
    }
  } catch (error) {
    console.warn('[bot] send failed:', error instanceof Error ? error.message : error);
  }
}

async function handleBotWebhook(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendError(res, 405, 'method_not_allowed', 'Только POST');
    return;
  }

  if (BOT_WEBHOOK_SECRET) {
    const secret = req.headers['x-telegram-bot-api-secret-token'];
    if (secret !== BOT_WEBHOOK_SECRET) {
      sendError(res, 403, 'forbidden', 'Неверный секрет вебхука');
      return;
    }
  }

  let update: TelegramWebhookUpdate;
  try {
    update = (await readJson(req)) as TelegramWebhookUpdate;
  } catch {
    sendError(res, 400, 'bad_request', 'Некорректный update');
    return;
  }

  const message = update.message;
  const chatId = message?.chat?.id;
  const chatType = message?.chat?.type;
  const text = message?.text ?? '';

  if (chatId && (chatType === 'private' || !chatType) && text.startsWith('/start')) {
    console.log(`[bot] start user=${message?.from?.id ?? chatId}`);
    const startPayload = text.split(/\s+/)[1];
    await sendMapButton(chatId, startPayload);
  }

  sendJson(res, 200, { ok: true });
}

async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

  if (url.pathname === '/api/auth') {
    await handleAuth(req, res);
    return;
  }
  if (url.pathname === '/bot/webhook') {
    await handleBotWebhook(req, res);
    return;
  }
  if (url.pathname === '/api/config') {
    handleConfig(res);
    return;
  }
  if (url.pathname === '/api/health') {
    sendJson(res, 200, { ok: true, uptime: Math.round(process.uptime()) });
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    sendError(res, 404, 'not_found', 'Метод не найден');
    return;
  }
  if (url.pathname.startsWith('/socket.io')) {
    // Этим путём занимается Socket.IO.
    return;
  }

  if (await serveStatic(req, res, DIST_DIR)) return;

  res.writeHead(503, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(
    '<!doctype html><html lang="ru"><meta charset="utf-8"><title>BUILD</title>' +
      '<body style="font-family:system-ui;background:#181818;color:#fff;padding:24px">' +
      '<h1>Сборка не найдена</h1><p>Выполните <code>npm run build</code> и перезапустите сервер.</p>' +
      '</body></html>',
  );
}

async function main(): Promise<void> {
  if (BOT_TOKEN) {
    const fetched = await fetchBotUsername();
    if (fetched) botUsername = fetched;
  }

  const server = createServer((req, res) => {
    handleRequest(req, res).catch((error) => {
      console.error('[build] request failed:', error instanceof Error ? error.message : error);
      if (!res.headersSent) {
        sendError(res, 500, 'internal', 'Внутренняя ошибка сервера');
      } else {
        res.end();
      }
    });
  });

  attachRealtime(server);

  server.listen(PORT, HOST, () => {
    console.log(`[build] server http://${HOST}:${PORT}`);
    console.log(
      `[build] bot=@${botUsername ?? 'unknown'} demo=${ALLOW_DEMO ? 'on' : 'off'} storage=memory`,
    );
    if (!BOT_TOKEN) {
      console.warn('[build] BOT_TOKEN не задан: Telegram-вход работать не будет');
    }
  });

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 1_000).unref();
    });
  }
}

main().catch((error) => {
  console.error('[build] fatal:', error);
  process.exit(1);
});
