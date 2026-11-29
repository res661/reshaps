import { DEMO, demoNotice } from './demo.ts'
import { useEffect, useRef, useState } from 'react'
import { isLightColor, launchParams, resolveScheme, type ThemeParams } from './tgTheme.ts'
export { isLightColor, launchParams, resolveScheme }

export type TelegramColorScheme = 'light' | 'dark'

export type TelegramUser = {
  id: number
  first_name: string
  last_name?: string
  username?: string
  language_code?: string
  is_premium?: boolean
  photo_url?: string
}


type SafeInset = { top: number; bottom: number; left: number; right: number }

export type PopupButton = {
  id?: string
  type?: 'default' | 'ok' | 'close' | 'cancel' | 'destructive'
  text?: string
}

type TelegramWebApp = {
  ready: () => void
  expand: () => void
  close: () => void
  setHeaderColor: (color: string) => void
  setBackgroundColor?: (color: string) => void
  setBottomBarColor?: (color: string) => void
  platform: string
  colorScheme: TelegramColorScheme
  themeParams: ThemeParams
  initData: string
  initDataUnsafe: {
    user?: TelegramUser
    start_param?: string
    auth_date?: number
    hash?: string
  }
  BackButton: {
    show: () => void
    hide: () => void
    onClick: (cb: () => void) => void
    offClick: (cb: () => void) => void
  }
  SettingsButton?: {
    show: () => void
    hide: () => void
    onClick: (cb: () => void) => void
    offClick: (cb: () => void) => void
  }
  MainButton: {
    setText: (text: string) => void
    show: () => void
    hide: () => void
    enable: () => void
    disable: () => void
    showProgress: (leaveActive?: boolean) => void
    hideProgress: () => void
    onClick: (cb: () => void) => void
    offClick: (cb: () => void) => void
  }
  HapticFeedback: {
    impactOccurred: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void
    notificationOccurred: (type: 'error' | 'success' | 'warning') => void
    selectionChanged: () => void
  }
  showConfirm: (message: string, cb?: (ok: boolean) => void) => void
  showPopup: (
    params: { title?: string; message: string; buttons?: PopupButton[] },
    cb?: (id: string) => void,
  ) => void
  onEvent: (event: string, cb: () => void) => void
  offEvent: (event: string, cb: () => void) => void
  openTelegramLink?: (url: string) => void
  switchInlineQuery?: (query: string, chooseChatTypes?: string[]) => void
  shareMessage?: (msgId: string, callback?: (sent: boolean) => void) => void
  shareToStory?: (mediaUrl: string, params?: { text?: string; widget_link?: { url: string; name?: string } }) => void
  downloadFile?: (params: { url: string; file_name: string }, callback?: (accepted: boolean) => void) => void
  openLink?: (url: string, options?: { try_instant_view?: boolean }) => void
  isVersionAtLeast?: (version: string) => boolean
  requestFullscreen?: () => void
  disableVerticalSwipes?: () => void
  isFullscreen?: boolean
  contentSafeAreaInset?: SafeInset
  safeAreaInset?: SafeInset
  openInvoice?: (url: string, cb?: (status: 'paid' | 'cancelled' | 'failed' | 'pending') => void) => void
  LocationManager?: {
    init: (cb?: (ok: boolean) => void) => void
    getLocation: (cb: (loc: { latitude: number; longitude: number; course?: number; speed?: number; horizontal_accuracy?: number } | null) => void) => void
    isInited?: boolean
    isAccessGranted?: boolean
  }
}

declare global {
  interface Window {
    Telegram?: { WebApp: TelegramWebApp }
  }
}

