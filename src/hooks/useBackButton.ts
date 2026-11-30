import { useEffect, useRef } from 'react';
import { getWebApp, isTelegram } from '../lib/telegram';

export interface UseBackButtonOptions {
  visible?: boolean;
  onClick: () => void;
}

/**
 * Нативная кнопка «назад» в шапке Telegram.
 * Свою стрелку на вложенных экранах не рисуем.
 */
export function useBackButton({ visible = true, onClick }: UseBackButtonOptions): void {
  const clickRef = useRef(onClick);
  useEffect(() => {
    clickRef.current = onClick;
  }, [onClick]);

  useEffect(() => {
    const button = getWebApp()?.BackButton;
    if (!button || !isTelegram()) return;

    const handler = () => clickRef.current();
    try {
      if (!visible) {
        button.hide();
        return;
      }
      button.onClick(handler);
      button.show();
    } catch {
      return;
    }

    return () => {
      try {
        button.offClick(handler);
        button.hide();
      } catch {
        // no-op
      }
    };
  }, [visible]);
}
