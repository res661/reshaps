import type {
  HapticImpactStyle,
  TelegramUser,
  TelegramWebApp,
} from './telegram-types';

/** Доступ к Telegram WebApp без падений вне Telegram. */
export function getWebApp(): TelegramWebApp | undefined {
  return window.Telegram?.WebApp;
}

/**
 * Внутри клиента Telegram platform !== 'unknown'.
 * В обычном браузере telegram-web-app.js создаёт объект с platform 'unknown'.
 */
export function isTelegram(): boolean {
  const tg = getWebApp();
  return Boolean(tg && tg.platform !== 'unknown');
}

function safely(action: () => void): void {
  try {
    action();
  } catch {
    // Старые клиенты не знают часть методов — приложение не должно падать.
  }
}

function applyTelegramTheme(tg: TelegramWebApp): void {
  const root = document.documentElement;
  root.dataset.tgTheme = tg.colorScheme === 'light' ? 'light' : 'dark';

  const params = tg.themeParams as Record<string, string | undefined>;
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === 'string' && value.length > 0) {
      root.style.setProperty(`--tg-theme-${key.replace(/_/g, '-')}`, value);
    }
  }

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta && params.bg_color) {
    meta.setAttribute('content', params.bg_color);
  }
}

let initialized = false;

/** ready + expand + шапка + подписка на смену темы. Идемпотентно. */
export function initTelegram(): void {
  const tg = getWebApp();
  if (!tg || initialized || !isTelegram()) {
    return;
  }
  initialized = true;

  safely(() => tg.ready());
  safely(() => tg.expand());
  safely(() => tg.setHeaderColor('secondary_bg_color'));
  safely(() => tg.setBackgroundColor('secondary_bg_color'));

  applyTelegramTheme(tg);
  safely(() => {
    tg.onEvent('themeChanged', () => applyTelegramTheme(tg));
  });
}

export function getUser(): TelegramUser | undefined {
  return getWebApp()?.initDataUnsafe?.user;
}

export function getStartParam(): string | undefined {
  return getWebApp()?.initDataUnsafe?.start_param;
}

/** Тактильность. Все методы безопасны вне Telegram и на старых клиентах. */
export const haptic = {
  tap(): void {
    safely(() => getWebApp()?.HapticFeedback.impactOccurred('light'));
  },
  impact(style: HapticImpactStyle): void {
    safely(() => getWebApp()?.HapticFeedback.impactOccurred(style));
  },
  success(): void {
    safely(() => getWebApp()?.HapticFeedback.notificationOccurred('success'));
  },
  error(): void {
    safely(() => getWebApp()?.HapticFeedback.notificationOccurred('error'));
  },
  warning(): void {
    safely(() => getWebApp()?.HapticFeedback.notificationOccurred('warning'));
  },
  selection(): void {
    safely(() => getWebApp()?.HapticFeedback.selectionChanged());
  },
};

/**
 * Подтверждение в стиле Telegram. В браузере — обычный confirm.
 * window.alert/confirm в Mini App не используем.
 */
export function confirmAction(message: string): Promise<boolean> {
  const tg = getWebApp();
  if (tg && isTelegram() && typeof tg.showConfirm === 'function') {
    return new Promise<boolean>((resolve) => {
      let settled = false;
      safely(() => {
        tg.showConfirm(message, (confirmed) => {
          if (settled) return;
          settled = true;
          resolve(Boolean(confirmed));
        });
      });
      if (!settled) {
        // На всякий случай, если клиент не вызвал callback.
        window.setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve(false);
          }
        }, 60_000);
      }
    });
  }
  return Promise.resolve(window.confirm(message));
}

export function showTelegramAlert(message: string): void {
  const tg = getWebApp();
  if (tg && isTelegram()) {
    safely(() => tg.showAlert(message));
    return;
  }
  window.alert(message);
}