const THEME_VARS: Record<keyof ThemeParams, string> = {
  bg_color: '--tg-theme-bg-color',
  secondary_bg_color: '--tg-theme-secondary-bg-color',
  text_color: '--tg-theme-text-color',
  hint_color: '--tg-theme-hint-color',
  link_color: '--tg-theme-link-color',
  button_color: '--tg-theme-button-color',
  button_text_color: '--tg-theme-button-text-color',
  destructive_text_color: '--tg-theme-destructive-text-color',
  section_bg_color: '--tg-theme-section-bg-color',
  accent_text_color: '--tg-theme-accent-text-color',
  section_separator_color: '--tg-theme-section-separator-color',
  section_header_text_color: '--tg-theme-section-header-text-color',
  subtitle_text_color: '--tg-theme-subtitle-text-color',
  header_bg_color: '--tg-theme-header-bg-color',
  bottom_bar_bg_color: '--tg-theme-bottom-bar-bg-color',
}

function systemDark() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches
}

const LIGHT_PREVIEW: Record<string, string> = {
  '--tg-theme-bg-color': '#ffffff',
  '--tg-theme-secondary-bg-color': '#f2f2f7',
  '--tg-theme-text-color': '#000000',
  '--tg-theme-hint-color': '#8e8e93',
  '--tg-theme-link-color': '#007aff',
  '--tg-theme-button-color': '#007aff',
  '--tg-theme-button-text-color': '#ffffff',
  '--tg-theme-destructive-text-color': '#ff3b30',
}

export type DialogState =
  | { kind: 'confirm'; message: string; resolve: (ok: boolean) => void }
  | {
      kind: 'popup'
      title?: string
      message: string
      buttons: PopupButton[]
      resolve: (id: string) => void
    }
  | null

let dialog: DialogState = null
const dialogListeners = new Set<() => void>()

function setDialog(next: DialogState) {
  dialog = next
  dialogListeners.forEach((listener) => listener())
}

export function getDialog(): DialogState {
  return dialog
}

export function subscribeDialog(listener: () => void): () => void {
  dialogListeners.add(listener)
  return () => dialogListeners.delete(listener)
}

export function resolveDialog(value: boolean | string) {
  const current = dialog
  setDialog(null)
  if (!current) return
  if (current.kind === 'confirm') current.resolve(value === true)
  else current.resolve(typeof value === 'string' ? value : '')
}

export function closeDialog() {
  const current = dialog
  if (!current) return
  resolveDialog(current.kind === 'confirm' ? false : '')
}

export function getTelegram(): TelegramWebApp | null {
  if (typeof window === 'undefined') return null
  return window.Telegram?.WebApp ?? null
}

export function isTelegramEnv(): boolean {
  const tg = getTelegram()
  if (!tg) return Boolean(launchParams().initData)
  return Boolean(tg.initData) || (Boolean(tg.platform) && tg.platform !== 'unknown') || Boolean(launchParams().initData)
}

function safe(fn: () => void) {
  try {
    fn()
  } catch {
    /* старый клиент или браузер без метода */
  }
}

function wantsLightPreview(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('theme') === 'light'
}

function clearThemeVars() {
  const root = document.documentElement
  for (const cssVar of Object.values(THEME_VARS)) root.style.removeProperty(cssVar)
}

function syncSafeArea(tg: TelegramWebApp) {
  const root = document.documentElement
  const pairs: Array<[string, SafeInset | undefined]> = [
    ['--tg-safe-area-inset', tg.safeAreaInset],
    ['--tg-content-safe-area-inset', tg.contentSafeAreaInset],
  ]
  for (const [prefix, inset] of pairs) {
    if (!inset) continue
    root.style.setProperty(`${prefix}-top`, `${inset.top ?? 0}px`)
    root.style.setProperty(`${prefix}-bottom`, `${inset.bottom ?? 0}px`)
    root.style.setProperty(`${prefix}-left`, `${inset.left ?? 0}px`)
    root.style.setProperty(`${prefix}-right`, `${inset.right ?? 0}px`)
  }
  root.dataset.fullscreen = tg.isFullscreen ? 'true' : 'false'
}

const MOBILE = new Set(['ios', 'android', 'android_x'])

