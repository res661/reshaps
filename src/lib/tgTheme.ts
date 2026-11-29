/** Тема и параметры запуска Telegram — чистые функции (без React), покрыты тестами. */
export type TelegramColorScheme = 'light' | 'dark'

export type ThemeParams = {
  bg_color?: string
  secondary_bg_color?: string
  text_color?: string
  hint_color?: string
  link_color?: string
  button_color?: string
  button_text_color?: string
  destructive_text_color?: string
  section_bg_color?: string
  accent_text_color?: string
  section_separator_color?: string
  section_header_text_color?: string
  subtitle_text_color?: string
  header_bg_color?: string
  bottom_bar_bg_color?: string
}

/** Параметры запуска из адреса (#tgWebAppThemeParams=…&tgWebAppData=…&tgWebAppPlatform=…).
 *  Telegram кладёт их туда всегда — запасной путь, если telegram-web-app.js не загрузился или опоздал. */
export function launchParams(hash = (globalThis as { location?: { hash?: string } }).location?.hash ?? ''): { theme?: ThemeParams; initData?: string; platform?: string } {
  const q = new URLSearchParams(hash.replace(/^#/, ''))
  let theme: ThemeParams | undefined
  try {
    const raw = q.get('tgWebAppThemeParams')
    if (raw) theme = JSON.parse(raw) as ThemeParams
  } catch {
    theme = undefined
  }
  return { theme, initData: q.get('tgWebAppData') ?? undefined, platform: q.get('tgWebAppPlatform') ?? undefined }
}

/** Светлая ли тема по цвету фона (#rrggbb): так же решает сам Telegram. */
export function isLightColor(hex?: string): boolean | null {
  const m = hex?.trim().match(/^#?([0-9a-f]{6})$/i)
  if (!m) return null
  const n = parseInt(m[1]!, 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  return Math.sqrt(0.299 * r * r + 0.587 * g * g + 0.114 * b * b) > 120
}

/** Схема клиента: фон темы → colorScheme → параметры из адреса → системная тема. Никогда не «всегда тёмная». */
export function resolveScheme(colorScheme?: string, params?: ThemeParams, hashTheme?: ThemeParams, systemDark?: boolean): TelegramColorScheme {
  const byBg = isLightColor(params?.bg_color)
  if (byBg !== null) return byBg ? 'light' : 'dark'
  if (colorScheme === 'light' || colorScheme === 'dark') return colorScheme
  const byHash = isLightColor(hashTheme?.bg_color)
  if (byHash !== null) return byHash ? 'light' : 'dark'
  return systemDark ? 'dark' : 'light'
}

