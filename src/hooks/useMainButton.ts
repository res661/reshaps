import { useEffect, useRef } from 'react';
import { getWebApp, isTelegram } from '../lib/telegram';

export interface UseMainButtonOptions {
  /** Текст кнопки. */
  text: string;
  /** Клик по нативной кнопке. */
  onClick: () => void;
  /** Показывать ли кнопку на текущем экране. */
  visible?: boolean;
  /** Доступна ли кнопка. */
  enabled?: boolean;
  /** Показывать прогресс вместо текста и блокировать повторные нажатия. */
  loading?: boolean;
}

/**
 * Главное действие экрана живёт в Telegram MainButton, а не в своей кнопке.
 * Хук сам прячет кнопку при размонтировании экрана.
 */
export function useMainButton({
  text,
  onClick,
  visible = true,
  enabled = true,
  loading = false,
}: UseMainButtonOptions): void {
  const clickRef = useRef(onClick);
  useEffect(() => {
    clickRef.current = onClick;
  }, [onClick]);

  useEffect(() => {
    const button = getWebApp()?.MainButton;
    if (!button || !isTelegram()) return;

    const handler = () => clickRef.current();
    try {
      button.onClick(handler);
    } catch {
      return;
    }
    return () => {
      try {
        button.offClick(handler);
      } catch {
        // no-op
      }
    };
  }, []);

  useEffect(() => {
    const button = getWebApp()?.MainButton;
    if (!button || !isTelegram()) return;
    try {
      button.setText(text);
      if (visible) button.show();
      else button.hide();
      if (enabled && !loading) button.enable();
      else button.disable();
    } catch {
      // no-op
    }
  }, [text, visible, enabled, loading]);

  useEffect(() => {
    const button = getWebApp()?.MainButton;
    if (!button || !isTelegram()) return;
    try {
      if (loading) button.showProgress(false);
      else button.hideProgress();
    } catch {
      // no-op
    }
  }, [loading]);

  useEffect(() => {
    if (!isTelegram()) return;
    return () => {
      try {
        getWebApp()?.MainButton.hide();
      } catch {
        // no-op
      }
    };
  }, []);
}