/** На телефоне — полный экран (Bot API 8.0+) и без закрытия свайпом вниз */
function goFullscreen(tg: TelegramWebApp) {
  if (!MOBILE.has(tg.platform)) return
  if (!tg.isVersionAtLeast?.('8.0')) return
  safe(() => tg.requestFullscreen?.())
  safe(() => tg.disableVerticalSwipes?.())
}

function applyTheme(tg: TelegramWebApp | null) {
  const root = document.documentElement
  const hash = launchParams()
  if ((!tg || !isTelegramEnv()) && hash.theme) {
    // Telegram открыл нас, но скрипт ещё не готов — тема из адреса
    const scheme = resolveScheme(undefined, undefined, hash.theme, systemDark())
    root.dataset.theme = scheme
    root.style.colorScheme = scheme
    for (const [key, cssVar] of Object.entries(THEME_VARS) as Array<[keyof ThemeParams, string]>) {
      const value = hash.theme[key]
      if (value) root.style.setProperty(cssVar, value)
    }
    return
  }
  if (!tg || !isTelegramEnv()) {
    if (wantsLightPreview()) {
      root.dataset.theme = 'light'
      root.style.colorScheme = 'light'
      for (const [cssVar, value] of Object.entries(LIGHT_PREVIEW)) {
        root.style.setProperty(cssVar, value)
      }
      const meta = document.querySelector('meta[name="theme-color"]')
      meta?.setAttribute('content', '#ffffff')
      return
    }
    clearThemeVars()
    const sys = new URLSearchParams(window.location.search).get('theme') === 'dark' || systemDark() ? 'dark' : 'light'
    root.dataset.theme = sys
    root.style.colorScheme = sys
    if (sys === 'light') for (const [cssVar, value] of Object.entries(LIGHT_PREVIEW)) root.style.setProperty(cssVar, value)
    return
  }

  const scheme = resolveScheme(tg.colorScheme, tg.themeParams, hash.theme, systemDark())
  root.dataset.theme = scheme
  root.style.colorScheme = scheme
  const params = { ...(hash.theme ?? {}), ...(tg.themeParams ?? {}) }
  for (const [key, cssVar] of Object.entries(THEME_VARS) as Array<[keyof ThemeParams, string]>) {
    const value = params[key]
    // при смене темы старое значение не должно «залипнуть»
    if (value) root.style.setProperty(cssVar, value)
    else root.style.removeProperty(cssVar)
  }
  syncSafeArea(tg)
  const bg = params.bg_color
  if (bg) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg)
  syncChrome(tg)
}

/** Шапка, фон и полоса под MainButton — того же цвета, что и страница (в тёмной теме чёрный) */
function syncChrome(tg: TelegramWebApp) {
  // берём реальный цвет фона страницы (в тёмной теме #000), чтобы под кнопками не было серой полосы
  const rgb = getComputedStyle(document.body).backgroundColor.match(/\d+/g)
  const color =
    rgb && rgb.length >= 3 && (rgb.length < 4 || rgb[3] !== '0')
      ? '#' + rgb.slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('')
      : tg.colorScheme === 'light'
        ? '#f2f2f7'
        : '#000000'
  safe(() => tg.setHeaderColor(color))
  safe(() => tg.setBackgroundColor?.(color))
  safe(() => tg.setBottomBarColor?.(color))
}

export function initTelegram(): () => void {
  const tg = getTelegram()
  if (tg) {
    safe(() => tg.ready())
    safe(() => tg.expand())
    goFullscreen(tg)
  }
  applyTheme(tg)
  if (!tg) return () => {}

  const onTheme = () => applyTheme(tg)
  const onSafe = () => {
    if (isTelegramEnv()) syncSafeArea(tg)
  }
  tg.onEvent('themeChanged', onTheme)
  tg.onEvent('viewportChanged', onSafe)
  tg.onEvent('safeAreaChanged', onSafe)
  tg.onEvent('contentSafeAreaChanged', onSafe)
  tg.onEvent('fullscreenChanged', onSafe)
  return () => {
    tg.offEvent('fullscreenChanged', onSafe)
    tg.offEvent('themeChanged', onTheme)
    tg.offEvent('viewportChanged', onSafe)
    tg.offEvent('safeAreaChanged', onSafe)
    tg.offEvent('contentSafeAreaChanged', onSafe)
  }
}

