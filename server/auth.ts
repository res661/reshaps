import { createHmac, timingSafeEqual } from 'node:crypto';

export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
}

export interface TelegramIdentity {
  user: TelegramUser;
  chatInstance?: string;
  chatType?: string;
  startParam?: string;
}

export type InitDataResult =
  | { ok: true; identity: TelegramIdentity }
  | { ok: false; reason: string };

/**
 * Проверка подписи initData по алгоритму Telegram:
 * secret = HMAC_SHA256("WebAppData", bot_token)
 * hash   = HMAC_SHA256(data_check_string, secret)
 */
export function validateInitData(initData: string, botToken: string): InitDataResult {
  if (!initData || !botToken) {
    return { ok: false, reason: 'empty' };
  }

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(initData);
  } catch {
    return { ok: false, reason: 'not_urlencoded' };
  }

  const hash = params.get('hash');
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) {
    return { ok: false, reason: 'no_hash' };
  }

  params.delete('hash');
  params.delete('signature');

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const computed = createHmac('sha256', secret).update(dataCheckString).digest('hex');

  let valid = false;
  try {
    valid = timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(computed, 'hex'));
  } catch {
    valid = false;
  }
  if (!valid) {
    return { ok: false, reason: 'bad_signature' };
  }

  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || authDate <= 0) {
    return { ok: false, reason: 'no_auth_date' };
  }
  const ageSeconds = Date.now() / 1000 - authDate;
  if (ageSeconds > 86_400) {
    return { ok: false, reason: 'expired' };
  }
  if (ageSeconds < -300) {
    return { ok: false, reason: 'from_future' };
  }

  const rawUser = params.get('user');
  if (!rawUser) {
    return { ok: false, reason: 'no_user' };
  }

  let user: TelegramUser;
  try {
    user = JSON.parse(rawUser) as TelegramUser;
  } catch {
    return { ok: false, reason: 'bad_user_json' };
  }
  if (!user || typeof user.id !== 'number' || typeof user.first_name !== 'string') {
    return { ok: false, reason: 'bad_user' };
  }

  return {
    ok: true,
    identity: {
      user,
      chatInstance: params.get('chat_instance') ?? undefined,
      chatType: params.get('chat_type') ?? undefined,
      startParam: params.get('start_param') ?? undefined,
    },
  };
}
