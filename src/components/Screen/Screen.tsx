import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import styles from './Screen.module.css';

export interface ScreenProps {
  title?: string;
  subtitle?: string;
  /** Кнопки в шапке: аватар, настройки. Назад рисует Telegram, не здесь. */
  headerRight?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * Каркас экрана: заголовок, safe area сверху, вертикальный ритм 12px.
 * Горизонтальные отступы 12px задаются здесь, чтобы promo-ряд мог
 * выезжать за край отрицательным margin.
 */
export function Screen({ title, subtitle, headerRight, children, className }: ScreenProps) {
  const hasHeader = Boolean(title || subtitle || headerRight);

  return (
    <main className={cx(styles.screen, className)}>
      {hasHeader ? (
        <header className={styles.header}>
          <div className={styles.heading}>
            {title ? <h1 className={styles.title}>{title}</h1> : null}
            {subtitle ? <p className={styles.subtitle}>{subtitle}</p> : null}
          </div>
          {headerRight ? <div className={styles.actions}>{headerRight}</div> : null}
        </header>
      ) : null}
      <div className={styles.content}>{children}</div>
    </main>
  );
}