export function useTelegramInit() {
  useEffect(() => initTelegram(), [])
}

export function getTelegramUser(): TelegramUser | null {
  return getTelegram()?.initDataUnsafe?.user ?? null
}

export function useColorScheme(): TelegramColorScheme {
  const [scheme, setScheme] = useState<TelegramColorScheme>(() =>
    document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
  )
  useEffect(() => {
    const tg = getTelegram()
    const read = () => {
      applyTheme(tg)
      setScheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')
    }
    if (!tg) return
    tg.onEvent('themeChanged', read)
    return () => tg.offEvent('themeChanged', read)
  }, [])
  return scheme
}

export function hapticPress() {
  safe(() => getTelegram()?.HapticFeedback.impactOccurred('light'))
}

export function hapticSelect() {
  safe(() => getTelegram()?.HapticFeedback.selectionChanged())
}

export function hapticImpact(style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') {
  safe(() => getTelegram()?.HapticFeedback.impactOccurred(style))
}

export function hapticNotification(type: 'success' | 'error' | 'warning') {
  safe(() => getTelegram()?.HapticFeedback.notificationOccurred(type))
}

export function hapticSuccess() {
  hapticNotification('success')
}

export function hapticError() {
  hapticNotification('error')
}

/** Стек «Назад», как в нативном Telegram: верхний экран/шит закрывается первым, кнопка видна, пока стек не пуст. */
const backStack: Array<() => void> = []
let backBound = false
function syncBack() {
  const tg = getTelegram()
  if (!tg) return
  safe(() => (backStack.length ? tg.BackButton.show() : tg.BackButton.hide()))
}
function dispatchBack() {
  backStack[backStack.length - 1]?.()
}

export function useBackButton(enabled: boolean, onBack?: () => void) {
  // обработчик в ref: эффект зависит только от enabled, порядок в стеке не прыгает при перерисовках
  const cb = useRef(onBack)
  cb.current = onBack
  useEffect(() => {
    const tg = getTelegram()
    if (!tg || !enabled || !isTelegramEnv()) return
    const handler = () => {
      hapticPress()
      if (cb.current) cb.current()
      else window.history.back()
    }
    backStack.push(handler)
    if (!backBound) {
      safe(() => tg.BackButton.onClick(dispatchBack))
      backBound = true
    }
    syncBack()
    return () => {
      const i = backStack.lastIndexOf(handler)
      if (i >= 0) backStack.splice(i, 1)
      syncBack()
    }
  }, [enabled])
}

/** Пункт «Настройки» в родном меню ⋯ шапки Telegram (Bot API 7.0+). */
export function useSettingsButton(onClick: () => void) {
  const cb = useRef(onClick)
  cb.current = onClick
  useEffect(() => {
    const tg = getTelegram()
    const btn = tg?.SettingsButton
    if (!btn || !isTelegramEnv() || !(tg.isVersionAtLeast?.('7.0') ?? true)) return
    const handler = () => {
      hapticPress()
      cb.current()
    }
    safe(() => btn.onClick(handler))
    safe(() => btn.show())
    return () => {
      safe(() => btn.offClick(handler))
      safe(() => btn.hide())
    }
  }, [])
}

type MainButtonOptions = {
  text: string
  visible?: boolean
  enabled?: boolean
  loading?: boolean
  onClick: () => void
}

