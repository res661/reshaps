import { isTelegram } from './telegram';

export type PreviewTheme = 'dark' | 'light';

const STORAGE_KEY = 'reshaps.preview-theme';

function readStoredTheme(): PreviewTheme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

/**
 * Приоритет: ?theme=light|dark → localStorage → тёмная (референс).
 * Внутри Telegram не используется: там тему задаёт клиент.
 */
export function getPreviewTheme(): PreviewTheme {
  const fromUrl = new URLSearchParams(window.location.search).get('theme');
  if (fromUrl === 'light' || fromUrl === 'dark') {
    return fromUrl;
  }
  return readStoredTheme() ?? 'dark';
}

export function applyPreviewTheme(theme: PreviewTheme): void {
  if (isTelegram()) {
    return;
  }
  document.documentElement.dataset.previewTheme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  meta?.setAttribute('content', theme === 'light' ? '#f2f2f7' : '#181818');
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Safari private mode — просто не запоминаем.
  }
}

/** Стартовая инициализация темы в браузере. В Telegram ничего не делает. */
export function initPreviewTheme(): void {
  if (isTelegram()) {
    delete document.documentElement.dataset.previewTheme;
    return;
  }
  applyPreviewTheme(getPreviewTheme());
}
