import { useEffect, useState } from 'react';
import { getWebApp, isTelegram } from '../lib/telegram';

export type ColorScheme = 'light' | 'dark';

function detectScheme(): ColorScheme {
  const webApp = getWebApp();
  if (webApp && isTelegram()) {
    return webApp.colorScheme === 'light' ? 'light' : 'dark';
  }
  return document.documentElement.dataset.previewTheme === 'light' ? 'light' : 'dark';
}

/** Тема Telegram с обновлением на лету; в браузере — ?theme=light|dark. */
export function useColorScheme(): ColorScheme {
  const [scheme, setScheme] = useState<ColorScheme>(detectScheme);

  useEffect(() => {
    const update = () => setScheme(detectScheme());
    const webApp = getWebApp();

    if (webApp && isTelegram()) {
      webApp.onEvent('themeChanged', update);
      return () => webApp.offEvent('themeChanged', update);
    }

    const media = window.matchMedia('(prefers-color-scheme: light)');
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);

  return scheme;
}