export function useMainButton({
  text,
  visible = true,
  enabled = true,
  loading = false,
  onClick,
}: MainButtonOptions) {
  const onClickRef = useRef(onClick)
  useEffect(() => {
    onClickRef.current = onClick
  })

  useEffect(() => {
    const tg = getTelegram()
    if (!tg || !isTelegramEnv()) return
    const handler = () => {
      hapticPress()
      onClickRef.current()
    }
    tg.MainButton.onClick(handler)
    return () => tg.MainButton.offClick(handler)
  }, [])

  useEffect(() => {
    const tg = getTelegram()
    if (!tg || !isTelegramEnv()) return
    safe(() => tg.MainButton.setText(text))
    if (loading) safe(() => tg.MainButton.showProgress(false))
    else safe(() => tg.MainButton.hideProgress())
    if (enabled && !loading) safe(() => tg.MainButton.enable())
    else safe(() => tg.MainButton.disable())
    if (visible) safe(() => tg.MainButton.show())
    else safe(() => tg.MainButton.hide())
  }, [text, visible, enabled, loading])

  useEffect(() => {
    return () => {
      const tg = getTelegram()
      if (!tg || !isTelegramEnv()) return
      safe(() => tg.MainButton.hide())
      safe(() => tg.MainButton.hideProgress())
    }
  }, [])
}

function openConfirm(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    setDialog({ kind: 'confirm', message, resolve })
  })
}

export function showConfirm(message: string): Promise<boolean> {
  const tg = getTelegram()
  if (tg && isTelegramEnv()) {
    return new Promise((resolve) => {
      try {
        tg.showConfirm(message, (ok) => resolve(Boolean(ok)))
      } catch {
        void openConfirm(message).then(resolve)
      }
    })
  }
  return openConfirm(message)
}

export function showPopup(params: {
  title?: string
  message: string
  buttons?: PopupButton[]
}): Promise<string> {
  const buttons: PopupButton[] = params.buttons?.length
    ? params.buttons
    : [{ id: 'ok', type: 'ok', text: 'Ок' }]
  const tg = getTelegram()
  if (tg && isTelegramEnv()) {
    return new Promise((resolve) => {
      try {
        tg.showPopup({ title: params.title, message: params.message, buttons }, (id) =>
          resolve(id ?? ''),
        )
      } catch {
        setDialog({
          kind: 'popup',
          title: params.title,
          message: params.message,
          buttons,
          resolve,
        })
      }
    })
  }
  return new Promise((resolve) => {
    setDialog({
      kind: 'popup',
      title: params.title,
      message: params.message,
      buttons,
      resolve,
    })
  })
}

export function getInitData(): string {
  return getTelegram()?.initData || launchParams().initData || ''
}

/** Поделиться ссылкой: нативное окно Telegram «Переслать», вне Telegram — системное «Поделиться» или копирование */
/** Сторис из мини-приложения (Bot API 7.8+). Ссылка-виджет видна только у Premium — Telegram сам решит. */
export function shareStory(mediaUrl: string, text: string, link?: { url: string; name: string }): 'story' | 'unsupported' {
  const tg = getTelegram()
  if (DEMO) {
    demoNotice('Макет: сторис отключены')
    return 'story'
  }
  if (tg?.shareToStory && isTelegramEnv() && (tg.isVersionAtLeast?.('7.8') ?? true)) {
    tg.shareToStory(mediaUrl, { text: text.slice(0, 200), ...(link ? { widget_link: link } : {}) })
    return 'story'
  }
  return 'unsupported'
}

/** Сохранить картинку (для TikTok/Reels): downloadFile (8.0+), иначе открыть файл. */
export function saveImage(url: string, fileName: string): Promise<'saved' | 'opened'> {
  const tg = getTelegram()
  if (tg?.downloadFile && isTelegramEnv() && (tg.isVersionAtLeast?.('8.0') ?? true)) {
    return new Promise((resolve) => tg.downloadFile!({ url, file_name: fileName }, (ok) => resolve(ok ? 'saved' : 'opened')))
  }
  if (tg?.openLink && isTelegramEnv()) tg.openLink(url)
  else window.open(url, '_blank', 'noopener')
  return Promise.resolve('opened')
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard?.writeText(text)
    return true
  } catch {
    return false
  }
}

export async function shareLink(url: string, text: string): Promise<'telegram' | 'shared' | 'copied'> {
  if (DEMO) {
    demoNotice('Макет: ссылки и отправка отключены')
    return 'telegram'
  }
  const tg = getTelegram()
  const share = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`
  if (tg?.openTelegramLink && isTelegramEnv()) {
    tg.openTelegramLink(share)
    return 'telegram'
  }
  if (navigator.share) {
    try {
      await navigator.share({ url, text })
      return 'shared'
    } catch {
      /* отменили — копируем */
    }
  }
  await navigator.clipboard?.writeText(`${text} ${url}`).catch(() => {})
  return 'copied'
}

/**
 * «Отправить в чат»: сначала подготовленное сообщение (окно выбора чата прямо в приложении, Bot API 8.0),
 * иначе — инлайн-режим @бота с запросом card_<id>. Вне Telegram — ссылка на инлайн.
 */
export async function sendToChat(prepared: string | null, query: string, bot: string): Promise<'sent' | 'cancel' | 'inline' | 'link'> {
  if (DEMO) {
    demoNotice('Макет: отправка в чат отключена')
    return 'cancel'
  }
  const tg = getTelegram()
  if (tg && isTelegramEnv()) {
    if (prepared && tg.shareMessage && tg.isVersionAtLeast?.('8.0')) {
      const sent = await new Promise<boolean | null>((resolve) => {
        try {
          tg.shareMessage!(prepared, (ok) => resolve(Boolean(ok)))
        } catch {
          resolve(null)
        }
      })
      if (sent !== null) return sent ? 'sent' : 'cancel'
    }
    if (tg.switchInlineQuery) {
      try {
        tg.switchInlineQuery(query, ['users', 'groups'])
        return 'inline'
      } catch {
        /* старый клиент */
      }
    }
  }
  const url = `https://t.me/share/url?url=${encodeURIComponent(`@${bot} ${query}`)}`
  if (tg?.openTelegramLink && isTelegramEnv()) tg.openTelegramLink(url)
  else window.open(url, '_blank')
  return 'link'
}


/** Лучший путь — инлайн-карточка бота (switchInlineQuery). Запасной — t.me/share/url. */
export function openTelegramLink(url: string) {
  const tg = getTelegram()
  if (tg?.openTelegramLink && isTelegramEnv()) tg.openTelegramLink(url)
  else window.open(url, '_blank')
}

/** Приглашение — кликабельная ссылка t.me/<bot>?start=inv_… через t.me/share/url. */
export function inviteFriend(inviteUrl: string, text = 'Открой Reshaps — будем на одной орбите'): 'telegram' | 'shared' | 'copied' {
  void shareLink(inviteUrl, text)
  return 'telegram'
}

export type PulseGeo = { lat: number; lon: number; acc?: number; speed?: number }

/** Гео: LocationManager Mini App, иначе navigator.geolocation. Только с согласия. */
export function requestPulseGeo(): Promise<PulseGeo | null> {
  const tg = getTelegram()
  if (tg?.LocationManager && isTelegramEnv()) {
    return new Promise((resolve) => {
      const run = () => {
        try {
          tg.LocationManager!.getLocation((loc) => {
            if (!loc) return resolve(null)
            resolve({
              lat: loc.latitude,
              lon: loc.longitude,
              acc: loc.horizontal_accuracy,
              speed: loc.speed,
            })
          })
        } catch {
          resolve(null)
        }
      }
      try {
        tg.LocationManager!.init(() => run())
      } catch {
        run()
      }
    })
  }
  if (!navigator.geolocation) return Promise.resolve(null)
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy ?? undefined, speed: p.coords.speed ?? undefined }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15_000 },
    )
  })
}

export function openStarsInvoice(url: string): Promise<'paid' | 'cancelled' | 'failed' | 'pending'> {
  const tg = getTelegram()
  if (tg?.openInvoice && isTelegramEnv()) {
    return new Promise((resolve) => {
      try {
        tg.openInvoice!(url, (status) => resolve(status))
      } catch {
        resolve('failed')
      }
    })
  }
  window.open(url, '_blank')
  return Promise.resolve('pending')
}
